// Day 9 — legacy Open edX course-about URLs.
//
// Live pattern (80 URLs, all public per the 2026-06-30 audit):
//   /courses/course-v1:<ORG>+<CODE>+<RUN>/about
//
// `/courses/<slug>` (one segment) is untouched — it is still served by the Day 1 page.
// This handler only sees DEEPER paths under /courses, which the catalogue page never
// matched, so it cannot shadow the learner catalogue.
//
// A path with no redirect row 404s. Today every one of the 80 course URLs is unresolved
// (the legacy-course -> Micro-Credential mapping decision does not exist yet, blocker B4),
// so this route is the mechanism, ready for the mapping when it is decided.

import { handleLegacyRedirect } from "@/lib/redirects/legacyRedirectHandler";

// `pg` is Node-only, and the resolver must see live rows.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleLegacyRedirect(request);
}
