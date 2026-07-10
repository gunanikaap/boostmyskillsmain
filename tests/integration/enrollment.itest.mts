// Production-module integration test: credential enrolment, programme fan-out,
// transaction rollback, idempotency, another-learner scoping, and learning-summary
// effective visibility. Imports and invokes the REAL TypeScript services; direct
// SQL is used ONLY to arrange fixtures, reset, and inspect counts.
//
// Run: node --env-file=.env.local --import tsx tests/integration/enrollment.itest.mts

import { query } from "@/lib/db/pool";
import { withTransaction } from "@/lib/db/tx";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { enrollUserInProgramme } from "@/lib/enrollments/enrollInProgramme";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { listUserLearningProgress } from "@/lib/progress/learningSummary";
import {
  check,
  checkThrows,
  section,
  summarize,
  createFixture,
  countEnrollments,
  closePool,
  type Vis,
} from "./harness.mts";

const VISIBLE: Vis = { pub: "published", vis: "visible" };

async function resetUser(userId: string): Promise<void> {
  await query(`DELETE FROM progress_records WHERE user_id = $1`, [userId]);
  await query(`DELETE FROM enrollments WHERE user_id = $1`, [userId]);
}

async function main(): Promise<void> {
  const fx = await createFixture();
  try {
    section("Credential enrolment (real enrollUserInCredential):");
    const r1 = await enrollUserInCredential(fx.learnerId, fx.credentialId);
    check("published+visible credential enrol succeeds", r1.ok === true);
    check("first enrol created a row", r1.ok === true && r1.created === true);
    check("exactly one enrolment row", (await countEnrollments(fx.learnerId, fx.credentialId)) === 1);

    const r2 = await enrollUserInCredential(fx.learnerId, fx.credentialId);
    check("repeat enrol is idempotent (not created)", r2.ok === true && r2.created === false);
    check("still exactly one row", (await countEnrollments(fx.learnerId, fx.credentialId)) === 1);
    check("isUserEnrolledInCredential true", await isUserEnrolledInCredential(fx.learnerId, fx.credentialId));

    section("Credential enrolment is rejected for ineligible targets:");
    await fx.setVisibility(fx.credentialId, { pub: "draft", vis: "visible" });
    check("draft credential rejected (not_visible)", (await enrollUserInCredential(fx.otherLearnerId, fx.credentialId)).ok === false);
    await fx.setVisibility(fx.credentialId, { pub: "published", vis: "hidden" });
    check("hidden credential rejected (not_visible)", (await enrollUserInCredential(fx.otherLearnerId, fx.credentialId)).ok === false);
    await fx.setVisibility(fx.credentialId, VISIBLE);
    await fx.setVisibility(fx.projectId, { pub: "draft", vis: "hidden" });
    check("credential under hidden ancestor rejected", (await enrollUserInCredential(fx.otherLearnerId, fx.credentialId)).ok === false);
    await fx.setVisibility(fx.projectId, VISIBLE);
    const wrongKind = await enrollUserInCredential(fx.learnerId, fx.unitIds[0]);
    check("wrong node kind (unit) rejected", wrongKind.ok === false && wrongKind.code === "wrong_node_type");
    check("other learner has no rows from the rejected attempts", (await countEnrollments(fx.otherLearnerId, fx.credentialId)) === 0);

    section("Programme registration fan-out (real enrollUserInProgramme):");
    await resetUser(fx.learnerId);
    const p1 = await enrollUserInProgramme(fx.learnerId, fx.programmeId);
    check("programme registration succeeds", p1.ok === true);
    check("one programme enrolment row", (await countEnrollments(fx.learnerId, fx.programmeId)) === 1);
    check("fan-out enrolled the linked eligible credential", (await countEnrollments(fx.learnerId, fx.credentialId)) === 1);
    check("fan-out result lists exactly one credential", p1.ok === true && p1.credentials.length === 1);

    section("Repeated programme registration is idempotent:");
    const p2 = await enrollUserInProgramme(fx.learnerId, fx.programmeId);
    check("repeat does not recreate programme row", p2.ok === true && p2.createdProgramme === false);
    check("programme count still 1", (await countEnrollments(fx.learnerId, fx.programmeId)) === 1);
    check("credential count still 1", (await countEnrollments(fx.learnerId, fx.credentialId)) === 1);

    section("Ineligible linked credential is skipped, not enrolled:");
    await resetUser(fx.learnerId);
    await fx.setVisibility(fx.credentialId, { pub: "published", vis: "hidden" });
    const p3 = await enrollUserInProgramme(fx.learnerId, fx.programmeId);
    check("programme still registered", p3.ok === true && (await countEnrollments(fx.learnerId, fx.programmeId)) === 1);
    check("hidden linked credential NOT enrolled", (await countEnrollments(fx.learnerId, fx.credentialId)) === 0);
    check("hidden credential reported as skipped", p3.ok === true && p3.skippedCredentialIds.includes(fx.credentialId));
    await fx.setVisibility(fx.credentialId, VISIBLE);

    section("Fan-out failure rolls back the WHOLE operation (real withTransaction):");
    await resetUser(fx.otherLearnerId);
    // Inject a runner that forces the 2nd enrollments INSERT (the credential) to fail.
    const faultyRunner: typeof withTransaction = (fn) =>
      withTransaction(async (tx) => {
        let inserts = 0;
        const wrapped = {
          query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> {
            if (/INSERT INTO enrollments/i.test(text)) {
              inserts++;
              if (inserts === 2) throw new Error("injected fan-out write failure");
            }
            return tx.query<T>(text, params);
          },
        };
        return fn(wrapped);
      });
    await checkThrows("fan-out with injected failure throws", () =>
      enrollUserInProgramme(fx.otherLearnerId, fx.programmeId, { query }, faultyRunner),
    );
    check("rolled back: no programme enrolment row", (await countEnrollments(fx.otherLearnerId, fx.programmeId)) === 0);
    check("rolled back: no credential enrolment row", (await countEnrollments(fx.otherLearnerId, fx.credentialId)) === 0);

    section("Learning summary respects CURRENT effective visibility:");
    await resetUser(fx.learnerId);
    await enrollUserInCredential(fx.learnerId, fx.credentialId);
    await enrollUserInProgramme(fx.learnerId, fx.programmeId);
    const seesBoth = await listUserLearningProgress(fx.learnerId);
    check("visible credential appears in summary", seesBoth.credentials.some((c) => c.nodeId === fx.credentialId));
    check("visible programme appears in summary", seesBoth.programmes.some((p) => p.nodeId === fx.programmeId));

    await fx.setVisibility(fx.credentialId, { pub: "published", vis: "hidden" });
    const credHidden = await listUserLearningProgress(fx.learnerId);
    check("hidden-after-enrol credential is excluded", !credHidden.credentials.some((c) => c.nodeId === fx.credentialId));
    check("programme still shown while it is visible", credHidden.programmes.some((p) => p.nodeId === fx.programmeId));

    await fx.setVisibility(fx.credentialId, { pub: "draft", vis: "visible" });
    const credDraft = await listUserLearningProgress(fx.learnerId);
    check("draft-after-enrol credential is excluded", !credDraft.credentials.some((c) => c.nodeId === fx.credentialId));

    await fx.setVisibility(fx.credentialId, { pub: "published", vis: "visible", deleted: true });
    const credDeleted = await listUserLearningProgress(fx.learnerId);
    check("soft-deleted-after-enrol credential is excluded", !credDeleted.credentials.some((c) => c.nodeId === fx.credentialId));
    await fx.setVisibility(fx.credentialId, VISIBLE);

    await fx.setVisibility(fx.projectId, { pub: "draft", vis: "hidden" });
    const ancHidden = await listUserLearningProgress(fx.learnerId);
    check("ancestor-hidden credential is excluded", !ancHidden.credentials.some((c) => c.nodeId === fx.credentialId));
    check("ancestor-hidden programme is excluded", !ancHidden.programmes.some((p) => p.nodeId === fx.programmeId));
    await fx.setVisibility(fx.projectId, VISIBLE);
    const restored = await listUserLearningProgress(fx.learnerId);
    check("restoring visibility restores summary", restored.credentials.some((c) => c.nodeId === fx.credentialId));

    section("Another learner cannot see this learner's enrolments:");
    const otherSummary = await listUserLearningProgress(fx.otherLearnerId);
    check("other learner summary excludes this learner's credential", !otherSummary.credentials.some((c) => c.nodeId === fx.credentialId));
    check("other learner summary excludes this learner's programme", !otherSummary.programmes.some((p) => p.nodeId === fx.programmeId));
  } finally {
    await fx.cleanup();
    await closePool();
  }
  summarize("enrolment integration");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
