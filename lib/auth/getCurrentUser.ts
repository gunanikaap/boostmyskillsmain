// Current-user resolution — dispatches to the configured auth driver.
//
// AUTH_PROVIDER:
//   'local' -> local fallback driver (dev only; fails closed in production)
//   'clerk' -> Clerk driver (stub on Day 2; returns null until connected)
// Default: 'local' in development, 'clerk' in production (so an unconfigured
// production never silently uses the local fallback).

import type { AuthProvider, CurrentUser } from "./types";
import { getLocalUser, isProduction } from "./localAuth";
import { getClerkUser } from "./clerkAuth";

export function resolveAuthProvider(): AuthProvider {
  const raw = (process.env.AUTH_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "local" || raw === "clerk") return raw;
  return isProduction() ? "clerk" : "local";
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const provider = resolveAuthProvider();
  if (provider === "local") return getLocalUser();
  return getClerkUser();
}
