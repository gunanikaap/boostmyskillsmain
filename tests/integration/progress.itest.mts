// Production-module integration test: progress writes + rollups. Imports and
// invokes the REAL progress services. Direct SQL only arranges fixtures.
//
// Run: node --env-file=.env.local --import tsx tests/integration/progress.itest.mts

import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import {
  markUnitProgress,
  getCredentialProgress,
  getProgrammeProgress,
  getNodeProgress,
} from "@/lib/progress/progress";
import { check, section, summarize, createFixture, closePool, type Vis } from "./harness.mts";

const VISIBLE: Vis = { pub: "published", vis: "visible" };

async function main(): Promise<void> {
  const fx = await createFixture();
  try {
    const [u1, u2, u3] = fx.unitIds;

    section("Progress write requires an active enrolment:");
    const noEnrol = await markUnitProgress(fx.learnerId, u1, "completed");
    check("mark without enrolment rejected (not_enrolled)", noEnrol.ok === false && noEnrol.code === "not_enrolled");

    await enrollUserInCredential(fx.learnerId, fx.credentialId);

    section("Progress rollups (3 eligible units; draft unit excluded):");
    check("no completions -> 0%", (await getCredentialProgress(fx.learnerId, fx.credentialId)).percentage === 0);

    const m1 = await markUnitProgress(fx.learnerId, u1, "completed");
    check("mark unit 1 completed succeeds", m1.ok === true);
    const s1 = await getCredentialProgress(fx.learnerId, fx.credentialId);
    check("credential total is 3 (hidden unit excluded)", s1.total === 3);
    check("1 of 3 complete -> 33%", s1.percentage === 33);

    await markUnitProgress(fx.learnerId, u2, "completed");
    const s2 = await getCredentialProgress(fx.learnerId, fx.credentialId);
    check("2 of 3 complete -> 67%", s2.percentage === 67);
    check("percentage bounded 0..100", s2.percentage >= 0 && s2.percentage <= 100);

    await markUnitProgress(fx.learnerId, u3, "completed");
    check("3 of 3 complete -> credential 100%", (await getCredentialProgress(fx.learnerId, fx.credentialId)).percentage === 100);
    check("programme rollup 100%", (await getProgrammeProgress(fx.learnerId, fx.programmeId)).percentage === 100);

    section("Idempotent + invalid status handling:");
    const again = await markUnitProgress(fx.learnerId, u1, "completed");
    check("repeat mark is idempotent (still ok)", again.ok === true);
    check("still 3 eligible / 100%", (await getCredentialProgress(fx.learnerId, fx.credentialId)).total === 3);
    // Invalid status is rejected by the production status validator.
    const bad = await markUnitProgress(fx.learnerId, u1, "done" as unknown as "completed");
    check("invalid status rejected (invalid_status)", bad.ok === false && bad.code === "invalid_status");

    section("Target must be a valid, visible unit:");
    const hiddenUnit = await markUnitProgress(fx.learnerId, fx.hiddenUnitId, "completed");
    check("draft/hidden unit rejected (not_visible)", hiddenUnit.ok === false && hiddenUnit.code === "not_visible");
    const notAUnit = await markUnitProgress(fx.learnerId, fx.credentialId, "completed");
    check("non-unit target rejected (wrong_node_type)", notAUnit.ok === false && notAUnit.code === "wrong_node_type");

    section("Ancestor visibility excludes units from rollups:");
    await fx.setVisibility(fx.projectId, { pub: "draft", vis: "hidden" });
    const ancHidden = await getCredentialProgress(fx.learnerId, fx.credentialId);
    check("ancestor-hidden -> 0 eligible units -> 0%", ancHidden.total === 0 && ancHidden.percentage === 0);
    await fx.setVisibility(fx.projectId, VISIBLE);

    section("Empty structure returns 0% without crashing:");
    await fx.setVisibility(fx.subsectionId, { pub: "draft", vis: "hidden" });
    const emptyCred = await getCredentialProgress(fx.learnerId, fx.credentialId);
    check("no eligible units under credential -> 0%", emptyCred.total === 0 && emptyCred.percentage === 0);
    const emptyProg = await getProgrammeProgress(fx.learnerId, fx.programmeId);
    check("programme with no eligible units -> 0%", emptyProg.total === 0 && emptyProg.percentage === 0);
    await fx.setVisibility(fx.subsectionId, VISIBLE);

    section("Section-level rollup via getNodeProgress:");
    check("section rollup 100% after all units complete", (await getNodeProgress(fx.learnerId, fx.sectionId)).percentage === 100);

    section("Progress is per-learner (no cross-learner read/leak):");
    const other = await getCredentialProgress(fx.otherLearnerId, fx.credentialId);
    check("other learner sees 0% despite this learner's completions", other.percentage === 0);
    const otherWrite = await markUnitProgress(fx.otherLearnerId, u1, "completed");
    check("other learner cannot write progress (not_enrolled)", otherWrite.ok === false && otherWrite.code === "not_enrolled");
    check("this learner still 100%", (await getCredentialProgress(fx.learnerId, fx.credentialId)).percentage === 100);
  } finally {
    await fx.cleanup();
    await closePool();
  }
  summarize("progress integration");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
