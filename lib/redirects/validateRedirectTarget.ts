// Redirect validation + pure resolution logic — NO value imports (only erasable
// type imports), so the node test runner can import this real code directly.
//
// SECURITY: this is the open-redirect / header-injection guard. For Day 2 only
// INTERNAL absolute paths are permitted. External URLs (http/https or any
// scheme), protocol-relative URLs (//host), backslash tricks, control chars,
// whitespace, and CRLF are all rejected — in BOTH the raw string AND every
// percent-decoded form (bounded passes), so encoded and double-encoded attacks
// such as /%2F%2Fevil, /%5C%5Cevil, /%0d%0a... and /%252F%252Fevil are caught.
// A future allowlist could relax this deliberately; until then we fail closed.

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

// How many percent-decode passes to apply before giving up. Catches single-,
// double-, and triple-encoded payloads; anything deeper is rejected as hostile.
const MAX_DECODE_PASSES = 3;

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
 * Structural safety check for a SINGLE form of a target (raw or a decoded form).
 * Returns a rejection reason, or null if this form is a safe internal path.
 */
function unsafeReason(t: string): string | null {
  if (t === "") return "empty";
  // Any whitespace (leading/trailing/internal, incl. tabs) is invalid in a path.
  if (/\s/.test(t)) return "whitespace";
  // Control characters, incl. CR (\x0d) and LF (\x0a) — blocks header injection.
  if (/[\x00-\x1f\x7f]/.test(t)) return "control-char";
  // Backslashes: some browsers treat \ as / and can escape the origin.
  if (t.includes("\\")) return "backslash";
  // //evil.example (and ///evil.example) — protocol-relative, resolves off-site.
  if (t.startsWith("//")) return "protocol-relative";
  // http:, https:, javascript:, data:, mailto:, ftp: ... any URI scheme.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(t)) return "external-scheme";
  // Must be an internal absolute path (exactly one leading slash).
  if (!t.startsWith("/")) return "not-internal-path";
  return null;
}

/**
 * Validate a redirect *target*. Returns { ok:true, normalized } for a safe
 * internal path, or { ok:false, reason } otherwise. Validates the raw string
 * and each percent-decoded form up to MAX_DECODE_PASSES times.
 */
export function validateRedirectTarget(target: unknown): RedirectValidation {
  if (typeof target !== "string") return { ok: false, reason: "not-a-string" };

  let current = target;
  for (let pass = 0; pass <= MAX_DECODE_PASSES; pass++) {
    const reason = unsafeReason(current);
    if (reason) return { ok: false, reason };

    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      // Malformed percent-encoding (e.g. lone % or bad sequence) — reject.
      return { ok: false, reason: "undecodable" };
    }

    if (decoded === current) {
      // Fully decoded and every form so far was safe.
      return { ok: true, normalized: target };
    }
    current = decoded;
  }

  // Still changing after the bounded passes — too many encoding layers.
  return { ok: false, reason: "too-many-encoding-layers" };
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
