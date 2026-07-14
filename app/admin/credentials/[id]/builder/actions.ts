"use server";

// Thin Next wrappers for the Day 7 native builder mutations. All logic (requireAdmin
// gate, validation, hierarchy checks, transactions, audit) lives in
// lib/admin/builder/builderActions.ts, which imports no next/* API and is therefore
// directly testable.
//
// Every action below re-enters performX -> deps.requireAdmin() -> service ->
// requireAdminActor(). The page-level guard is never relied on alone.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  defaultBuilderActionDeps,
  performArchiveStructureNode,
  performCreateStructureNode,
  performDeleteStructureNode,
  performMoveStructureNode,
  performUpdateCertificationRule,
  performUpdateStructureNode,
} from "@/lib/admin/builder/builderActions";

const deps = { ...defaultBuilderActionDeps, revalidate: revalidatePath };

export async function createStructureNodeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performCreateStructureNode(formData, deps);
  redirect(redirectTo);
}

export async function updateStructureNodeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performUpdateStructureNode(formData, deps);
  redirect(redirectTo);
}

export async function moveStructureNodeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performMoveStructureNode(formData, deps);
  redirect(redirectTo);
}

export async function archiveStructureNodeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performArchiveStructureNode(formData, deps);
  redirect(redirectTo);
}

export async function deleteStructureNodeAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performDeleteStructureNode(formData, deps);
  redirect(redirectTo);
}

export async function updateCertificationRuleAction(formData: FormData): Promise<void> {
  const { redirectTo } = await performUpdateCertificationRule(formData, deps);
  redirect(redirectTo);
}
