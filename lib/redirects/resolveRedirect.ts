// DB-backed redirect resolver skeleton.
//
// getRedirectBySourcePath -> raw active row for an old_path
// resolveRedirect         -> safe, validated ResolvedRedirect (or null)
//
// All safety (internal-only target, 301/302 only, normalization) lives in the
// pure helpers in ./validateRedirectTarget, which the tests exercise as real
// code. This file is only the thin database layer.

import { query } from "../db/pool";
import {
  normalizeSourcePath,
  toResolvedRedirect,
  type RedirectRow,
  type ResolvedRedirect,
} from "./validateRedirectTarget";

export async function getRedirectBySourcePath(
  sourcePath: string,
): Promise<RedirectRow | null> {
  const src = normalizeSourcePath(sourcePath);
  const rows = await query<RedirectRow>(
    `SELECT old_path, new_path, redirect_type, is_active
       FROM redirects
      WHERE old_path = $1 AND is_active = true
      LIMIT 1`,
    [src],
  );
  return rows[0] ?? null;
}

export async function resolveRedirect(
  sourcePath: string,
): Promise<ResolvedRedirect | null> {
  const row = await getRedirectBySourcePath(sourcePath);
  return toResolvedRedirect(row, sourcePath);
}
