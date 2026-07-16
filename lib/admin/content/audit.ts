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

// Day 7 widens both unions for the native builder, the certification-rule editor and
// maintenance mode. `setting` is the only entity type with no content_nodes row, so
// its events carry a NULL entity_id (the column is nullable).
export type AuditEntityType =
  | "project"
  | "credential"
  | "programme"
  | "section"
  | "subsection"
  | "unit"
  | "setting"
  // Day 8 — OLX import (an import job has no content_nodes row, so a rejected/failed
  // event carries a NULL entity_id, exactly like `setting`).
  | "olx_import";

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
  | "banner_uploaded"
  // Day 7 — native builder
  | "section_created"
  | "section_updated"
  | "section_archived"
  | "section_deleted"
  | "sections_reordered"
  | "subsection_created"
  | "subsection_updated"
  | "subsection_archived"
  | "subsection_deleted"
  | "subsections_reordered"
  | "unit_created"
  | "unit_updated"
  | "unit_archived"
  | "unit_deleted"
  | "units_reordered"
  // Day 7 — certification rule + maintenance mode
  | "certification_rule_updated"
  | "maintenance_mode_enabled"
  | "maintenance_mode_disabled"
  // Day 8 — OLX import lifecycle
  | "olx_import_succeeded"
  | "olx_import_rejected"
  | "olx_import_failed"
  // Day 9 — OLX export lifecycle (additive; no Day 8 action is changed)
  | "olx_export_succeeded"
  | "olx_export_failed";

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
  /** Null only for `setting` events, which have no content_nodes row. */
  entityId: string | null,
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
