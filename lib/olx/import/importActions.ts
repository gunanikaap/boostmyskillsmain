// Day 8 OLX import — server-action LOGIC (deps-injected, framework-free).
//
// Same split as lib/admin/content/adminActions.ts: the real logic lives here and imports
// no `next/*` API (redirect/revalidatePath are injected), so the boundary is directly
// testable under the tsx harness. The thin `"use server"` wrapper in
// app/admin/imports/actions.ts binds the Next primitives.
//
// SECURITY: deps.requireAdmin() runs FIRST (redirects anonymous/learner callers in
// production); the verified actor id is then handed to runOlxImport, which re-authorizes
// it against users.role. An actor id / role in FormData is never read.

import { requireAdmin } from "@/lib/auth/requireAdmin";
import type { CurrentUser } from "@/lib/auth/types";
import { runOlxImport } from "./importService";
import { resolveOlxArchiveLimits } from "./limits";

export interface OlxImportActionDeps {
  requireAdmin: () => Promise<CurrentUser>;
  revalidate: (path: string) => void;
}

export const defaultOlxImportActionDeps: OlxImportActionDeps = {
  requireAdmin,
  revalidate: () => {},
};

export interface OlxImportActionResult {
  redirectTo: string;
}

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Handle the admin OLX upload. A validation/parse rejection is NOT an error here: the
 * job is created and its rejected status is shown on the job page, so the admin always
 * lands on a job they can inspect. Only an empty/oversized upload short-circuits back to
 * the form.
 */
export async function performOlxImport(
  formData: FormData,
  deps: OlxImportActionDeps = defaultOlxImportActionDeps,
): Promise<OlxImportActionResult> {
  const admin = await deps.requireAdmin();

  const file = formData.get("archive");
  if (!(file instanceof File) || file.size === 0) {
    return { redirectTo: `/admin/imports/new?err=empty_file` };
  }
  // Reject an oversized upload from the DECLARED size before buffering the whole file.
  const limits = resolveOlxArchiveLimits();
  if (file.size > limits.maxCompressedBytes) {
    return { redirectTo: `/admin/imports/new?err=compressed_too_large` };
  }

  const projectId = str(formData, "projectId") || null;
  const bytes = new Uint8Array(await file.arrayBuffer());

  const result = await runOlxImport(admin.id, {
    bytes,
    filename: file.name,
    contentType: file.type,
    projectId,
  });

  if (!result.ok) {
    // forbidden (non-admin reached the service) — back to the list.
    return { redirectTo: `/admin/imports?err=${result.code}` };
  }

  deps.revalidate("/admin/imports");
  deps.revalidate(`/admin/imports/${result.value.jobId}`);
  // A succeeded import created a draft credential that now shows in the admin lists.
  deps.revalidate("/admin/credentials");
  deps.revalidate("/admin/content");
  return { redirectTo: `/admin/imports/${result.value.jobId}` };
}
