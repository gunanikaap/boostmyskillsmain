"use server";

// Thin Next wrappers for the Project admin mutations. All logic (including the
// requireAdmin gate and server-side validation) lives in
// lib/admin/content/adminActions.ts; these only bind revalidatePath + redirect.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  defaultAdminActionDeps,
  performCreateProject,
  performPublishState,
  performUpdateProject,
  performBannerUpload,
} from "@/lib/admin/content/adminActions";

const deps = { ...defaultAdminActionDeps, revalidate: revalidatePath };

export async function createProjectAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performCreateProject(formData, deps);
  redirect(redirectTo);
}

export async function updateProjectAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performUpdateProject(formData, deps);
  redirect(redirectTo);
}

export async function publishProjectAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "publish", deps);
  redirect(redirectTo);
}

export async function hideProjectAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "hide", deps);
  redirect(redirectTo);
}

export async function unhideProjectAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performPublishState(formData, "unhide", deps);
  redirect(redirectTo);
}

export async function uploadProjectBannerAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performBannerUpload(formData, deps);
  redirect(redirectTo);
}
