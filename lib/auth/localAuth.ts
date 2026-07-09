// Local-auth fallback driver — DEV ONLY.
//
// Lets a demo switch between anonymous / learner / admin without Clerk. The
// selected user is stored as an EMAIL selector in a cookie; the role is NOT in
// the cookie — it is always loaded from the database. This driver FAILS CLOSED
// in production: under NODE_ENV=production it authenticates nobody, regardless
// of the cookie, so `AUTH_PROVIDER=local` can never be a production backdoor.

import { cookies } from "next/headers";
import { findActiveUserByEmail } from "./adminAccess";
import type { CurrentUser } from "./types";

export const LOCAL_USER_COOKIE = "bms_local_user";

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export async function getLocalUser(): Promise<CurrentUser | null> {
  if (isProduction()) {
    console.error(
      "[auth] AUTH_PROVIDER=local is disabled in production — denying access (fail closed).",
    );
    return null;
  }

  const store = await cookies();
  const email = store.get(LOCAL_USER_COOKIE)?.value;
  if (!email) return null; // anonymous visitor

  const record = await findActiveUserByEmail(email);
  if (!record || record.isActive !== true) return null;

  return {
    id: record.id,
    email: record.email,
    displayName: record.displayName,
    role: record.role === "admin" ? "admin" : "learner",
    isActive: record.isActive,
    provider: "local",
  };
}
