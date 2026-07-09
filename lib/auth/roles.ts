// Pure authorization predicates — NO value imports (only erasable type imports),
// so this module can be imported directly by the node-based test runner AND by
// the Next app. Keep it dependency-free.
//
// SECURITY: `authorizeAdmin` must only ever be given a record whose `role` came
// from the database. The whole point of the server-side guard is that a role
// claimed by a client cookie/header/token is irrelevant — only users.role counts.

import type { Role } from "./types";

export interface AuthUserRecord {
  id: string;
  email: string;
  displayName: string | null;
  role: Role | string;
  isActive: boolean;
}

export function isAdminRole(role: Role | string | null | undefined): boolean {
  return role === "admin";
}

/**
 * Authoritative admin decision. Returns true only for an active user whose
 * database role is exactly 'admin'. Anonymous (null), inactive, or learner
 * users all return false.
 */
export function authorizeAdmin(user: AuthUserRecord | null | undefined): boolean {
  if (!user) return false;
  if (user.isActive !== true) return false;
  return isAdminRole(user.role);
}
