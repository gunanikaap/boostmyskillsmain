"use server";

// Thin Next wrapper for the admin OLX export. All logic (requireAdmin gate, service
// re-authorization, job lifecycle, private archive storage, self-check) lives in
// lib/olx/export/exportActions.ts and the services it calls.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { defaultOlxExportActionDeps, performOlxExport } from "@/lib/olx/export/exportActions";

const deps = { ...defaultOlxExportActionDeps, revalidate: revalidatePath };

export async function runOlxExportAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performOlxExport(formData, deps);
  redirect(redirectTo);
}
