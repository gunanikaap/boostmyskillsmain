"use server";

// Thin Next wrappers for the Micro Credential admin mutations. All logic
// (requireAdmin gate, validation, draft default, banner policy) lives in
// lib/admin/content/adminActions.ts.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  defaultAdminActionDeps,
  performBannerUpload,
  performCreateCredential,
  performPublishState,
  performUpdateCredential,
} from "@/lib/admin/content/adminActions";

const deps = { ...defaultAdminActionDeps, revalidate: revalidatePath };

export async function createCredentialAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performCreateCredential(formData, deps);
  redirect(redirectTo);
}

export async function updateCredentialAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performUpdateCredential(formData, deps);
  redirect(redirectTo);
}

export async function publishCredentialAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "publish", deps);
  redirect(redirectTo);
}

export async function hideCredentialAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "hide", deps);
  redirect(redirectTo);
}

export async function unhideCredentialAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "unhide", deps);
  redirect(redirectTo);
}

export async function uploadCredentialBannerAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performBannerUpload(formData, deps);
  redirect(redirectTo);
}
