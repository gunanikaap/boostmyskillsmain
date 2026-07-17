// Learner-initiated withdrawal from a micro-programme or a micro-credential.
//
// INDEPENDENCE IS THE RULE. A micro-credential is not part of a micro-programme; a
// programme merely `includes` it (they are siblings under a project, and the visibility
// ancestor walk only follows `contains`). So an enrolment in a credential is the learner's
// own, whatever put it there, and NOTHING about a programme reaches into it:
//
//   * hiding or drafting a programme does not disturb its credentials — that already held,
//     and tests/integration/withdraw.itest.mts pins it;
//   * leaving a programme withdraws THE PROGRAMME AND NOTHING ELSE. The credentials it
//     added stay in My learning, and the learner leaves each one separately if they want.
//
// An earlier version of this file un-did the registration fan-out (leaving a programme also
// withdrew the credentials it had added). That coupled the two in the one direction the
// model says they are not coupled, so it is gone. The consequence is deliberate: a learner
// who registers for a programme and then leaves it keeps the courses in My learning.
//
// WHAT IT TOUCHES: enrolment rows only. Progress records, assessment attempts and issued
// certificates are NEVER read or written here. Withdrawing is "I am not taking this any
// more", not "erase what I did" — re-enrolling finds progress exactly where it was, and a
// certificate already earned stays earned and stays listed (listCertificatesForUser selects
// on user_id alone and never joins enrolments).
//
// WHY 'withdrawn' AND NOT DELETE: the row is history — when the learner joined, and that
// they were once enrolled. Every read path already filters on status = 'active', so
// flipping the status is all it takes to remove it from the learner's view.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { getNodeBasics } from "@/lib/content/visibility";

export interface WithdrawResult {
  ok: boolean;
  code?: "not_found" | "wrong_node_type";
  /** False when there was no active enrolment to withdraw (idempotent re-submit). */
  withdrew: boolean;
}

async function withdraw(
  userId: string,
  nodeId: string,
  expected: "programme" | "credential",
  db: Queryable,
): Promise<WithdrawResult> {
  const node = await getNodeBasics(nodeId, db);
  if (!node) return { ok: false, code: "not_found", withdrew: false };
  if (node.node_type !== expected) return { ok: false, code: "wrong_node_type", withdrew: false };

  // Deliberately NO visibility check. Content hidden or drafted after the learner enrolled
  // must not trap them in it — leaving is always allowed.
  //
  // One statement, so no transaction: there is nothing to keep consistent with anything.
  const rows = await db.query<{ id: string }>(
    `UPDATE enrollments SET status = 'withdrawn'
      WHERE user_id = $1 AND node_id = $2 AND status = 'active'
      RETURNING id`,
    [userId, nodeId],
  );
  return { ok: true, withdrew: rows.length > 0 };
}

export function withdrawUserFromProgramme(
  userId: string,
  programmeId: string,
  db: Queryable = { query },
): Promise<WithdrawResult> {
  return withdraw(userId, programmeId, "programme", db);
}

export function withdrawUserFromCredential(
  userId: string,
  credentialId: string,
  db: Queryable = { query },
): Promise<WithdrawResult> {
  return withdraw(userId, credentialId, "credential", db);
}
