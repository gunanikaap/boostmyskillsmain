// Credential enrolment service.
//
// SECURITY: `userId` is ALWAYS the server-derived, authenticated user id (from
// the Day 2 auth adapter at the route/action boundary). This module never reads
// a user id from client input. Idempotency + concurrency safety come from the
// `enrollments UNIQUE (user_id, node_id)` constraint via ON CONFLICT — never a
// read-then-write race.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import {
  getNodeBasics,
  isNodeEffectivelyVisible,
} from "@/lib/content/visibility";
import type {
  CredentialEnrollmentResult,
  EnrollmentRecord,
  EnrollmentSource,
} from "./types";

interface EnrollmentRow {
  id: string;
  user_id: string;
  node_id: string;
  status: string;
  metadata: { source?: string; programme_id?: string } | null;
  enrolled_at: string;
  created: boolean;
}

function toRecord(row: EnrollmentRow): EnrollmentRecord {
  const source: EnrollmentSource = row.metadata?.source === "programme" ? "programme" : "direct";
  return {
    id: row.id,
    userId: row.user_id,
    nodeId: row.node_id,
    status: row.status === "active" ? "active" : "inactive",
    source,
    programmeId: row.metadata?.programme_id ?? null,
    enrolledAt: row.enrolled_at,
  };
}

/**
 * Idempotent, concurrency-safe upsert of an active enrolment. The visibility /
 * node-type checks are the caller's responsibility (so the programme fan-out can
 * validate once and reuse this inside its transaction). On conflict the existing
 * row's source metadata is preserved (a direct enrol never clobbers a programme
 * origin). `created` is true only when a brand new row was inserted.
 */
export async function upsertCredentialEnrollment(
  db: Queryable,
  userId: string,
  credentialId: string,
  source: EnrollmentSource,
  programmeId: string | null,
): Promise<{ created: boolean; enrollment: EnrollmentRecord }> {
  const metadata =
    source === "programme" && programmeId
      ? { source, programme_id: programmeId }
      : { source };

  const rows = await db.query<EnrollmentRow>(
    `INSERT INTO enrollments (user_id, node_id, status, metadata)
     VALUES ($1, $2, 'active', $3::jsonb)
     ON CONFLICT (user_id, node_id)
     DO UPDATE SET status = 'active'
     RETURNING id, user_id, node_id, status, metadata, enrolled_at, (xmax = 0) AS created`,
    [userId, credentialId, JSON.stringify(metadata)],
  );
  const row = rows[0];
  return { created: row.created, enrollment: toRecord(row) };
}

/**
 * Enrol an authenticated learner in a single credential. Rejects anything that
 * is not a published + visible + non-deleted credential whose ancestors are all
 * likewise visible.
 */
export async function enrollUserInCredential(
  userId: string,
  credentialId: string,
  db: Queryable = { query },
): Promise<CredentialEnrollmentResult> {
  const node = await getNodeBasics(credentialId, db);
  if (!node) return { ok: false, code: "not_found" };
  if (node.node_type !== "credential") return { ok: false, code: "wrong_node_type" };
  if (!(await isNodeEffectivelyVisible(credentialId, db))) {
    return { ok: false, code: "not_visible" };
  }
  const { created, enrollment } = await upsertCredentialEnrollment(
    db,
    userId,
    credentialId,
    "direct",
    null,
  );
  return { ok: true, created, enrollment };
}
