// Reading/Video progress actions for the player.
//
// Reuses the Day 3 progress service (markUnitProgress) which already enforces
// enrolment + effective visibility and is an idempotent upsert. Two operations:
//   * markUnitOpened  — set a unit `in_progress` on first open WITHOUT ever
//     downgrading an already-`completed` unit (ON CONFLICT DO NOTHING).
//   * markReadingOrVideoComplete — the "Mark complete" action for reading/video
//     units. MCQ units are NOT completable this way (they complete only by
//     passing the graded attempt), so this refuses non-reading/video units.
//
// All operations are scoped to the server-derived `userId`.

import { query } from "@/lib/db/pool";
import { markUnitProgress } from "@/lib/progress/progress";
import { getUnitForLearner } from "./getUnitForLearner";
import type { MarkProgressResult } from "@/lib/progress/types";

export type MarkCompleteError =
  | "not_found"
  | "wrong_node_type"
  | "not_visible"
  | "no_credential"
  | "credential_mismatch"
  | "not_enrolled"
  | "not_completable";

export type MarkCompleteResult = { ok: true } | { ok: false; code: MarkCompleteError };

/**
 * Best-effort "learner opened this unit". Creates an `in_progress` record only
 * when none exists — it NEVER downgrades a `completed` unit and never touches
 * another learner's rows. Requires the unit to be accessible to this learner.
 */
export async function markUnitOpened(
  userId: string,
  credentialSlug: string,
  unitId: string,
): Promise<void> {
  // Full authorization INCLUDING the route-credential/unit binding (D4-CODEX-001).
  const access = await getUnitForLearner(userId, credentialSlug, unitId);
  if (!access.ok) return; // silently no-op on inaccessible / mismatched units
  await query(
    `INSERT INTO progress_records (user_id, node_id, status, completion)
     VALUES ($1, $2, 'in_progress', 0.5)
     ON CONFLICT (user_id, node_id) DO NOTHING`,
    [userId, unitId],
  );
}

/** "Mark complete" for a reading or video unit (idempotent). */
export async function markReadingOrVideoComplete(
  userId: string,
  credentialSlug: string,
  unitId: string,
): Promise<MarkCompleteResult> {
  // Rejects (before any write) when the unit does not belong to the requested
  // credential slug, even if the learner is enrolled in the unit's real
  // credential (D4-CODEX-001).
  const access = await getUnitForLearner(userId, credentialSlug, unitId);
  if (!access.ok) return { ok: false, code: access.code };
  if (access.unit.unitType !== "reading" && access.unit.unitType !== "video") {
    return { ok: false, code: "not_completable" };
  }
  const res: MarkProgressResult = await markUnitProgress(userId, unitId, "completed");
  if (!res.ok) return { ok: false, code: "not_enrolled" };
  return { ok: true };
}
