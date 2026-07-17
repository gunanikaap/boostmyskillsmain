"use server";

// Sign-out server action, shared by the site header.
//
// WHY A FORM ACTION AND NOT A LINK: signing out mutates session state, so it must
// not be reachable by a GET that any third party could trigger (an <img src> or a
// prefetch would sign the user out). A server action posts and is CSRF-protected
// by Next. This is the same reasoning behind the Day 9 /logout route, which only
// preserves the legacy URL's destination and deliberately does NOT clear a session.
//
// SCOPE: today this clears the LOCAL fallback session (the Day 2 dev cookie), which
// is the only session this application actually issues — the Clerk driver is still a
// stub that returns null, so a Clerk-authenticated user cannot exist yet. When Clerk
// is connected this must dispatch to Clerk's own sign-out instead of (or as well as)
// clearing the cookie; deleting the cookie alone would leave a Clerk session intact.
//
// Deleting the cookie is safe under any provider: for a non-local provider it is
// simply a no-op.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LOCAL_USER_COOKIE } from "@/lib/auth/localAuth";

export async function signOutAction(): Promise<void> {
  (await cookies()).delete(LOCAL_USER_COOKIE);
  // Home, not /local-auth: the header is site-wide, and a signed-out visitor
  // belongs on the public catalogue rather than the dev switcher.
  redirect("/");
}
