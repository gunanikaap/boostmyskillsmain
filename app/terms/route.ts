import { NextResponse } from "next/server";
import { resolveRedirect } from "@/lib/redirects/resolveRedirect";

// Route handlers run on the Node runtime, so the resolver can query Postgres.
export const dynamic = "force-dynamic";

// Demo integration point: /terms is routed through the DB redirect resolver.
// The exact 301/302 from the `redirects` row is honored. A broader catch-all
// for ALL legacy paths is intentionally deferred to Day 9 (see completion note).
export async function GET(request: Request) {
  const resolved = await resolveRedirect("/terms");
  if (!resolved) {
    // No active redirect row (run `npm run seed:redirects`).
    return new NextResponse("Not Found", { status: 404 });
  }
  const target = new URL(resolved.target, request.url);
  return NextResponse.redirect(target, resolved.status);
}
