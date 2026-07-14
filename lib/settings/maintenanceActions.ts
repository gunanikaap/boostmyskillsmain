// Day 7 — server-action LOGIC for the maintenance toggle.
//
// Framework-free (no next/* imports) so it is directly testable, exactly like
// lib/admin/content/adminActions.ts. The thin "use server" wrapper lives in
// app/admin/settings/actions.ts.

import { requireAdmin } from "@/lib/auth/requireAdmin";
import type { CurrentUser } from "@/lib/auth/types";
import type { AdminErrorCode } from "@/lib/admin/content/types";
import { setMaintenanceMode } from "./maintenance";

export interface MaintenanceActionDeps {
  requireAdmin: () => Promise<CurrentUser>;
  revalidate: (path: string) => void;
}

export const defaultMaintenanceActionDeps: MaintenanceActionDeps = {
  requireAdmin,
  revalidate: () => {},
};

function failureQuery(code: AdminErrorCode, fieldErrors?: Record<string, string>): string {
  const params = new URLSearchParams({ err: code });
  const first = Object.values(fieldErrors ?? {})[0];
  if (first) params.set("detail", first);
  return params.toString();
}

/**
 * Enable or disable maintenance mode.
 *
 * `enabled` comes from which button was pressed, not from a free-form field — there is no
 * way to post an ambiguous value. requireAdmin() runs FIRST, and setMaintenanceMode()
 * re-authorizes the actor against users.role again before writing.
 */
export async function performSetMaintenance(
  formData: FormData,
  deps: MaintenanceActionDeps = defaultMaintenanceActionDeps,
): Promise<{ redirectTo: string }> {
  const admin = await deps.requireAdmin();

  const raw = formData.get("enabled");
  const enabled = raw === "true";
  const message = typeof formData.get("message") === "string" ? (formData.get("message") as string) : "";

  const result = await setMaintenanceMode(admin.id, enabled, message);
  if (!result.ok) {
    return { redirectTo: `/admin/settings?${failureQuery(result.code, result.fieldErrors)}` };
  }

  // Every gated learner surface must re-evaluate immediately. They are all force-dynamic,
  // so this is belt-and-braces rather than load-bearing — but a stale maintenance page
  // during a demo would be indistinguishable from a broken one.
  for (const path of ["/", "/courses", "/programs", "/maintenance", "/admin/settings"]) {
    deps.revalidate(path);
  }

  return { redirectTo: `/admin/settings?ok=${enabled ? "maintenance_on" : "maintenance_off"}` };
}
