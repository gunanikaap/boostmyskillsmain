"use server";

// Learner course-player server actions. Identity is ALWAYS derived server-side
// via the Day 2 auth adapter — a `userId` is never read from the client. The
// forms carry only a public unitId (and, for MCQ, the selected option ids). All
// authorization, grading and progress writes happen in the player services.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { markReadingOrVideoComplete } from "@/lib/player/markComplete";
import { submitMcqAttempt } from "@/lib/player/mcq";
import { MAINTENANCE_PATH, shouldBlockMutation } from "@/lib/settings/maintenanceGuard";

/** "Mark complete" for a reading/video unit, then return to the same unit. */
export async function markCompleteAction(formData: FormData): Promise<void> {
  const credentialSlug = String(formData.get("credentialSlug") ?? "");
  const unitId = String(formData.get("unitId") ?? "");

  const user = await getCurrentUser();
  if (!user) redirect("/local-auth");

  // Day 7: the page gate is not enough on its own — a form already rendered in a
  // learner's browser could still post after maintenance was switched on. Learner writes
  // are therefore refused at the action boundary too. Admins are not blocked.
  if (await shouldBlockMutation()) redirect(MAINTENANCE_PATH);

  // The service re-validates that unitId belongs to credentialSlug (D4-CODEX-001)
  // and refuses to write on mismatch.
  const res = await markReadingOrVideoComplete(user.id, credentialSlug, unitId);
  if (!res.ok) {
    // Authorization/binding failure: never redirect back to a (possibly spoofed)
    // unit URL or reveal the unit's real credential.
    redirect("/account/learning");
  }
  revalidatePath(`/learn/${credentialSlug}`);
  revalidatePath(`/learn/${credentialSlug}/${unitId}`);
  revalidatePath("/account/learning");
  redirect(`/learn/${encodeURIComponent(credentialSlug)}/${encodeURIComponent(unitId)}?done=1`);
}

/**
 * Submit an MCQ attempt. The answer map is read from FormData as
 * `answer:<questionId>=<optionId>` fields; grading + storage happen entirely on
 * the server. Client-supplied score/passed/answer-key fields are ignored (only
 * `answer:*` keys are read).
 */
export async function submitMcqAction(formData: FormData): Promise<void> {
  const credentialSlug = String(formData.get("credentialSlug") ?? "");
  const unitId = String(formData.get("unitId") ?? "");

  const user = await getCurrentUser();
  if (!user) redirect("/local-auth");

  // Day 7: refuse learner grading writes while maintenance is on (see markCompleteAction).
  if (await shouldBlockMutation()) redirect(MAINTENANCE_PATH);

  const answers: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("answer:") && typeof value === "string") {
      answers[key.slice("answer:".length)] = value;
    }
  }

  // The service re-validates that unitId belongs to credentialSlug (D4-CODEX-001)
  // and refuses to grade/store/write on mismatch.
  const res = await submitMcqAttempt(user.id, credentialSlug, unitId, answers);

  // Authorization/binding failures must not redirect back to a spoofed unit URL
  // or reveal the unit's real credential. Only legitimate same-credential
  // outcomes (graded, attempt limit) are surfaced on the unit page.
  if (!res.ok && res.code !== "attempt_limit_reached") {
    redirect("/account/learning");
  }
  revalidatePath(`/learn/${credentialSlug}`);
  revalidatePath(`/learn/${credentialSlug}/${unitId}`);
  revalidatePath("/account/learning");

  const flag = res.ok ? "graded" : `error-${res.code}`;
  redirect(
    `/learn/${encodeURIComponent(credentialSlug)}/${encodeURIComponent(unitId)}?mcq=${flag}`,
  );
}
