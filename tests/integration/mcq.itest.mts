// Production-module integration test: server-side MCQ grading, attempt storage,
// attempt limits, concurrency, and answer-key non-leakage. Invokes the REAL MCQ
// services; direct SQL only arranges the fixture and inspects stored rows.
//
// Run: node --env-file=.env.local --import tsx tests/integration/mcq.itest.mts

import { query } from "@/lib/db/pool";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import {
  submitMcqAttempt,
  getAssessmentAttempts,
  getRemainingAttempts,
} from "@/lib/player/mcq";
import { getUnitForLearner } from "@/lib/player/getUnitForLearner";
import { getCredentialProgress } from "@/lib/progress/progress";
import { check, section, summarize, createFixture, closePool } from "./harness.mts";

const TWO_Q = {
  pass_mark: 50,
  attempt_limit: 1,
  questions: [
    { id: "q1", prompt: "Q1?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct_option_ids: ["a"] },
    { id: "q2", prompt: "Q2?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct_option_ids: ["a"] },
  ],
};

async function setMcq(unitId: string, attemptLimit: number): Promise<void> {
  await query(`UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`, [
    unitId,
    JSON.stringify({ unit_type: "mcq", mcq: { ...TWO_Q, attempt_limit: attemptLimit } }),
  ]);
}

async function main(): Promise<void> {
  const fx = await createFixture();
  const [unitPass, unitFail, unitConc] = fx.unitIds;
  try {
    await setMcq(unitPass, 1);
    await setMcq(unitFail, 1);
    await setMcq(unitConc, 1);
    await enrollUserInCredential(fx.learnerId, fx.credentialId);

    section("Learner-facing MCQ payload does not expose correct answers:");
    const access = await getUnitForLearner(fx.learnerId, fx.credentialSlug, unitPass);
    check("mcq accessible", access.ok === true);
    if (access.ok) {
      check("serialized safe MCQ has NO answer key", !/correct/i.test(JSON.stringify(access.unit.mcq)));
    }

    section("Correct answers pass when percentage meets the pass mark:");
    const pass = await submitMcqAttempt(fx.learnerId, fx.credentialSlug, unitPass, { q1: "a", q2: "a" });
    check("submit ok", pass.ok === true);
    if (pass.ok) {
      check("percentage 100 (server-computed)", pass.result.percentage === 100);
      check("passed true", pass.result.passed === true);
      check("attempt number 1", pass.result.attemptNumber === 1);
      check("score 2 of 2", pass.result.score === 2 && pass.result.maxScore === 2);
    }

    section("An assessment_attempts row is created and progress is updated:");
    const rows = await query<{ n: number; passed: boolean; percentage: string; pass_mark: number; answers: unknown }>(
      `SELECT count(*)::int AS n, bool_and(passed) AS passed, max(percentage) AS percentage,
              max(pass_mark) AS pass_mark, (array_agg(answers))[1] AS answers
         FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
      [fx.learnerId, unitPass],
    );
    check("exactly one attempt row stored", rows[0]?.n === 1);
    check("stored passed=true", rows[0]?.passed === true);
    check("stored percentage=100", Number(rows[0]?.percentage) === 100);
    check("stored answer key NOT present in answers jsonb", !/correct/i.test(JSON.stringify(rows[0]?.answers)));
    const prog = await getCredentialProgress(fx.learnerId, fx.credentialId);
    check("passing MCQ marks the unit complete (progress > 0)", prog.completed >= 1);

    section("Client-supplied score/passed/answer-key fields are IGNORED (server grades):");
    const cheat = await submitMcqAttempt(fx.learnerId, fx.credentialSlug, unitFail, {
      q1: "b", // wrong
      q2: "b", // wrong
      score: 100,
      passed: true,
      percentage: 100,
      correct_option_ids: ["b"],
    } as unknown);
    check("submit ok", cheat.ok === true);
    if (cheat.ok) {
      check("server grades wrong answers as 0%", cheat.result.percentage === 0);
      check("server marks it NOT passed (client 'passed:true' ignored)", cheat.result.passed === false);
    }

    section("Default one-attempt limit is enforced:");
    const remainingAfter = await getRemainingAttempts(fx.learnerId, unitPass);
    check("no attempts remaining after the single attempt", remainingAfter.remaining === 0);
    const second = await submitMcqAttempt(fx.learnerId, fx.credentialSlug, unitPass, { q1: "a", q2: "a" });
    check("second submission blocked (attempt_limit_reached)", second.ok === false && (second as { code: string }).code === "attempt_limit_reached");
    const stillOne = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
      [fx.learnerId, unitPass],
    );
    check("still exactly one stored attempt", stillOne[0]?.n === 1);

    section("Prior result is retrievable after the limit is reached:");
    const attempts = await getAssessmentAttempts(fx.learnerId, unitPass);
    check("prior attempt returned", attempts.length === 1 && attempts[0].passed === true);
    check("prior attempt exposes no answer key", !/correct/i.test(JSON.stringify(attempts)));

    section("Concurrent duplicate submissions cannot bypass the one-attempt limit:");
    const [r1, r2] = await Promise.all([
      submitMcqAttempt(fx.learnerId, fx.credentialSlug, unitConc, { q1: "a", q2: "a" }),
      submitMcqAttempt(fx.learnerId, fx.credentialSlug, unitConc, { q1: "a", q2: "a" }),
    ]);
    const okCount = [r1, r2].filter((r) => r.ok).length;
    check("exactly one concurrent submission succeeded", okCount === 1);
    const concRows = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
      [fx.learnerId, unitConc],
    );
    check("exactly one attempt row despite concurrency", concRows[0]?.n === 1);

    section("Non-enrolled learner cannot submit:");
    const other = await submitMcqAttempt(fx.otherLearnerId, fx.credentialSlug, unitPass, { q1: "a", q2: "a" });
    check("non-enrolled submission denied (not_enrolled)", other.ok === false && (other as { code: string }).code === "not_enrolled");
  } finally {
    // assessment_attempts references users/nodes with ON DELETE RESTRICT — clear
    // this fixture's attempts before the harness removes users/nodes.
    await query(`DELETE FROM assessment_attempts WHERE user_id = ANY($1::uuid[])`, [
      [fx.learnerId, fx.otherLearnerId],
    ]);
    await fx.cleanup();
    await closePool();
  }

  summarize("mcq");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
