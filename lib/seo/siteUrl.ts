// Day 9 — the absolute site base URL for sitemap.xml and robots.txt. PURE.
//
// WHY NEXT_PUBLIC_SITE_URL AND NOT `SITE_URL`: the Day 9 brief suggests `SITE_URL`, but
// this repository ALREADY has `NEXT_PUBLIC_SITE_URL` in .env.example, already documented
// as "a non-secret, optional base (e.g. https://boostmyskills.eu)", and already used by
// lib/certificates/verificationUrl.ts. Introducing a second base-URL variable would create
// two sources of truth that could disagree — the certificate verification URL and the
// sitemap would then advertise different origins for the same site. Repo convention wins.
//
// SAFETY: only an absolute http(s) ORIGIN is accepted. Anything else (a path, a bad scheme,
// junk) falls back to the local default rather than emitting a broken or
// attacker-influenced absolute URL into a public, crawler-facing document.

/** Used when NEXT_PUBLIC_SITE_URL is unset — i.e. local development. */
export const LOCAL_FALLBACK_SITE_URL = "http://localhost:3000";

/**
 * Resolve the absolute site origin, with NO trailing slash.
 *
 * Mirrors the validation in lib/certificates/verificationUrl.ts (http/https only, `origin`
 * only) so the two can never advertise different origins. Where they differ deliberately:
 * a certificate URL degrades to a site-RELATIVE path when unset (still a correct
 * reference), whereas a sitemap MUST contain absolute URLs to be valid, so this falls back
 * to an explicit localhost origin instead of returning "".
 */
export function resolveSiteUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  if (raw === "") return LOCAL_FALLBACK_SITE_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return LOCAL_FALLBACK_SITE_URL;
    if (url.username !== "" || url.password !== "") return LOCAL_FALLBACK_SITE_URL;
    return url.origin;
  } catch {
    return LOCAL_FALLBACK_SITE_URL;
  }
}

/** Join the resolved origin with an internal absolute path. */
export function absoluteUrl(path: string): string {
  const base = resolveSiteUrl();
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${base}${p === "/" ? "" : p}` || base;
}
