// Day 7 — maintenance mode: the DATABASE half.
//
// Stored in the EXISTING `settings` table under the key the Day 1 seed already created:
//
//   key   = 'maintenance_mode'
//   value = { "enabled": bool, "message": string, "updatedAt": ISO, "updatedBy": string }
//
// The seed's shape is `{"enabled": false}`; the Day 7 fields are additive and every read
// tolerates their absence, so an un-migrated row still parses. No migration, and no new
// environment variable — the toggle is data, not configuration.
//
// The pure parsing/validation lives in ./maintenanceState.ts (no imports at all, so the
// test runner loads it directly). The redirect gate lives in ./maintenanceGuard.ts.

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "@/lib/admin/content/guard";
import { recordAuditEvent } from "@/lib/admin/content/audit";
import type { AdminResult } from "@/lib/admin/content/types";
import { getSetting, setSetting } from "./settings";
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_KEY,
  parseMaintenanceState,
  validateMaintenanceMessage,
  type MaintenanceState,
} from "./maintenanceState";

export {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_KEY,
  parseMaintenanceState,
  validateMaintenanceMessage,
};
export type { MaintenanceState };

/**
 * The current maintenance state, read fresh from the database.
 *
 * Never cached. Every caller is a `force-dynamic` server layout or a server action, so an
 * admin toggling maintenance takes effect on the very next request — which is what a live
 * demo (and a real incident) needs.
 */
export async function getMaintenanceState(db: Queryable = { query }): Promise<MaintenanceState> {
  const value = await getSetting(MAINTENANCE_KEY, db);
  return parseMaintenanceState(value);
}

/**
 * Enable or disable maintenance mode. Admin-only, audited, transactional.
 *
 * The settings write and the audit row share ONE transaction, so a toggle that cannot be
 * audited does not happen — the same contract as every Day 6 mutation.
 */
export async function setMaintenanceMode(
  actorId: string | null,
  enabled: boolean,
  message?: string,
): Promise<AdminResult<MaintenanceState>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const text = typeof message === "string" ? message.trim() : "";
  const validation = validateMaintenanceMessage(text);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { message: validation.error! } };
  }

  const next: MaintenanceState = {
    enabled,
    message: text.length > 0 ? text : DEFAULT_MAINTENANCE_MESSAGE,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.value.id, // the user id, never the email
  };

  return withTransaction(async (tx) => {
    await setSetting(MAINTENANCE_KEY, next, "Maintenance mode toggle", tx);
    await recordAuditEvent(
      actor.value.id,
      enabled ? "maintenance_mode_enabled" : "maintenance_mode_disabled",
      "setting",
      null, // `setting` events have no content_nodes row; entity_id is nullable.
      { key: MAINTENANCE_KEY, enabled },
      tx,
    );
    return { ok: true as const, value: next };
  });
}
