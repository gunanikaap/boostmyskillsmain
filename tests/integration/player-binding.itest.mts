// Regression for D4-CODEX-001: the player must bind the requested unit to the
// requested credential slug. A learner enrolled in BOTH credential A and B must
// not be able to open / complete / submit a unit of B under A's slug, and no
// progress/attempt row may be written for the mismatched operation.
//
// Uses two isolated fixtures (A and B) and enrols the SAME learner in both.
//
// Run: node --env-file=.env.local --import tsx tests/integration/player-binding.itest.mts

import { query } from "@/lib/db/pool";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { getUnitForLearner } from "@/lib/player/getUnitForLearner";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { markReadingOrVideoComplete } from "@/lib/player/markComplete";
import { submitMcqAttempt } from "@/lib/player/mcq";
import { check, section, summarize, createFixture, closePool } from "./harness.mts";

async function setUnitContent(unitId: string, metadata: object): Promise<void> {
  await query(`UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`, [
    unitId,
    JSON.stringify(metadata),
  ]);
}

async function progressCount(userId: string, unitId: string): Promise<number> {
  const r = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM progress_records WHERE user_id = $1 AND node_id = $2`,
    [userId, unitId],
  );
  return r[0]?.n ?? 0;
}
async function attemptCount(userId: string, unitId: string): Promise<number> {
  const r = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
    [userId, unitId],
  );
  return r[0]?.n ?? 0;
}

async function main(): Promise<void> {
  const fxA = await createFixture();
  const fxB = await createFixture();
  const learner = fxA.learnerId; // the learner enrolled in BOTH credentials
  const [, , aMcq] = fxA.unitIds;
  const [bReading, , bMcq] = fxB.unitIds;

  try {
    // B's units get real content; the learner is enrolled in BOTH A and B.
    await setUnitContent(bReading, {
      unit_type: "reading",
      reading: { title: "B reading", html: "<p>secret B content</p>", assets: [] },
    });
    await setUnitContent(bMcq, {
      unit_type: "mcq",
      mcq: {
        pass_mark: 50,
        attempt_limit: 1,
        questions: [
          { id: "q1", prompt: "B?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct_option_ids: ["a"] },
        ],
      },
    });
    await setUnitContent(aMcq, {
      unit_type: "mcq",
      mcq: {
        pass_mark: 50,
        attempt_limit: 1,
        questions: [
          { id: "q1", prompt: "A?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct_option_ids: ["a"] },
        ],
      },
    });
    await enrollUserInCredential(learner, fxA.credentialId);
    await enrollUserInCredential(learner, fxB.credentialId);

    section("CRITICAL: learner enrolled in A and B cannot open B's unit under A's slug:");
    const mismatch = await getUnitForLearner(learner, fxA.credentialSlug, bMcq);
    check("read of B unit under A slug is rejected (credential_mismatch)", mismatch.ok === false && mismatch.code === "credential_mismatch");
    check("no B unit content/metadata returned on mismatch", mismatch.ok === false && !("unit" in mismatch));

    section("A's player tree never lists B's units:");
    const playerA = await getCredentialPlayer(learner, fxA.credentialSlug);
    check("A player tree exists", playerA !== null);
    check("A ordered units do NOT include B's unit", !!playerA && !playerA.orderedUnitIds.includes(bMcq));
    check("A first-unit redirect target is an A unit", !!playerA && fxA.unitIds.includes(playerA.orderedUnitIds[0]));

    section("Mark-complete of B reading under A slug is rejected and writes nothing:");
    const beforeProg = await progressCount(learner, bReading);
    const mc = await markReadingOrVideoComplete(learner, fxA.credentialSlug, bReading);
    check("mark-complete rejected (credential_mismatch)", mc.ok === false && (mc as { code: string }).code === "credential_mismatch");
    check("no progress row created/changed for B reading", (await progressCount(learner, bReading)) === beforeProg);

    section("MCQ submit of B unit under A slug is rejected and stores no attempt:");
    const beforeAttempts = await attemptCount(learner, bMcq);
    const beforeMcqProg = await progressCount(learner, bMcq);
    const sub = await submitMcqAttempt(learner, fxA.credentialSlug, bMcq, { q1: "a" });
    check("submit rejected (credential_mismatch)", sub.ok === false && (sub as { code: string }).code === "credential_mismatch");
    check("no assessment_attempts row created for B", (await attemptCount(learner, bMcq)) === beforeAttempts);
    check("no progress row created for B mcq", (await progressCount(learner, bMcq)) === beforeMcqProg);

    section("Correct credential slug with an unrelated unit is also rejected:");
    const unrelated = await getUnitForLearner(learner, fxA.credentialSlug, bReading);
    check("A slug + B reading rejected", unrelated.ok === false && unrelated.code === "credential_mismatch");

    section("Mismatch when enrolled only in A (not B):");
    // A fresh learner (fxB.otherLearnerId) enrolled ONLY in A, requesting a B unit.
    await enrollUserInCredential(fxB.otherLearnerId, fxA.credentialId);
    const onlyA = await getUnitForLearner(fxB.otherLearnerId, fxA.credentialSlug, bMcq);
    check("A-only learner cannot open B unit under A slug", onlyA.ok === false && onlyA.code === "credential_mismatch");

    section("The valid B slug + B unit combination still works:");
    const validB = await getUnitForLearner(learner, fxB.credentialSlug, bMcq);
    check("B slug + B unit is accessible", validB.ok === true);
    const validSubmit = await submitMcqAttempt(learner, fxB.credentialSlug, bMcq, { q1: "a" });
    check("valid B submit succeeds and grades on server", validSubmit.ok === true && validSubmit.result.passed === true);
    check("valid B submit stored exactly one attempt", (await attemptCount(learner, bMcq)) === 1);

    section("The valid A slug + A unit combination still works:");
    const validA = await getUnitForLearner(learner, fxA.credentialSlug, aMcq);
    check("A slug + A unit is accessible", validA.ok === true);
  } finally {
    // This test deliberately creates CROSS-fixture enrolments (learner in both A
    // and B; A-only learner in A). Clear all attempts + enrolments for every
    // involved user BEFORE the per-fixture cleanup so no enrolment still
    // references a node about to be deleted (ON DELETE RESTRICT).
    const allUsers = [fxA.learnerId, fxA.otherLearnerId, fxB.learnerId, fxB.otherLearnerId];
    await query(`DELETE FROM assessment_attempts WHERE user_id = ANY($1::uuid[])`, [allUsers]);
    await query(`DELETE FROM progress_records WHERE user_id = ANY($1::uuid[])`, [allUsers]);
    await query(`DELETE FROM enrollments WHERE user_id = ANY($1::uuid[])`, [allUsers]);
    await fxA.cleanup();
    await fxB.cleanup();
    await closePool();
  }

  summarize("player-binding");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
