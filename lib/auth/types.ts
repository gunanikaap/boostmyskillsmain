// Auth adapter — shared types.
//
// Day 2 ships a LOCAL fallback driver (dev only) and a Clerk STUB. The real
// Clerk driver arrives on a later day. `role` is always sourced from the
// database (`users.role`); it is never taken from a client cookie/header/token.

export type Role = "admin" | "learner";

export type AuthProvider = "local" | "clerk";

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string | null;
  role: Role;
  isActive: boolean;
  /** Which driver produced this user (useful for debugging/audit). */
  provider: AuthProvider;
}
