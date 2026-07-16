// Day 9 — legacy programme dashboard URLs.
//
// Live pattern (13 URLs, ALL login-protected per the 2026-06-30 audit):
//   /dashboard/programs/<uuid>
//
// The brief assumed a public `/programs/<uuid>` route; the audit found no such route —
// the real legacy shape is /dashboard/programs/<uuid>, which 302'd anonymous visitors to
// apps.boostmyskills.eu/authn/login. Redirecting it to this platform's PUBLIC
// /programs/<slug> catalogue page exposes nothing private: the target is the same page
// /programs already links to.
//
// `/dashboard` itself was also login-protected on the legacy site and has no equivalent
// here; with no redirect row it simply 404s.

import { handleLegacyRedirect } from "@/lib/redirects/legacyRedirectHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleLegacyRedirect(request);
}
