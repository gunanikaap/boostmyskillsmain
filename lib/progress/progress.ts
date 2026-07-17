// Progress records + rollups.
//
// SECURITY: every function is scoped to the server-derived `userId`; a learner
// can only ever read or write their own progress. Writing unit progress requires
// an ACTIVE enrolment in the unit's credential, and the unit (with its whole
// ancestry) must be effectively visible.
//
// ROLLUP FORMULA (scope documents do not define one, so this is the documented
// fallback):
//   node percentage      = completed eligible descendant units
//                          / total eligible descendant units * 100
//   programme percentage = completed eligible units across its linked eligible
//                          credentials / total such units * 100
//   zero eligible units  = 0%   (never a divide-by-zero / NaN)
// Draft / hidden / deleted / ancestor-hidden units are NOT eligible and are
// excluded from both numerator and denominator. Credentials linked more than
// once by a programme are de-duplicated, as are shared units.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import {
  getNodeBasics,
  isNodeEffectivelyVisible,
  getEligibleUnitIdsUnder,
  getEligibleProgrammeCredentialIds,
} from "@/lib/content/visibility";
import { resolveExactUnitCredentialId, unitHasExactPathInCredential } from "@/lib/content/hierarchyIntegrity";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import {
  isProgressStatus,
  type MarkProgressResult,
  type ProgressStatus,
  type ProgressSummary,
} from "./types";

const COMPLETION: Record<ProgressStatus, number> = {
  not_started: 0,
  in_progress: 0.5,
  completed: 1,
};

/** Deterministic, bounded 0..100 percentage. Zero eligible units -> 0. */
export function computeSummary(total: number, completed: number): ProgressSummary {
  if (total <= 0) return { total: 0, completed: 0, percentage: 0 };
  const bounded = Math.max(0, Math.min(completed, total));
  const percentage = Math.max(0, Math.min(100, Math.round((bounded / total) * 100)));
  return { total, completed: bounded, percentage };
}

async function countCompleted(
  userId: string,
  unitIds: readonly string[],
  db: Queryable,
): Promise<number> {
  if (unitIds.length === 0) return 0;
  const rows = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM progress_records
      WHERE user_id = $1 AND status = 'completed' AND node_id = ANY($2::uuid[])`,
    [userId, unitIds],
  );
  return rows[0]?.n ?? 0;
}

/**
 * Write a learner's progress for one unit. Requires: a valid, effectively-visible
 * unit; a valid status; and an active enrolment in the unit's credential. The
 * write is an idempotent upsert (progress_records UNIQUE (user_id, node_id)).
 */
export async function markUnitProgress(
  userId: string,
  unitId: string,
  status: ProgressStatus,
  db: Queryable = { query },
): Promise<MarkProgressResult> {
  if (!isProgressStatus(status)) return { ok: false, code: "invalid_status" };

  const node = await getNodeBasics(unitId, db);
  if (!node) return { ok: false, code: "not_found" };
  if (node.node_type !== "unit") return { ok: false, code: "wrong_node_type" };
  if (!(await isNodeEffectivelyVisible(unitId, db))) return { ok: false, code: "not_visible" };

  // D7-RR2-001: resolve the unit's UNIQUE owning credential via the exact authored path (not
  // the nearest ancestor). A rogue `Credential -> Unit`, a wrong-kind intermediate, or a unit
  // with two Subsection parents (two full credential paths) yields null and fails closed, so
  // progress can never be written for a malformed or ambiguously-owned unit — even on a direct
  // service call that bypassed the player's own gate.
  const credentialId = await resolveExactUnitCredentialId(unitId, db);
  if (!credentialId || !(await isUserEnrolledInCredential(userId, credentialId, db))) {
    return { ok: false, code: "not_enrolled" };
  }

  const completion = COMPLETION[status];
  await db.query(
    `INSERT INTO progress_records (user_id, node_id, status, completion, completed_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'completed' THEN now() ELSE NULL END)
     ON CONFLICT (user_id, node_id) DO UPDATE
       SET status = EXCLUDED.status,
           completion = EXCLUDED.completion,
           completed_at = CASE WHEN EXCLUDED.status = 'completed' THEN now() ELSE NULL END`,
    [userId, unitId, status, completion],
  );
  return { ok: true, status };
}

/**
 * Visible units under `nodeId`. When `nodeId` is a CREDENTIAL, the denominator is restricted to
 * units on the EXACT authored path Credential -> Section -> Subsection -> Unit (D7-RR3-002), so a
 * malformed/ambiguous ACTIVE unit — a rogue direct `Credential -> Unit`, a valid-path-plus-shortcut
 * unit, or a shared/two-full-path unit — cannot distort completion. This is exactly the set the
 * learner player tree presents (which prunes the same units), keeping progress and the player
 * consistent. For other container kinds the visible-descendant set is unchanged.
 */
async function eligibleUnitIdsForRollup(nodeId: string, db: Queryable): Promise<string[]> {
  const visible = await getEligibleUnitIdsUnder(nodeId, db);
  if (visible.length === 0) return visible;
  const kindRows = await db.query<{ node_type: string }>(
    `SELECT node_type FROM content_nodes WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [nodeId],
  );
  if (kindRows[0]?.node_type !== "credential") return visible;
  const exact: string[] = [];
  for (const unitId of visible) {
    if (await unitHasExactPathInCredential(nodeId, unitId, db)) exact.push(unitId);
  }
  return exact;
}

/** Progress rollup for any container node (credential / section / subsection). */
export async function getNodeProgress(
  userId: string,
  nodeId: string,
  db: Queryable = { query },
): Promise<ProgressSummary> {
  const unitIds = await eligibleUnitIdsForRollup(nodeId, db);
  const completed = await countCompleted(userId, unitIds, db);
  return computeSummary(unitIds.length, completed);
}

/** Alias for readability at call sites. */
export const getCredentialProgress = getNodeProgress;

/** Any progress record at all against these units — `in_progress` counts. */
async function countTouched(
  userId: string,
  unitIds: readonly string[],
  db: Queryable,
): Promise<number> {
  if (unitIds.length === 0) return 0;
  const rows = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM progress_records
      WHERE user_id = $1 AND node_id = ANY($2::uuid[])`,
    [userId, unitIds],
  );
  return rows[0]?.n ?? 0;
}

export interface NodeProgressState extends ProgressSummary {
  /**
   * Whether the learner has TOUCHED this node — any progress record against an eligible
   * unit, including `in_progress`, which markUnitOpened writes the moment a unit is opened.
   *
   * `percentage > 0` is a DIFFERENT question and cannot stand in for this one: the rollup
   * counts only `completed` units, so a learner who has opened five units and finished none
   * still reads 0%. Deciding "Start" vs "Continue" on the percentage would tell that learner
   * to start a course they are halfway through.
   */
  started: boolean;
}

/**
 * The rollup plus `started`, in ONE walk of the tree.
 *
 * Separate from getNodeProgress so no existing caller's shape changes. The two counts run
 * sequentially, not via Promise.all: `db` may be a transaction-scoped client, and a single
 * pg connection cannot serve concurrent queries.
 */
export async function getNodeProgressState(
  userId: string,
  nodeId: string,
  db: Queryable = { query },
): Promise<NodeProgressState> {
  const unitIds = await eligibleUnitIdsForRollup(nodeId, db);
  const completed = await countCompleted(userId, unitIds, db);
  const touched = await countTouched(userId, unitIds, db);
  return { ...computeSummary(unitIds.length, completed), started: touched > 0 };
}

/** Alias for readability at call sites. */
export const getCredentialProgressState = getNodeProgressState;

/** Programme rollup: eligible units across its linked eligible credentials (deduped). */
export async function getProgrammeProgress(
  userId: string,
  programmeId: string,
  db: Queryable = { query },
): Promise<ProgressSummary> {
  const credentialIds = await getEligibleProgrammeCredentialIds(programmeId, db);
  const unitSet = new Set<string>();
  for (const credentialId of credentialIds) {
    // Each linked credential's denominator is exact-path filtered (D7-RR3-002), so a malformed
    // active unit in one credential cannot distort the programme rollup either.
    for (const unitId of await eligibleUnitIdsForRollup(credentialId, db)) {
      unitSet.add(unitId);
    }
  }
  const unitIds = [...unitSet];
  const completed = await countCompleted(userId, unitIds, db);
  return computeSummary(unitIds.length, completed);
}
