"use server";

// Thin Next server-action wrappers. The real, testable logic lives in
// lib/enrollments/enrolActions.ts (which imports no next/* API). Here we only
// bind Next's revalidatePath + redirect. The acting user is derived server-side
// inside the logic; the form carries only a public slug, never a user id.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  performCredentialEnrolment,
  performProgrammeEnrolment,
  defaultCredentialDeps,
  defaultProgrammeDeps,
} from "@/lib/enrollments/enrolActions";
import { MAINTENANCE_PATH, shouldBlockMutation } from "@/lib/settings/maintenanceGuard";

export async function enrolInCredentialAction(formData: FormData): Promise<void> {
  // Day 7: a form rendered before maintenance was switched on could still post, so the
  // write is refused at the action boundary as well as by the page gate. Admins bypass.
  if (await shouldBlockMutation()) redirect(MAINTENANCE_PATH);

  const { redirectTo } = await performCredentialEnrolment(formData, {
    ...defaultCredentialDeps,
    revalidate: revalidatePath,
  });
  redirect(redirectTo);
}

export async function enrolInProgrammeAction(formData: FormData): Promise<void> {
  if (await shouldBlockMutation()) redirect(MAINTENANCE_PATH);

  const { redirectTo } = await performProgrammeEnrolment(formData, {
    ...defaultProgrammeDeps,
    revalidate: revalidatePath,
  });
  redirect(redirectTo);
}
