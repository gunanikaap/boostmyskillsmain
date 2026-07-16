// Day 9 — legacy /register ("Register for free" on the live site).
//
// Legacy behaviour (audit): /register 302 -> https://apps.boostmyskills.eu/authn/register,
// preserving ?next=. Mapped to this application's internal auth entry point; a safe
// `next` is re-attached by the shared handler. PROVISIONAL until Clerk is connected
// (blocker B2).

import { handleLegacyRedirect } from "@/lib/redirects/legacyRedirectHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleLegacyRedirect(request);
}
