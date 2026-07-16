// Day 9 — redirect IMPORTER.
//
// Binds the pure planner (lib/redirects/redirectPlanner.ts) to the database:
//
//   buildRedirectPlan()  — READ-ONLY. Snapshots what is effectively visible, then plans.
//   applyRedirectPlan()  — the ONLY writer. Never called unless a caller opts in.
//
// The CLI (scripts/import-redirects.mts) is DRY-RUN BY DEFAULT: it calls
// buildRedirectPlan() and prints the result; `--apply` is required before
// applyRedirectPlan() runs. So the default path of every Day 9 redirect tool performs no
// mutation at all.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import {
  APP_STATIC_PUBLIC_ROUTES,
  planRedirects,
  type RedirectPlan,
  type VisibleNodeSnapshot,
} from "./redirectPlanner";
import {
  listVisibleCredentials,
  listVisibleProgrammes,
  upsertRedirect,
  type UpsertOutcome,
} from "./redirectRepository";

export { APP_STATIC_PUBLIC_ROUTES } from "./redirectPlanner";

/** READ-ONLY: snapshot the database and produce the plan. Performs no mutation. */
export async function buildRedirectPlan(db: Queryable = { query }): Promise<RedirectPlan> {
  const [credentials, programmes] = await Promise.all([
    listVisibleCredentials(db),
    listVisibleProgrammes(db),
  ]);
  const snapshot: VisibleNodeSnapshot = {
    credentials,
    programmes,
    staticRoutes: APP_STATIC_PUBLIC_ROUTES,
  };
  return planRedirects(snapshot);
}

export interface ApplyResult {
  inserted: number;
  updated: number;
  unchanged: number;
  rejected: Array<{ source: string; reason: string }>;
}

/**
 * Write a plan's `planned` entries to the `redirects` table.
 *
 * Idempotent: re-running with the same plan and the same database yields
 * `inserted: 0, updated: 0` and only `unchanged`, because every write is an upsert keyed
 * on the UNIQUE old_path. `unresolved` entries are NEVER written.
 */
export async function applyRedirectPlan(
  plan: RedirectPlan,
  db: Queryable = { query },
): Promise<ApplyResult> {
  const result: ApplyResult = { inserted: 0, updated: 0, unchanged: 0, rejected: [] };
  for (const entry of plan.planned) {
    const outcome = await upsertRedirect(
      { source: entry.source, target: entry.target, status: entry.status },
      db,
    );
    tally(result, entry.source, outcome);
  }
  return result;
}

function tally(
  result: ApplyResult,
  source: string,
  outcome: { outcome: UpsertOutcome; reason?: string },
): void {
  switch (outcome.outcome) {
    case "inserted":
      result.inserted += 1;
      break;
    case "updated":
      result.updated += 1;
      break;
    case "unchanged":
      result.unchanged += 1;
      break;
    case "rejected":
      result.rejected.push({ source, reason: outcome.reason ?? "unknown" });
      break;
  }
}
