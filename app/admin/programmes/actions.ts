"use server";

// Thin Next wrappers for the Micro Programme admin mutations. All logic
// (requireAdmin gate, validation, link type-check/dedup/order, draft default)
// lives in lib/admin/content/adminActions.ts.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  defaultAdminActionDeps,
  performBannerUpload,
  performCreateProgramme,
  performPublishState,
  performSetProgrammeCredentials,
  performUpdateProgramme,
} from "@/lib/admin/content/adminActions";

const deps = { ...defaultAdminActionDeps, revalidate: revalidatePath };

export async function createProgrammeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performCreateProgramme(formData, deps);
  redirect(redirectTo);
}

export async function updateProgrammeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performUpdateProgramme(formData, deps);
  redirect(redirectTo);
}

export async function setProgrammeCredentialsAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performSetProgrammeCredentials(formData, deps);
  redirect(redirectTo);
}

export async function publishProgrammeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "publish", deps);
  redirect(redirectTo);
}

export async function hideProgrammeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "hide", deps);
  redirect(redirectTo);
}

export async function unhideProgrammeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "unhide", deps);
  redirect(redirectTo);
}

export async function uploadProgrammeBannerAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performBannerUpload(formData, deps);
  redirect(redirectTo);
}
