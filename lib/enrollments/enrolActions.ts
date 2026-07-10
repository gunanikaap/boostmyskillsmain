// Production server-action LOGIC for learner enrolment / programme registration.
//
// This module holds the real action logic separately from the thin Next
// `"use server"` wrappers in app/courses/[slug]/actions.ts, so the boundary is
// directly testable. It imports NO `next/*` API (redirect/revalidate are passed
// in), which keeps it runnable under the tsx integration harness.
//
// SECURITY: the acting user is derived server-side via the injected `getUser`
// (the Day 2 auth adapter). A `userId` in FormData is NEVER read — identity comes
// only from `getUser()`. Targets are re-resolved through the visibility-enforcing
// catalogue queries; the enrolment services re-validate again. Domain/DB errors
// map to safe `?enrol=error` feedback (no internal details surfaced).

import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import {
  getPublishedCredentialBySlug,
  getPublishedProgrammeBySlug,
} from "@/lib/db/content";
import { enrollUserInCredential } from "./enrollInCredential";
import { enrollUserInProgramme } from "./enrollInProgramme";
import { syncAuthenticatedUserProfile } from "@/lib/users/profile";
import type { CurrentUser } from "@/lib/auth/types";

export interface EnrolActionResult {
  redirectTo: string;
}

export interface EnrolActionDeps {
  getUser: () => Promise<CurrentUser | null>;
  resolveTarget: (slug: string) => Promise<{ id: string } | null>;
  enrol: (userId: string, targetId: string) => Promise<{ ok: boolean }>;
  syncProfile: (user: CurrentUser) => Promise<unknown>;
  /** Path(s) to revalidate after a successful write (Next `revalidatePath`, or a no-op/spy). */
  revalidate: (path: string) => void;
}

async function performEnrolment(
  formData: FormData,
  basePath: "courses" | "programs",
  deps: EnrolActionDeps,
): Promise<EnrolActionResult> {
  const slug = String(formData.get("slug") ?? "");

  // Identity is ALWAYS server-derived. Any `userId` in FormData is ignored.
  const user = await deps.getUser();
  if (!user) return { redirectTo: "/local-auth" }; // anonymous denied

  // Best-effort trusted profile persistence at this authenticated boundary.
  await Promise.resolve(deps.syncProfile(user)).catch(() => null);

  const target = await deps.resolveTarget(slug);
  if (!target) return { redirectTo: `/${basePath}/${encodeURIComponent(slug)}?enrol=error` };

  let ok = false;
  try {
    const result = await deps.enrol(user.id, target.id);
    ok = result.ok === true;
  } catch {
    ok = false; // map any domain/DB error to safe feedback
  }

  if (ok) {
    deps.revalidate(`/${basePath}/${slug}`);
    deps.revalidate("/account/learning");
  }
  return { redirectTo: `/${basePath}/${encodeURIComponent(slug)}?enrol=${ok ? "success" : "error"}` };
}

export const defaultCredentialDeps: EnrolActionDeps = {
  getUser: getCurrentUser,
  resolveTarget: (slug) => getPublishedCredentialBySlug(slug),
  enrol: (userId, targetId) => enrollUserInCredential(userId, targetId),
  syncProfile: (user) => syncAuthenticatedUserProfile(user),
  revalidate: () => {},
};

export const defaultProgrammeDeps: EnrolActionDeps = {
  getUser: getCurrentUser,
  resolveTarget: (slug) => getPublishedProgrammeBySlug(slug),
  enrol: (userId, targetId) => enrollUserInProgramme(userId, targetId),
  syncProfile: (user) => syncAuthenticatedUserProfile(user),
  revalidate: () => {},
};

export function performCredentialEnrolment(
  formData: FormData,
  deps: EnrolActionDeps = defaultCredentialDeps,
): Promise<EnrolActionResult> {
  return performEnrolment(formData, "courses", deps);
}

export function performProgrammeEnrolment(
  formData: FormData,
  deps: EnrolActionDeps = defaultProgrammeDeps,
): Promise<EnrolActionResult> {
  return performEnrolment(formData, "programs", deps);
}
