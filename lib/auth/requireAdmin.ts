// Server-side admin guard. Reusable by admin pages, route handlers and (later)
// server actions.
//
// Denies anonymous and learner users by redirecting to /forbidden. The admin
// role is ALWAYS re-verified against users.role in the database via
// findActiveUserById — the session's claimed identity is only used to look up
// the row; authorization comes from the row, never from the client.

import { redirect } from "next/navigation";
import { getCurrentUser } from "./getCurrentUser";
import { findActiveUserById, authorizeAdmin } from "./adminAccess";
import type { CurrentUser } from "./types";

export const FORBIDDEN_PATH = "/forbidden";

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(FORBIDDEN_PATH); // anonymous — denied server-side

  // Re-load from the database and authorize on the stored role.
  const dbUser = await findActiveUserById(user.id);
  if (!authorizeAdmin(dbUser)) redirect(FORBIDDEN_PATH); // learner / inactive / missing

  return user;
}
