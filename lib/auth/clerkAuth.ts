// Clerk driver — STUB for Day 2.
//
// @clerk/nextjs is NOT installed and no Clerk keys are configured yet, so this
// file must never statically import @clerk/nextjs (a hard import would break the
// build while the package is absent). When Clerk is connected on a later day,
// `getClerkUser()` will map the Clerk session to a CurrentUser and — critically —
// the admin role will still be re-checked against users.role server-side
// (via requireAdmin -> adminAccess), exactly like the local driver.
//
// Until then this returns null, so under AUTH_PROVIDER=clerk the app fails closed.

import type { CurrentUser } from "./types";

/** True only when both Clerk keys are present. Day 2 ships without them. */
export function isClerkConfigured(): boolean {
  return Boolean(
    process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  );
}

export async function getClerkUser(): Promise<CurrentUser | null> {
  // Intentionally not implemented on Day 2 (Clerk pending). Fail closed.
  return null;
}
