// Day 9 — /terms-and-conditions legal alias.
//
// NOTE this URL is **404 on the legacy site** — it is a NEW convenience alias, not a
// preserved legacy URL. It is included because the Codex audit names it explicitly
// ("confirm whether to redirect to /tos") and Scope section 9 authorises legal aliases.
// It is flagged as blocker B8 pending employer confirmation. The target /tos is a real
// public page, so the alias cannot expose hidden content.
//
// Day 2's /terms route (app/terms/route.ts) is left exactly as it was.

import { handleLegacyRedirect } from "@/lib/redirects/legacyRedirectHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleLegacyRedirect(request);
}
