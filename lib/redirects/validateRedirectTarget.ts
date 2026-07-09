// Redirect validation + pure resolution logic — NO value imports (only erasable
// type imports), so the node test runner can import this real code directly.
//
// SECURITY: this is the open-redirect guard. For Day 2 only INTERNAL absolute
// paths are permitted. External URLs (http/https or any scheme), protocol-
// relative URLs (//host), backslash tricks, control chars and whitespace are
// all rejected. A future allowlist could relax this deliberately; until then we
// fail closed.

export interface RedirectValidation {
  ok: boolean;
  reason?: string;
  normalized?: string;
}

/** Raw row shape from the `redirects` table (Day 1 schema). */
export interface RedirectRow {
  old_path: string;
  new_path: string;
  redirect_type: number;
  is_active: boolean;
}

export interface ResolvedRedirect {
  source: string;
  target: string;
  status: 301 | 302;
}

// Day 2 honors only permanent/temporary redirects. The table CHECK also allows
// 307/308, but those are intentionally NOT served yet.
const ALLOWED_STATUS: number[] = [301, 302];

/** Normalize an incoming request path for a stable table lookup. */
export function normalizeSourcePath(input: string): string {
  let p = (input ?? "").trim();
  if (p === "") return "/";
  if (!p.startsWith("/")) p = "/" + p;
  // Drop trailing slash(es) except for the root.
  if (p.length > 1) p = p.replace(/\/+$/g, "");
  return p === "" ? "/" : p;
}

/**
 * Validate a redirect *target*. Returns { ok:true, normalized } for a safe
 * internal path, or { ok:false, reason } otherwise.
 */
export function validateRedirectTarget(target: unknown): RedirectValidation {
  if (typeof target !== "string") return { ok: false, reason: "not-a-string" };
  const t = target.trim();
  if (t === "") return { ok: false, reason: "empty" };
  // //evil.example — protocol-relative, resolves off-site.
  if (t.startsWith("//")) return { ok: false, reason: "protocol-relative" };
  // http:, https:, javascript:, data:, mailto: ... any URI scheme.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(t)) return { ok: false, reason: "external-scheme" };
  // Backslashes: some browsers treat \ as / and can escape the origin.
  if (t.includes("\\")) return { ok: false, reason: "backslash" };
  // Control characters (incl. NUL) — never valid in a path we emit.
  if (/[\x00-\x1f\x7f]/.test(t)) return { ok: false, reason: "control-char" };
  // Any remaining whitespace is suspicious for a path.
  if (/\s/.test(t)) return { ok: false, reason: "whitespace" };
  // Must be an internal absolute path.
  if (!t.startsWith("/")) return { ok: false, reason: "not-internal-path" };
  return { ok: true, normalized: t };
}

/**
 * Turn a raw redirects row into a safe ResolvedRedirect, or null if the row is
 * inactive, not a 301/302, or points at an unsafe target. This is the pure core
 * of resolveRedirect() and is fully covered by the redirect tests.
 */
export function toResolvedRedirect(
  row: RedirectRow | null | undefined,
  sourcePath: string,
): ResolvedRedirect | null {
  if (!row) return null;
  if (row.is_active === false) return null;
  if (!ALLOWED_STATUS.includes(row.redirect_type)) return null;
  const check = validateRedirectTarget(row.new_path);
  if (!check.ok || !check.normalized) return null;
  return {
    source: normalizeSourcePath(sourcePath),
    target: check.normalized,
    status: row.redirect_type as 301 | 302,
  };
}
