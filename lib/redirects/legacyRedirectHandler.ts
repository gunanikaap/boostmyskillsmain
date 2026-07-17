// Day 9 — the shared legacy-redirect route handler.
//
// WHY A ROUTE HANDLER, AND WHY NOT A GLOBAL CATCH-ALL
//
// * Route handler, not a page: a Server Component page can only `redirect()` with 307/308.
//   The `redirects` table stores an exact 301/302 and the Day 2 resolver serves only those,
//   so honouring the stored status requires a Response we build ourselves. This is exactly
//   what Day 2's app/terms/route.ts already does; Day 9 generalises that one demo point.
//
// * Node runtime: the resolver queries Postgres and `pg` is Node-only. This is the same
//   reason Day 7 gated maintenance mode in layouts instead of middleware.
//
// * NARROW prefixes, not a root catch-all: a root `app/[...path]` catch-all would take over
//   EVERY unmatched URL, replacing Next's styled 404 with a bare Response for the whole
//   site and running a database query on every 404. Mounting only on the legacy prefixes
//   that the audit actually found keeps unknown paths behaving exactly as they do today —
//   which is also the brief's rule that "unknown paths must not redirect unexpectedly".
//
// SAFETY: this handler never builds a target itself. It asks the Day 2 resolver, which
// re-validates the stored target through the open-redirect guard and refuses any status
// other than 301/302. A miss is a plain 404 — never a guess.

import { NextResponse } from "next/server";
import { resolveRedirect } from "./resolveRedirect";
import { normalizeSourcePath } from "./validateRedirectTarget";
import { safeReturnPathFromParams, withReturnPath } from "./authReturnPath";

/** Legacy sources that carried a `next=`/`return=` value that must survive the redirect. */
const RETURN_AWARE_SOURCES = new Set(["/login", "/register"]);

/**
 * Resolve `request`'s own pathname through the redirects table and answer with the exact
 * stored status, or 404.
 *
 * Lookup uses the raw pathname first and then a `decodeURI` variant, so a URL-escaped but
 * otherwise identical legacy link still matches. `decodeURI` (not decodeURIComponent) is
 * deliberate: it leaves reserved characters such as %2F encoded, so a decoded form can
 * never grow an extra path segment. Both candidates go through the same validated
 * resolver, so neither can produce an unsafe target.
 */
export async function handleLegacyRedirect(request: Request): Promise<Response> {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    // No parseable URL means no origin to ask for the 404 markup either.
    return new NextResponse("Not Found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const candidates = pathCandidates(url.pathname);

  let resolved: Awaited<ReturnType<typeof resolveRedirect>> = null;
  let matchedSource: string | null = null;
  for (const candidate of candidates) {
    try {
      resolved = await resolveRedirect(candidate);
    } catch {
      // A database failure must not leak an error page for what is, to the visitor, just
      // an unknown URL. Fail closed to 404 — never to an unvalidated redirect.
      return notFound(url.origin);
    }
    if (resolved) {
      matchedSource = candidate;
      break;
    }
  }

  if (!resolved || !matchedSource) return notFound(url.origin);

  // Preserve a safe return path for the auth entry points only. `safeReturnPathFromParams`
  // fails closed: a present-but-unsafe `next` yields null, so an open-redirect payload is
  // dropped and the user still lands on the internal auth page.
  let target = resolved.target;
  if (RETURN_AWARE_SOURCES.has(matchedSource)) {
    target = withReturnPath(resolved.target, safeReturnPathFromParams(url.searchParams));
  }

  // Resolve against the request origin. `target` is already guaranteed to be an internal
  // absolute path by the Day 2 guard, so this cannot leave the origin.
  return NextResponse.redirect(new URL(target, url.origin), resolved.status);
}

function pathCandidates(rawPathname: string): string[] {
  const out: string[] = [normalizeSourcePath(rawPathname)];
  try {
    const decoded = normalizeSourcePath(decodeURI(rawPathname));
    if (decoded !== out[0]) out.push(decoded);
  } catch {
    // Malformed percent-encoding — the raw candidate is the only one worth trying.
  }
  return out;
}

/**
 * A miss on a legacy prefix must land on the SAME styled 404 the rest of the site
 * serves (app/not-found.tsx), not a bare text response — the most likely visitor here
 * is someone following an old course-about link from a search result, and all 80 of
 * those are deliberately unmapped (blocker B4), so this is a real landing page, not a
 * corner case.
 *
 * `notFound()` throws, so this never returns; the `never` return type keeps the call
 * sites honest. It is only ever called OUTSIDE a broad try/catch in this module, so it
 * cannot be swallowed.
 */
/**
 * Serve the SAME styled 404 the rest of the site serves (app/not-found.tsx).
 *
 * WHY THIS IS FETCHED RATHER THAN RENDERED: a Route Handler is not part of the React
 * tree, so it cannot render not-found.tsx. Both framework escape hatches were tried and
 * measured: `notFound()` from next/navigation yields a 404 with an EMPTY body, and
 * `NextResponse.rewrite()` is unsupported here and 500s. So the handler asks the app
 * itself for its 404 markup and returns that under the original URL.
 *
 * WHY NOT MAKE THESE PAGES INSTEAD: a Server Component page can only redirect with
 * 307/308, but the `redirects` table stores an exact 301/302 and the Day 2 resolver
 * serves only those. Route handlers exist precisely to honour the stored status.
 *
 * The cost is one internal request, and ONLY on a miss — never on a redirect. If it
 * fails for any reason we still answer 404, just without the markup.
 */
async function notFound(origin: string): Promise<Response> {
  const plain = () =>
    new NextResponse("Not Found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });

  try {
    // Any unrouted path renders the site's 404. This path is root-level, so it can never
    // re-enter one of the legacy prefixes and loop back into this handler.
    const res = await fetch(new URL("/__legacy-not-found", origin), {
      headers: { accept: "text/html" },
    });
    const html = await res.text();
    if (!html) return plain();
    return new NextResponse(html, {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  } catch {
    return plain();
  }
}
