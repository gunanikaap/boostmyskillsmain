// Production server-action LOGIC for the Day 6 admin console.
//
// Same split as lib/enrollments/enrolActions.ts: the real logic lives here and
// imports no `next/*` API (redirect/revalidatePath are injected), so the boundary
// is directly testable under the tsx harness. The thin `"use server"` wrappers in
// app/admin/**/actions.ts bind the Next primitives.
//
// SECURITY — two independent layers, both server-side:
//
//   1. deps.requireAdmin() is called FIRST on every mutation. In production that is
//      lib/auth/requireAdmin, which re-reads users.role from the database and
//      redirects anonymous/learner callers to /forbidden before anything happens.
//   2. the verified actor id is handed to the service, which re-authorizes it
//      against users.role again (lib/admin/content/guard.ts).
//
// So a mutation cannot run for a non-admin even if a route forgot its guard. An
// actor id, role, or status arriving in FormData is NEVER read — identity comes
// only from requireAdmin(). Publication state is likewise never taken from a form:
// nodes are born draft and only the publishing service moves them.

import { requireAdmin } from "@/lib/auth/requireAdmin";
import type { CurrentUser } from "@/lib/auth/types";
import { createProject, updateProject } from "./projects";
import { createCredential, updateCredential } from "./credentials";
import { createProgramme, updateProgramme, setProgrammeCredentials } from "./programmes";
import { hideNode, publishNode, unhideNode } from "./publishing";
import { uploadBanner } from "./bannerUpload";
import { BANNER_MAX_BYTES } from "./validators";
import type { AdminErrorCode, AdminNodeType, AdminResult } from "./types";

export interface AdminActionDeps {
  /** Production: lib/auth/requireAdmin (redirects non-admins). Tests inject a stub. */
  requireAdmin: () => Promise<CurrentUser>;
  revalidate: (path: string) => void;
}

export const defaultAdminActionDeps: AdminActionDeps = {
  requireAdmin,
  revalidate: () => {},
};

export interface AdminActionResult {
  redirectTo: string;
}

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function all(formData: FormData, key: string): string[] {
  return formData
    .getAll(key)
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

/** Encode a failed result into safe query feedback (a code + which fields failed). */
function failureQuery(code: AdminErrorCode, fieldErrors?: Record<string, string>): string {
  const params = new URLSearchParams({ err: code });
  const fields = Object.keys(fieldErrors ?? {});
  if (fields.length > 0) params.set("fields", fields.join(","));
  return params.toString();
}

const AREA: Record<AdminNodeType, string> = {
  project: "projects",
  credential: "credentials",
  programme: "programmes",
};

/** Revalidate the admin views plus every learner surface a publish/hide can change. */
function revalidateAll(deps: AdminActionDeps, nodeType: AdminNodeType, slug?: string): void {
  deps.revalidate(`/admin/${AREA[nodeType]}`);
  deps.revalidate("/admin/content");
  // Learner-facing: the catalogue and the home page both list published content.
  deps.revalidate("/");
  deps.revalidate("/courses");
  deps.revalidate("/programs");
  if (slug && nodeType === "credential") deps.revalidate(`/courses/${slug}`);
  if (slug && nodeType === "programme") deps.revalidate(`/programs/${slug}`);
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export async function performCreateProject(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();

  // No `organisation`: the Project form no longer collects one (the delivering
  // organisation lives on the Micro Credential / Micro Programme). Passing
  // str(formData, "organisation") here would send "" for the now-absent field, which the
  // service would store as null — so the field is omitted entirely instead.
  const result = await createProject(admin.id, {
    title: str(formData, "title"),
    slug: str(formData, "slug") || undefined,
    summary: str(formData, "summary"),
  });

  if (!result.ok) {
    return { redirectTo: `/admin/projects/new?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateAll(deps, "project");
  return { redirectTo: `/admin/projects/${result.value.id}?ok=created` };
}

export async function performUpdateProject(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();
  const id = str(formData, "id");

  // `organisation` is omitted (see performCreateProject). updateProject treats an omitted
  // organisation as "leave it alone", so an existing value survives the save.
  const result = await updateProject(admin.id, id, {
    title: str(formData, "title"),
    slug: str(formData, "slug") || undefined,
    summary: str(formData, "summary"),
  });

  if (!result.ok) {
    return {
      redirectTo: `/admin/projects/${encodeURIComponent(id)}?${failureQuery(result.code, result.fieldErrors)}`,
    };
  }
  revalidateAll(deps, "project");
  return { redirectTo: `/admin/projects/${result.value.id}?ok=saved` };
}

// ---------------------------------------------------------------------------
// Credentials
// ---------------------------------------------------------------------------

export async function performCreateCredential(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();

  const result = await createCredential(admin.id, {
    title: str(formData, "title"),
    code: str(formData, "code"),
    organisation: str(formData, "organisation"),
    author: str(formData, "author"),
    projectId: str(formData, "projectId"),
    summary: str(formData, "summary"),
    slug: str(formData, "slug") || undefined,
  });

  if (!result.ok) {
    return {
      redirectTo: `/admin/credentials/new?${failureQuery(result.code, result.fieldErrors)}`,
    };
  }
  revalidateAll(deps, "credential", result.value.slug);
  return { redirectTo: `/admin/credentials/${result.value.id}?ok=created` };
}

export async function performUpdateCredential(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();
  const id = str(formData, "id");

  const result = await updateCredential(admin.id, id, {
    title: str(formData, "title"),
    code: str(formData, "code"),
    organisation: str(formData, "organisation"),
    author: str(formData, "author"),
    projectId: str(formData, "projectId"),
    summary: str(formData, "summary"),
    slug: str(formData, "slug") || undefined,
  });

  if (!result.ok) {
    return {
      redirectTo: `/admin/credentials/${encodeURIComponent(id)}?${failureQuery(result.code, result.fieldErrors)}`,
    };
  }
  revalidateAll(deps, "credential", result.value.slug);
  return { redirectTo: `/admin/credentials/${result.value.id}?ok=saved` };
}

// ---------------------------------------------------------------------------
// Programmes
// ---------------------------------------------------------------------------

export async function performCreateProgramme(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();

  const result = await createProgramme(admin.id, {
    title: str(formData, "title"),
    code: str(formData, "code") || undefined,
    organisation: str(formData, "organisation"),
    summary: str(formData, "summary"),
    slug: str(formData, "slug") || undefined,
    credentialIds: all(formData, "credentialIds"),
  });

  if (!result.ok) {
    return {
      redirectTo: `/admin/programmes/new?${failureQuery(result.code, result.fieldErrors)}`,
    };
  }
  revalidateAll(deps, "programme", result.value.slug);
  return { redirectTo: `/admin/programmes/${result.value.id}?ok=created` };
}

export async function performUpdateProgramme(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();
  const id = str(formData, "id");

  const result = await updateProgramme(admin.id, id, {
    title: str(formData, "title"),
    code: str(formData, "code") || undefined,
    organisation: str(formData, "organisation"),
    summary: str(formData, "summary"),
    slug: str(formData, "slug") || undefined,
    credentialIds: all(formData, "credentialIds"),
  });

  if (!result.ok) {
    return {
      redirectTo: `/admin/programmes/${encodeURIComponent(id)}?${failureQuery(result.code, result.fieldErrors)}`,
    };
  }
  revalidateAll(deps, "programme", result.value.slug);
  return { redirectTo: `/admin/programmes/${result.value.id}?ok=saved` };
}

export async function performSetProgrammeCredentials(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();
  const id = str(formData, "id");

  const result = await setProgrammeCredentials(admin.id, id, all(formData, "credentialIds"));
  if (!result.ok) {
    return {
      redirectTo: `/admin/programmes/${encodeURIComponent(id)}?${failureQuery(result.code, result.fieldErrors)}`,
    };
  }
  revalidateAll(deps, "programme");
  return { redirectTo: `/admin/programmes/${encodeURIComponent(id)}?ok=linked` };
}

// ---------------------------------------------------------------------------
// Publish / hide / unhide
// ---------------------------------------------------------------------------

export async function performPublishState(
  formData: FormData,
  action: "publish" | "hide" | "unhide",
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();

  const rawType = str(formData, "nodeType");
  const id = str(formData, "id");
  if (rawType !== "project" && rawType !== "credential" && rawType !== "programme") {
    return { redirectTo: `/admin/content?${failureQuery("invalid_input")}` };
  }
  const nodeType: AdminNodeType = rawType;

  let result: AdminResult<{ id: string; slug: string }>;
  if (action === "publish") result = await publishNode(admin.id, nodeType, id);
  else if (action === "hide") result = await hideNode(admin.id, nodeType, id);
  else result = await unhideNode(admin.id, nodeType, id);

  const base = `/admin/${AREA[nodeType]}/${encodeURIComponent(id)}`;
  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateAll(deps, nodeType, result.value.slug);
  return { redirectTo: `${base}?ok=${action}ed` };
}

// ---------------------------------------------------------------------------
// Banner upload
// ---------------------------------------------------------------------------

export async function performBannerUpload(
  formData: FormData,
  deps: AdminActionDeps = defaultAdminActionDeps,
): Promise<AdminActionResult> {
  const admin = await deps.requireAdmin();

  const rawType = str(formData, "nodeType");
  const id = str(formData, "id");
  if (rawType !== "project" && rawType !== "credential" && rawType !== "programme") {
    return { redirectTo: `/admin/content?${failureQuery("invalid_input")}` };
  }
  const nodeType: AdminNodeType = rawType;
  const base = `/admin/${AREA[nodeType]}/${encodeURIComponent(id)}`;

  const file = formData.get("banner");
  if (!(file instanceof File) || file.size === 0) {
    return { redirectTo: `${base}?${failureQuery("banner_rejected", { banner: "empty" })}` };
  }

  // Size is checked from the declared length BEFORE the whole file is read into
  // memory, so an oversized upload is refused without buffering it. uploadBanner()
  // then re-checks the ACTUAL buffer length — the declared size is a client claim
  // and is only trusted to reject early, never to accept.
  if (file.size > BANNER_MAX_BYTES) {
    return { redirectTo: `${base}?${failureQuery("banner_rejected", { banner: "too_large" })}` };
  }

  const result = await uploadBanner(admin.id, {
    nodeType,
    nodeId: id,
    filename: file.name,
    contentType: file.type,
    bytes: new Uint8Array(await file.arrayBuffer()),
  });

  if (!result.ok) {
    return { redirectTo: `${base}?${failureQuery(result.code, result.fieldErrors)}` };
  }
  revalidateAll(deps, nodeType, result.value.node.slug);
  return { redirectTo: `${base}?ok=banner` };
}
