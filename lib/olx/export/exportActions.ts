// OLX export — server-action LOGIC (deps-injected, framework-free).
//
// Same split as lib/olx/import/importActions.ts: the real logic lives here and imports no
// `next/*` API (redirect/revalidatePath are injected), so this boundary is directly
// testable under the tsx harness. The thin `"use server"` wrapper in
// app/admin/exports/actions.ts binds the Next primitives.
//
// SECURITY: deps.requireAdmin() runs FIRST (redirects anonymous/learner callers), and the
// verified actor id is then handed to runOlxExport, which re-authorizes it against
// users.role. An actor id or role in FormData is never read.
//
// A FAILED export is NOT an error here. runOlxExport records the failure on the job and
// returns ok, so the admin lands on a job page that explains what went wrong — exactly how
// the Day 8 import path treats a rejected archive. Only a missing selection or a refused
// authorization sends the admin back to the form.

import { requireAdmin } from "@/lib/auth/requireAdmin";
import type { CurrentUser } from "@/lib/auth/types";
import type { AdminResult } from "@/lib/admin/content/types";
import { runOlxExport } from "./exportService";
import type { RunExportResult } from "./types";

export interface OlxExportActionDeps {
  requireAdmin: () => Promise<CurrentUser>;
  runExport: (actorId: string, idOrSlug: string) => Promise<AdminResult<RunExportResult>>;
  revalidate: (path: string) => void;
}

export const defaultOlxExportActionDeps: OlxExportActionDeps = {
  requireAdmin,
  runExport: runOlxExport,
  revalidate: () => {},
};

export interface OlxExportActionResult {
  redirectTo: string;
}

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Export one Micro Credential to a private OLX archive, from the admin console.
 *
 * `credentialId` is the ONLY thing read from the form, and it is not trusted: it is passed
 * to the service, which resolves it against content_nodes and returns `not_found` for
 * anything that is not a real credential. There is no field here through which a caller
 * could name a file, a storage key or an output path.
 */
export async function performOlxExport(
  formData: FormData,
  deps: OlxExportActionDeps = defaultOlxExportActionDeps,
): Promise<OlxExportActionResult> {
  const admin = await deps.requireAdmin();

  const credentialId = str(formData, "credentialId");
  if (!credentialId) return { redirectTo: "/admin/exports/new?err=invalid_input" };

  const result = await deps.runExport(admin.id, credentialId);
  if (!result.ok) {
    // forbidden (a non-admin reached the service) / not_found (no such credential).
    return { redirectTo: `/admin/exports/new?err=${result.code}` };
  }

  deps.revalidate("/admin/exports");
  deps.revalidate(`/admin/exports/${result.value.jobId}`);
  return { redirectTo: `/admin/exports/${result.value.jobId}` };
}
