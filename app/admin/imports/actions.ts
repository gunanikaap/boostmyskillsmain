"use server";

// Thin Next wrapper for the Day 8 OLX import upload. All logic (requireAdmin gate,
// archive validation, private storage, job lifecycle, draft creation) lives in
// lib/olx/import/importActions.ts and the services it calls.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { defaultOlxImportActionDeps, performOlxImport } from "@/lib/olx/import/importActions";

const deps = { ...defaultOlxImportActionDeps, revalidate: revalidatePath };

export async function uploadOlxImportAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performOlxImport(formData, deps);
  redirect(redirectTo);
}
