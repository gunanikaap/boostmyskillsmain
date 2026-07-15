// Day 7 — server-action LOGIC for the native builder.
//
// Same split as lib/admin/content/adminActions.ts: the real logic lives here and imports
// no `next/*` API (redirect/revalidatePath are injected), so the whole action boundary is
// directly testable under the tsx harness. The thin `"use server"` wrappers in
// app/admin/credentials/[id]/builder/actions.ts bind the Next primitives.
//
// SECURITY — the same two independent server-side layers as Day 6:
//   1. deps.requireAdmin() is called FIRST on every mutation (production: the real
//      requireAdmin, which re-reads users.role from the DB and redirects non-admins);
//   2. the verified actor id is handed to the service, which re-authorizes it against
//      users.role AGAIN (lib/admin/content/guard.ts).
//
// An actor id, role or status arriving in FormData is NEVER read. The parent's node_type
// is never taken from the form either — it is re-read from the database by the service.

import { requireAdmin } from "@/lib/auth/requireAdmin";
import type { CurrentUser } from "@/lib/auth/types";
import { DEFAULT_ATTEMPT_LIMIT, DEFAULT_PASS_MARK } from "@/lib/player/types";
import type { AdminErrorCode } from "@/lib/admin/content/types";
import {
  archiveStructureNode,
  createSection,
  createSubsection,
  createUnit,
  deleteStructureNode,
  updateSection,
  updateSubsection,
  updateUnit,
} from "./structure";
import { moveStructureNode } from "./reorder";
import { updateCredentialCertificationRule } from "./certificationRule";
import { isStructureNodeType, parseMcqQuestions } from "./validators";
import type { MoveDirection, StructureNodeType, UnitInput, UnitType } from "./types";

// Re-exported for the form components, which need the same slot counts the parser uses.
export { MCQ_MAX_OPTIONS, MCQ_MAX_QUESTIONS, parseMcqQuestions } from "./validators";

export interface BuilderActionDeps {
  requireAdmin: () => Promise<CurrentUser>;
  revalidate: (path: string) => void;
}

export const defaultBuilderActionDeps: BuilderActionDeps = {
  requireAdmin,
  revalidate: () => {},
};

export interface BuilderActionResult {
  redirectTo: string;
}

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function num(formData: FormData, key: string, fallback: number): number {
  const raw = str(formData, key);
  if (raw.length === 0) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN; // NaN so the validator rejects it, not the parser
}

function failureQuery(code: AdminErrorCode, fieldErrors?: Record<string, string>): string {
  const params = new URLSearchParams({ err: code });
  // The message is shown verbatim to the admin. It comes only from our own validators —
  // never from a database driver — so it cannot leak SQL, a stack trace or a private path.
  const first = Object.values(fieldErrors ?? {})[0];
  if (first) params.set("detail", first);
  return params.toString();
}

function builderPath(credentialId: string): string {
  return `/admin/credentials/${encodeURIComponent(credentialId)}/builder`;
}

/** Revalidate the builder plus every learner surface a structure change can alter. */
function revalidateBuilder(deps: BuilderActionDeps, credentialId: string, slug?: string): void {
  deps.revalidate(builderPath(credentialId));
  deps.revalidate(`/admin/credentials/${credentialId}`);
  deps.revalidate("/courses");
  if (slug) {
    deps.revalidate(`/courses/${slug}`);
    deps.revalidate(`/learn/${slug}`);
  }
}

function readUnitInput(formData: FormData): UnitInput {
  const unitType = str(formData, "unitType") as UnitType;
  return {
    title: str(formData, "title"),
    unitType,
    youtubeRef: str(formData, "youtubeRef"),
    html: typeof formData.get("html") === "string" ? (formData.get("html") as string) : "",
    mcqQuestions: unitType === "mcq" ? parseMcqQuestions(formData) : undefined,
    passMark: num(formData, "passMark", DEFAULT_PASS_MARK),
    attemptLimit: num(formData, "attemptLimit", DEFAULT_ATTEMPT_LIMIT),
  };
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function performCreateStructureNode(
  formData: FormData,
  deps: BuilderActionDeps = defaultBuilderActionDeps,
): Promise<BuilderActionResult> {
  const admin = await deps.requireAdmin();

  const credentialId = str(formData, "credentialId");
  const base = builderPath(credentialId);
  const nodeType = str(formData, "nodeType");
  const parentId = str(formData, "parentId");

  if (!isStructureNodeType(nodeType)) {
    return { redirectTo: `${base}?${failureQuery("invalid_input")}` };
  }

  // The route Credential is authoritative. For a Section the parent IS that Credential (the
  // form's parentId is deliberately ignored — it was the D7-CX-001 hole); for a Subsection or
  // Unit the parentId is the target Section/Subsection, which the service re-checks belongs
  // to `credentialId` before writing.
  const result =
    nodeType === "section"
      ? await createSection(admin.id, credentialId, { title: str(formData, "title") })
      : nodeType === "subsection"
        ? await createSubsection(admin.id, credentialId, parentId, { title: str(formData, "title") })
        : await createUnit(admin.id, credentialId, parentId, readUnitInput(formData));

  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateBuilder(deps, credentialId, str(formData, "credentialSlug") || undefined);
  return { redirectTo: `${base}?ok=added` };
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

export async function performUpdateStructureNode(
  formData: FormData,
  deps: BuilderActionDeps = defaultBuilderActionDeps,
): Promise<BuilderActionResult> {
  const admin = await deps.requireAdmin();

  const credentialId = str(formData, "credentialId");
  const base = builderPath(credentialId);
  const nodeType = str(formData, "nodeType");
  const id = str(formData, "id");

  if (!isStructureNodeType(nodeType)) {
    return { redirectTo: `${base}?${failureQuery("invalid_input")}` };
  }

  const result =
    nodeType === "section"
      ? await updateSection(admin.id, credentialId, id, { title: str(formData, "title") })
      : nodeType === "subsection"
        ? await updateSubsection(admin.id, credentialId, id, { title: str(formData, "title") })
        : await updateUnit(admin.id, credentialId, id, readUnitInput(formData));

  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateBuilder(deps, credentialId, str(formData, "credentialSlug") || undefined);
  return { redirectTo: `${base}?ok=saved` };
}

// ---------------------------------------------------------------------------
// Reorder
// ---------------------------------------------------------------------------

export async function performMoveStructureNode(
  formData: FormData,
  deps: BuilderActionDeps = defaultBuilderActionDeps,
): Promise<BuilderActionResult> {
  const admin = await deps.requireAdmin();

  const credentialId = str(formData, "credentialId");
  const base = builderPath(credentialId);
  const nodeType = str(formData, "nodeType");
  const id = str(formData, "id");
  const direction = str(formData, "direction") as MoveDirection;

  if (!isStructureNodeType(nodeType) || (direction !== "up" && direction !== "down")) {
    return { redirectTo: `${base}?${failureQuery("invalid_input")}` };
  }

  const result = await moveStructureNode(admin.id, credentialId, nodeType as StructureNodeType, id, direction);
  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateBuilder(deps, credentialId, str(formData, "credentialSlug") || undefined);
  return { redirectTo: `${base}?ok=moved` };
}

// ---------------------------------------------------------------------------
// Archive / delete
// ---------------------------------------------------------------------------

export async function performArchiveStructureNode(
  formData: FormData,
  deps: BuilderActionDeps = defaultBuilderActionDeps,
): Promise<BuilderActionResult> {
  const admin = await deps.requireAdmin();

  const credentialId = str(formData, "credentialId");
  const base = builderPath(credentialId);
  const nodeType = str(formData, "nodeType");

  if (!isStructureNodeType(nodeType)) {
    return { redirectTo: `${base}?${failureQuery("invalid_input")}` };
  }

  const result = await archiveStructureNode(admin.id, credentialId, nodeType, str(formData, "id"));
  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateBuilder(deps, credentialId, str(formData, "credentialSlug") || undefined);
  return { redirectTo: `${base}?ok=archived` };
}

export async function performDeleteStructureNode(
  formData: FormData,
  deps: BuilderActionDeps = defaultBuilderActionDeps,
): Promise<BuilderActionResult> {
  const admin = await deps.requireAdmin();

  const credentialId = str(formData, "credentialId");
  const base = builderPath(credentialId);
  const nodeType = str(formData, "nodeType");

  if (!isStructureNodeType(nodeType)) {
    return { redirectTo: `${base}?${failureQuery("invalid_input")}` };
  }

  const result = await deleteStructureNode(admin.id, credentialId, nodeType, str(formData, "id"));
  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateBuilder(deps, credentialId, str(formData, "credentialSlug") || undefined);
  return { redirectTo: `${base}?ok=deleted` };
}

// ---------------------------------------------------------------------------
// Certification rule
// ---------------------------------------------------------------------------

export async function performUpdateCertificationRule(
  formData: FormData,
  deps: BuilderActionDeps = defaultBuilderActionDeps,
): Promise<BuilderActionResult> {
  const admin = await deps.requireAdmin();

  const credentialId = str(formData, "credentialId");
  const base = builderPath(credentialId);

  const result = await updateCredentialCertificationRule(admin.id, credentialId, {
    ruleType: str(formData, "ruleType") || "pass_score",
    passMark: num(formData, "passMark", DEFAULT_PASS_MARK),
  });

  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateBuilder(deps, credentialId, str(formData, "credentialSlug") || undefined);
  return { redirectTo: `${base}?ok=rule` };
}
