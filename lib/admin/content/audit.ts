// Day 6 audit trail — writes to the EXISTING Day 1 `audit_events` table.
// No schema change; nothing wrote audit events before Day 6, so this module also
// establishes the conventions.
//
// Columns available (001_core_schema.sql):
//   actor_id uuid NULL -> users(id) ON DELETE SET NULL
//   action text NOT NULL, entity_type text, entity_id uuid, summary text,
//   diff jsonb, created_at timestamptz DEFAULT now()
//
// PRIVACY: `diff` carries a WHITELISTED field summary only. Never secrets, never
// raw file contents, never learner personal data. Banner events record the file
// id / content type / size — not the bytes and not the original filename.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";

export type AuditEntityType = "project" | "credential" | "programme";

export type AuditAction =
  | "project_created"
  | "project_updated"
  | "project_published"
  | "project_hidden"
  | "project_unhidden"
  | "credential_created"
  | "credential_updated"
  | "credential_published"
  | "credential_hidden"
  | "credential_unhidden"
  | "programme_created"
  | "programme_updated"
  | "programme_published"
  | "programme_hidden"
  | "programme_unhidden"
  | "programme_credentials_linked"
  | "banner_uploaded";

/** Values that are safe to persist in audit_events.diff. */
export type AuditMetadata = Record<string, string | number | boolean | null | string[]>;

/**
 * Record one admin action.
 *
 * ATOMICITY: the caller MUST pass its transaction-scoped `db` (the `tx` from
 * withTransaction) so the audit row commits with the mutation and rolls back with
 * it. Two directions matter, and both are required:
 *
 *   - a mutation that commits without its audit row would leave an unrecorded
 *     admin change;
 *   - an audit row that commits for a mutation that rolled back would be a lie.
 *
 * So a failure here is deliberately NOT swallowed: it propagates, the enclosing
 * transaction rolls back, and the content mutation is undone with it. An admin
 * change that cannot be audited does not happen.
 * (tests/integration/admin-content.itest.mts forces an audit failure and asserts
 * the content mutation is rolled back.)
 */
export async function recordAuditEvent(
  actorUserId: string,
  action: AuditAction,
  entityType: AuditEntityType,
  entityId: string,
  metadata: AuditMetadata = {},
  db: Queryable = { query },
): Promise<void> {
  await db.query(
    `INSERT INTO audit_events (actor_id, action, entity_type, entity_id, summary, diff)
     VALUES ($1, $2, $3, $4::uuid, $5, $6::jsonb)`,
    [
      actorUserId,
      action,
      entityType,
      entityId,
      `${action} by ${actorUserId}`,
      JSON.stringify(metadata),
    ],
  );
}

/** Names of the fields that changed — the values themselves are not logged. */
export function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) {
      changed.push(key);
    }
  }
  return changed.sort();
}
