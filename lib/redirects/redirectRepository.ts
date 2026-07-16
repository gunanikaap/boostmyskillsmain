// Day 9 — `redirects` table data access.
//
// NO NEW TABLE and NO NEW COLUMN. The Day 1 `redirects` table already has exactly the
// shape Day 9 needs: old_path (UNIQUE), new_path, redirect_type (CHECK 301/302/307/308),
// is_active, created_at.
//
// All SQL is parameterised; every function takes the optional trailing `db: Queryable`
// so a caller can run it inside a transaction (the house pattern established on Day 3).
//
// This module deliberately contains NO safety policy — writing is gated by the planner
// and by upsertRedirect's re-validation below, and reading is gated by the Day 2
// resolver. It is only the database layer.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { VISIBLE_CTE } from "@/lib/content/visibility";
import type { VisibleNode } from "./redirectPlanner";
import { normalizeSourcePath, validateRedirectTarget, type RedirectRow } from "./validateRedirectTarget";

export interface UpsertRedirectInput {
  source: string;
  target: string;
  status: 301 | 302;
}

export type UpsertOutcome = "inserted" | "updated" | "unchanged" | "rejected";

/**
 * Insert or update one redirect, keyed on the UNIQUE old_path.
 *
 * DEFENCE IN DEPTH: the target is re-validated here even though the planner already did
 * it, so no future caller can write an unsafe row by bypassing the planner. A rejected
 * row is reported, never written.
 */
export async function upsertRedirect(
  input: UpsertRedirectInput,
  db: Queryable = { query },
): Promise<{ outcome: UpsertOutcome; reason?: string }> {
  const source = normalizeSourcePath(input.source);
  const check = validateRedirectTarget(input.target);
  if (!check.ok || !check.normalized) {
    return { outcome: "rejected", reason: check.reason ?? "invalid-target" };
  }
  if (input.status !== 301 && input.status !== 302) {
    return { outcome: "rejected", reason: "status-not-allowed" };
  }
  if (source === normalizeSourcePath(check.normalized)) {
    return { outcome: "rejected", reason: "redirect-loop" };
  }

  const existing = await db.query<RedirectRow>(
    `SELECT old_path, new_path, redirect_type, is_active FROM redirects WHERE old_path = $1 LIMIT 1`,
    [source],
  );
  const before = existing[0];

  await db.query(
    `INSERT INTO redirects (old_path, new_path, redirect_type, is_active)
     VALUES ($1, $2, $3, true)
     ON CONFLICT (old_path) DO UPDATE
       SET new_path      = EXCLUDED.new_path,
           redirect_type = EXCLUDED.redirect_type,
           is_active     = EXCLUDED.is_active`,
    [source, check.normalized, input.status],
  );

  if (!before) return { outcome: "inserted" };
  const unchanged =
    before.new_path === check.normalized &&
    before.redirect_type === input.status &&
    before.is_active === true;
  return { outcome: unchanged ? "unchanged" : "updated" };
}

export async function listRedirects(db: Queryable = { query }): Promise<RedirectRow[]> {
  return db.query<RedirectRow>(
    `SELECT old_path, new_path, redirect_type, is_active FROM redirects ORDER BY old_path`,
  );
}

export async function countRedirects(db: Queryable = { query }): Promise<number> {
  const rows = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM redirects`);
  return Number(rows[0]?.n ?? 0);
}

/**
 * Effectively-visible Micro Credentials — the ONLY credentials a redirect may target.
 *
 * Reuses the shared VISIBLE_CTE, so this can never disagree with /courses about what a
 * learner may see. A draft, hidden, or hidden-ancestor credential is absent from this
 * list and therefore unmappable, which is how "no redirects exposing draft or hidden
 * content" is enforced.
 */
export async function listVisibleCredentials(db: Queryable = { query }): Promise<VisibleNode[]> {
  return db.query<VisibleNode>(
    `${VISIBLE_CTE}
     SELECT cn.title, cn.slug
       FROM content_nodes cn
       JOIN effective_visibility ev ON ev.node_id = cn.id
      WHERE cn.node_type = 'credential' AND cn.deleted_at IS NULL
      ORDER BY cn.slug`,
  );
}

/** Effectively-visible Micro Programmes — the ONLY programmes a redirect may target. */
export async function listVisibleProgrammes(db: Queryable = { query }): Promise<VisibleNode[]> {
  return db.query<VisibleNode>(
    `${VISIBLE_CTE}
     SELECT cn.title, cn.slug
       FROM content_nodes cn
       JOIN effective_visibility ev ON ev.node_id = cn.id
      WHERE cn.node_type = 'programme' AND cn.deleted_at IS NULL
      ORDER BY cn.slug`,
  );
}
