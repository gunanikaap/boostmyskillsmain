// Day 7 — maintenance-mode ENFORCEMENT.
//
// ARCHITECTURE, and why it is not middleware:
//
//   `middleware.ts` does not exist in this app, and lib/db/pool.ts imports `pg`, which
//   needs node:net/node:tls and cannot run on the Edge runtime that Next middleware
//   defaults to. Reading the `settings` table from middleware would therefore require
//   either experimental Node-runtime middleware or an internal fetch hop — both riskier
//   than the alternative, for no benefit.
//
//   So enforcement is a server-side gate called from the LAYOUT of each application
//   segment (/courses, /programs, /learn, /account, /certificates) and from the learner
//   mutating server actions. Those layouts are `force-dynamic`, so the check runs on every
//   request and an admin toggle is visible immediately — no stale caching.
//
// WHAT IS DELIBERATELY NOT GATED (this is what keeps the admin out of a lockout):
//
//   * `/`               — the home page stays viewable, as the brief requires.
//   * static assets     — never in this code path at all. No middleware means /_next/*
//                         and the /local-storage/[...key] handler are untouched, so the
//                         home page's banner images keep loading during maintenance.
//   * `/admin/*`        — admins must be able to get in and turn maintenance OFF.
//   * `/local-auth`     — the emergency local-auth recovery route stays usable.
//   * `/forbidden`, `/maintenance` — or the redirect would loop.
//
// ADMIN BYPASS is authorized the same way every other admin decision is: the role is
// re-read from users.role in the database. A cookie or a claimed role can never grant it.

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { findActiveUserById, authorizeAdmin } from "@/lib/auth/adminAccess";
import { getMaintenanceState, type MaintenanceState } from "./maintenance";

export const MAINTENANCE_PATH = "/maintenance";

/**
 * Is the caller an admin, verified against the database?
 *
 * Mirrors requireAdmin() but RETURNS a boolean instead of redirecting, because the
 * maintenance gate must be able to ask the question without forcing an outcome.
 */
export async function isCurrentUserAdmin(): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user) return false;
  const dbUser = await findActiveUserById(user.id);
  return authorizeAdmin(dbUser);
}

/**
 * The gate. Call from a `force-dynamic` server layout.
 *
 * Anonymous and learner users are redirected to /maintenance while it is enabled; admins
 * pass straight through so they can keep working (and switch it back off).
 */
export async function maintenanceGate(): Promise<void> {
  const state = await getMaintenanceState();
  if (!state.enabled) return;
  if (await isCurrentUserAdmin()) return; // admin bypass
  redirect(MAINTENANCE_PATH);
}

/**
 * The gate for MUTATING server actions (enrol, mark-complete, submit MCQ).
 *
 * A page redirect is not enough on its own: a form already rendered in a learner's browser
 * could still post while maintenance is on. Learner writes are therefore refused at the
 * action boundary too. Returns true when the caller must be blocked.
 */
export async function shouldBlockMutation(): Promise<boolean> {
  const state = await getMaintenanceState();
  if (!state.enabled) return false;
  return !(await isCurrentUserAdmin());
}

/** The state for rendering /maintenance and the admin settings screen. */
export async function readMaintenanceForDisplay(): Promise<MaintenanceState> {
  return getMaintenanceState();
}
