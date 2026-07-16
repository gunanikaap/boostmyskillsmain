// Day 9 — legacy /login.
//
// Legacy behaviour (audit): /login 302 -> https://apps.boostmyskills.eu/authn/login,
// preserving ?next=. The external target is NEVER written to the redirects table (the
// Day 2 guard rejects external targets); the row maps /login to this application's own
// internal auth entry point, and a safe `next` is re-attached here.
//
// PROVISIONAL until Clerk is connected (blocker B2) — hence the row is a 302, not a 301,
// so no browser caches this mapping permanently.

import { handleLegacyRedirect } from "@/lib/redirects/legacyRedirectHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleLegacyRedirect(request);
}
