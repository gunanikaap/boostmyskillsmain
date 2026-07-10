// Micro-programme registration with credential fan-out.
//
// Registering for a published + visible programme creates ONE programme
// enrolment and ONE credential enrolment per linked ELIGIBLE credential
// (relation 'includes', published + visible + not deleted, ancestors likewise).
// Ineligible linked credentials (draft / hidden / deleted / ancestor-hidden) are
// never enrolled. The whole operation runs in a single transaction: on any
// unexpected write failure everything rolls back. Idempotency + concurrency
// safety come from the enrollments UNIQUE (user_id, node_id) constraint.
//
// ZERO-ELIGIBLE-CREDENTIALS DECISION (scope documents are silent): registering
// for a valid published + visible programme SUCCEEDS even if it currently links
// no eligible credentials. It creates the programme enrolment and fans out to
// zero credentials rather than rejecting a legitimately-published programme.
// This is deterministic and never produces bad data; see the test in
// tests/enrollment.check.mjs.

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import {
  getNodeBasics,
  isNodeEffectivelyVisible,
  getEligibleProgrammeCredentialIds,
} from "@/lib/content/visibility";
import { upsertCredentialEnrollment } from "./enrollInCredential";
import type { ProgrammeEnrollmentResult } from "./types";

/** All credential ids linked to a programme via 'includes', regardless of visibility. */
async function getAllLinkedCredentialIds(
  programmeId: string,
  db: Queryable,
): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `SELECT DISTINCT cn.id
       FROM content_links cl
       JOIN content_nodes cn ON cn.id = cl.child_id
      WHERE cl.parent_id = $1 AND cl.relation = 'includes' AND cn.node_type = 'credential'`,
    [programmeId],
  );
  return rows.map((r) => r.id);
}

// The transaction runner is injectable ONLY so tests can force a mid-fan-out
// write failure and prove the REAL `withTransaction` rolls the whole operation
// back. Production always uses the default (`withTransaction`).
type TransactionRunner = typeof withTransaction;

export async function enrollUserInProgramme(
  userId: string,
  programmeId: string,
  db: Queryable = { query },
  runTransaction: TransactionRunner = withTransaction,
): Promise<ProgrammeEnrollmentResult> {
  const node = await getNodeBasics(programmeId, db);
  if (!node) return { ok: false, code: "not_found" };
  if (node.node_type !== "programme") return { ok: false, code: "wrong_node_type" };
  if (!(await isNodeEffectivelyVisible(programmeId, db))) {
    return { ok: false, code: "not_visible" };
  }

  // Eligible (fan-out targets) and the full linked set (to report what was skipped).
  const eligibleIds = await getEligibleProgrammeCredentialIds(programmeId, db);
  const allLinkedIds = await getAllLinkedCredentialIds(programmeId, db);
  const eligibleSet = new Set(eligibleIds);
  const skippedCredentialIds = allLinkedIds.filter((id) => !eligibleSet.has(id));

  // Single transaction: programme enrolment + every eligible credential enrolment.
  const result = await runTransaction(async (tx) => {
    const programme = await upsertCredentialEnrollment(tx, userId, programmeId, "direct", null);
    const credentials: Array<{ created: boolean; enrollment: typeof programme.enrollment }> = [];
    for (const credentialId of eligibleIds) {
      credentials.push(
        await upsertCredentialEnrollment(tx, userId, credentialId, "programme", programmeId),
      );
    }
    return { createdProgramme: programme.created, programme: programme.enrollment, credentials };
  });

  return {
    ok: true,
    createdProgramme: result.createdProgramme,
    programme: result.programme,
    credentials: result.credentials,
    skippedCredentialIds,
  };
}
