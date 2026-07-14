"use server";

// Thin Next wrapper for the maintenance toggle. Logic lives in
// lib/settings/maintenanceActions.ts (framework-free, testable).

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  defaultMaintenanceActionDeps,
  performSetMaintenance,
} from "@/lib/settings/maintenanceActions";

const deps = { ...defaultMaintenanceActionDeps, revalidate: revalidatePath };

export async function setMaintenanceAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performSetMaintenance(formData, deps);
  redirect(redirectTo);
}
