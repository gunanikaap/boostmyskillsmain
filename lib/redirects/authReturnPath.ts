// Day 9 — safe `next` / `return` preservation for auth redirects.
//
// The legacy site forwarded /login?next=%2Fdashboard to
// apps.boostmyskills.eu/authn/login?next=%2Fdashboard, so the return path must survive
// the redirect. A `next` value is ATTACKER-CONTROLLED (it is just a query parameter on a
// link anyone can send), which makes this the classic open-redirect sink.
//
// The `redirects` table is static (old_path -> new_path) and cannot express a dynamic
// query parameter, so `next` handling lives here and is applied by the catch-all route.
//
// SECURITY: this module adds NO new trust. It delegates every decision to the Day 2
// guard (validateRedirectTarget), which already rejects external schemes,
// protocol-relative //host, backslashes, control chars/CRLF, whitespace and every
// percent-decoded form. This module only adds the extra rules that are specific to a
// return path:
//
//   * it must not itself be an auth route (which would bounce the user in a loop);
//   * a query string / fragment on the return path is dropped (only a path is honoured);
//   * anything rejected yields null -> the caller sends the user to a safe default,
//     never to the attacker's URL.

import { normalizeSourcePath, validateRedirectTarget } from "./validateRedirectTarget";

/** Query parameter names the legacy site used for a return path. */
export const RETURN_PARAM_NAMES = ["next", "return"] as const;

/** Auth entry points — never a valid place to return TO (it would loop). */
const AUTH_PATHS = new Set(["/local-auth", "/login", "/register", "/logout", "/reset"]);

/**
 * Validate an untrusted `next`/`return` value.
 *
 * Returns a safe, normalised INTERNAL path, or null when the value is missing, unsafe,
 * or points back at an auth route. Never throws.
 */
export function safeReturnPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;

  // A return path must be an internal absolute path. Delegate the whole open-redirect
  // decision (incl. every percent-decoded form) to the Day 2 guard.
  const check = validateRedirectTarget(trimmed);
  if (!check.ok || !check.normalized) return null;

  // Honour only the path portion: a query/fragment on the return value is not needed by
  // any current flow and only widens the surface.
  const pathOnly = check.normalized.split(/[?#]/)[0];
  if (pathOnly === "") return null;
  const decodedPath = boundedDecode(pathOnly);
  if (decodedPath === null) return null;
  if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) return null;

  // Re-validate the truncated form — truncation must not be able to create a new shape
  // (e.g. "/\t?x" -> "/") that the guard has not seen.
  const recheck = validateRedirectTarget(decodedPath);
  if (!recheck.ok) return null;

  const normalised = normalizeSourcePath(decodedPath);
  if (AUTH_PATHS.has(normalised)) return null;
  return normalised;
}

function boundedDecode(value: string): string | null {
  let current = value;
  for (let i = 0; i < 3; i++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return null;
    }
    if (decoded === current) return current;
    current = decoded;
  }
  return current;
}

/**
 * Read the first present return parameter from a URL's query string and return a safe
 * internal path, or null.
 */
export function safeReturnPathFromParams(params: URLSearchParams): string | null {
  for (const name of RETURN_PARAM_NAMES) {
    if (!params.has(name)) continue;
    const candidate = safeReturnPath(params.get(name));
    if (candidate) return candidate;
    // A PRESENT but UNSAFE value is a rejection, not a reason to try the next name —
    // falling through could let ?next=<evil>&return=/ smuggle the evil one past a
    // future change. Fail closed.
    return null;
  }
  return null;
}

/**
 * Build the final auth target, appending a validated return path when one was supplied.
 * `base` must be an internal path this application serves.
 */
export function withReturnPath(base: string, returnPath: string | null): string {
  if (!returnPath) return base;
  return `${base}?next=${encodeURIComponent(returnPath)}`;
}
