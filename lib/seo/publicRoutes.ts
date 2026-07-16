// Day 9 — the single declaration of what is PUBLIC and what is PRIVATE. PURE.
//
// Both sitemap.ts and robots.ts read from here, so the two documents cannot disagree —
// a page listed in the sitemap but disallowed in robots (or vice versa) is a classic and
// embarrassing SEO bug.
//
// The sitemap's CONTENT pages are not listed here: they come from the database through
// listPublishedCredentials()/listPublishedProgrammes(), which already apply the shared
// ancestor-visibility rule. Hard-coding content here would be a second visibility
// authority that could drift from /courses.

/** Static public pages this application actually serves. Verified against `app/` 2026-07-16. */
export const PUBLIC_STATIC_ROUTES: readonly string[] = [
  "/",
  "/courses",
  "/programs",
  "/tos",
] as const;

/**
 * Path prefixes that must never be indexed.
 *
 * `/certificates` is DELIBERATELY private-by-omission here. Its individual verification
 * pages are public by design (a real issued certificate stays viewable after logout — that
 * is the whole point of verification), but they must NOT be crawled or indexed: a
 * certificate names a real learner, and an indexed certificate would make a person's
 * credential discoverable by searching their name. The URL keeps working for anyone who
 * holds the link; it simply does not get advertised. The Day 9 brief's "unless explicitly
 * approved for indexing" is therefore resolved as: NOT approved.
 */
export const DISALLOWED_PREFIXES: readonly string[] = [
  "/admin", // admin console (server-guarded; also must not be advertised)
  "/account", // learner's own pages
  "/learn", // enrolled course player
  "/api", // any route handler surface
  "/local-storage", // private object streaming route
  "/certificates", // public-by-link, but never indexed — see above
  "/local-auth", // dev-only sign-in switcher
  "/forbidden",
  "/maintenance",
  // Day 9 legacy-redirect entry points: they are redirects, not content. Advertising them
  // would invite crawlers to index a 302 hop rather than the destination.
  "/login",
  "/register",
  "/logout",
  "/dashboard",
] as const;

/** True when `path` is under a disallowed prefix. */
export function isDisallowedPath(path: string): boolean {
  const p = path.startsWith("/") ? path : `/${path}`;
  return DISALLOWED_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}
