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

/** "Mark complete" for a reading/video unit, then return to the same unit. */
export async function markCompleteAction(formData: FormData): Promise<void> {
  const credentialSlug = String(formData.get("credentialSlug") ?? "");
  const unitId = String(formData.get("unitId") ?? "");

  const user = await getCurrentUser();
  if (!user) redirect("/local-auth");

  await markReadingOrVideoComplete(user.id, unitId);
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

  const answers: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("answer:") && typeof value === "string") {
      answers[key.slice("answer:".length)] = value;
    }
  }

  const res = await submitMcqAttempt(user.id, unitId, answers);
  revalidatePath(`/learn/${credentialSlug}`);
  revalidatePath(`/learn/${credentialSlug}/${unitId}`);
  revalidatePath("/account/learning");

  const flag = res.ok ? "graded" : `error-${res.code}`;
  redirect(
    `/learn/${encodeURIComponent(credentialSlug)}/${encodeURIComponent(unitId)}?mcq=${flag}`,
  );
}
