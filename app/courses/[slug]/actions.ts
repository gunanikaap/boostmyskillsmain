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
  performProgrammeWithdrawal,
  performCredentialWithdrawal,
  defaultCredentialDeps,
  defaultProgrammeDeps,
  defaultProgrammeWithdrawDeps,
  defaultCredentialWithdrawDeps,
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

/**
 * Leave a micro-programme. Guarded like every other learner mutation: a form rendered
 * before maintenance was switched on must not still be able to write.
 *
 * This withdraws the PROGRAMME only. The micro-credentials it includes are independent and
 * are deliberately left alone — see lib/enrollments/withdraw.ts.
 */
export async function unenrolFromProgrammeAction(formData: FormData): Promise<void> {
  if (await shouldBlockMutation()) redirect(MAINTENANCE_PATH);

  const { redirectTo } = await performProgrammeWithdrawal(formData, {
    ...defaultProgrammeWithdrawDeps,
    revalidate: revalidatePath,
  });
  redirect(redirectTo);
}

/** Leave a micro-credential. */
export async function unenrolFromCredentialAction(formData: FormData): Promise<void> {
  if (await shouldBlockMutation()) redirect(MAINTENANCE_PATH);

  const { redirectTo } = await performCredentialWithdrawal(formData, {
    ...defaultCredentialWithdrawDeps,
    revalidate: revalidatePath,
  });
  redirect(redirectTo);
}
