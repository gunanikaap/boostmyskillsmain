// Day 9 — legacy /logout.
//
// Legacy behaviour (audit): "You have signed out." then a redirect to /.
//
// This route ONLY preserves the legacy URL's destination — it deliberately does NOT sign
// anyone out. Clearing a session from a plain GET would be a CSRF-able side effect on a
// URL any third party can link to. Sign-out remains the auth adapter's job (Day 2), and
// becomes Clerk's when Clerk is connected (blocker B2).

import { handleLegacyRedirect } from "@/lib/redirects/legacyRedirectHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleLegacyRedirect(request);
}
