// Admin Project services (Step 5).
//
// A Project is a content_nodes row with node_type='project'. Projects are the
// anchor for credentials (content_links 'contains') and, from Day 5, for
// certificate template/issuer snapshots.
//
// ---------------------------------------------------------------------------
// STATUS DEFAULT (Step 4: "new Project may be draft or active depending on
// existing model; choose the simplest safe default and document it")
//
// A new Project is created **active: published + visible**.
//
// This was originally draft+hidden, which Codex correctly rejected (D6-CX-001):
// the authoritative Day 6 demo creates a Project, creates a Credential under it,
// publishes ONLY the Credential (steps 9-17) and requires the Credential to
// appear on /courses. With a draft Project, ancestor visibility correctly kept
// the Credential hidden, so the primary Day 6 workflow was unreachable without
// an undocumented extra Project-publish step.
//
// A Project is a container, not learner-facing content — nothing about a Project
// is published to a learner by itself. What learners see is gated by the CHILD's
// own draft/published + visible state, which is unchanged: new Credentials and
// new Programmes are still born draft+hidden. So an active Project exposes
// nothing on its own, while making the spec's demo true.
//
// Ancestor visibility is NOT weakened: the recursive `contains` rule in
// lib/db/content.ts and lib/content/visibility.ts is untouched, still requires
// EVERY ancestor to be published+visible, and hiding a Project still hides its
// children (tested). Publishing a Credential still never touches its Project.
// ---------------------------------------------------------------------------

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "./guard";
import { recordAuditEvent, changedFields } from "./audit";
import {
  countProjectCredentials,
  generateUniqueSlug,
  getNodeById,
  insertNode,
  isUniqueViolation,
  listNodesByType,
  updateNodeFields,
} from "./nodes";
import { validateProjectInput } from "./validators";
import type { AdminNode, AdminProjectSummary, AdminResult, ProjectInput } from "./types";

export async function listAdminProjects(
  actorId: string | null,
  db: Queryable = { query },
): Promise<AdminResult<AdminProjectSummary[]>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const nodes = await listNodesByType("project", db);
  const summaries: AdminProjectSummary[] = [];
  for (const node of nodes) {
    summaries.push({ ...node, credentialCount: await countProjectCredentials(node.id, db) });
  }
  return { ok: true, value: summaries };
}

export async function getAdminProject(
  actorId: string | null,
  id: string,
  db: Queryable = { query },
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const node = await getNodeById("project", id, db);
  if (!node) return { ok: false, code: "not_found" };
  return { ok: true, value: node };
}

export async function createProject(
  actorId: string | null,
  input: ProjectInput,
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const validation = validateProjectInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: validation.errors };
  }

  try {
    return await withTransaction(async (tx) => {
      const slug = await generateUniqueSlug("project", input.slug || input.title, {}, tx);
      const node = await insertNode(
        {
          nodeType: "project",
          slug,
          title: input.title.trim(),
          organisation: input.organisation?.trim() || null,
          summary: input.summary?.trim() || null,
          // Trusted, server-selected. Never derived from client input.
          initialState: "active_visible",
        },
        tx,
      );

      // ONE audit event for ONE action. The Project was created active; it was not
      // "published" by a separate action, so no project_published event is written
      // — the create event simply records the true resulting state.
      await recordAuditEvent(
        actor.value.id,
        "project_created",
        "project",
        node.id,
        {
          slug: node.slug,
          title: node.title,
          publication_status: node.publication_status, // 'published'
          visibility: node.visibility, // 'visible'
        },
        tx,
      );
      return { ok: true as const, value: node };
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, code: "slug_taken" };
    throw err;
  }
}

export async function updateProject(
  actorId: string | null,
  id: string,
  input: ProjectInput,
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const validation = validateProjectInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: validation.errors };
  }

  const existing = await getNodeById("project", id);
  if (!existing) return { ok: false, code: "not_found" };

  try {
    return await withTransaction(async (tx) => {
      const slug = input.slug
        ? await generateUniqueSlug("project", input.slug, { excludeId: id }, tx)
        : existing.slug;

      const updated = await updateNodeFields(
        "project",
        id,
        {
          slug,
          title: input.title.trim(),
          // OMITTED organisation means "leave it as it is", not "clear it". The Project
          // form no longer has an Organisation field, so the action sends nothing — and
          // without this distinction every save would silently null a value the admin was
          // never shown and never chose to remove. An explicitly supplied value (a caller
          // that still sets one) is still honoured, including "" to clear it deliberately.
          organisation:
            input.organisation === undefined
              ? existing.organisation
              : input.organisation.trim() || null,
          summary: input.summary?.trim() || null,
        },
        tx,
      );
      if (!updated) return { ok: false as const, code: "not_found" as const };

      await recordAuditEvent(
        actor.value.id,
        "project_updated",
        "project",
        id,
        {
          fields: changedFields(
            { title: existing.title, slug: existing.slug, organisation: existing.organisation, summary: existing.summary },
            { title: updated.title, slug: updated.slug, organisation: updated.organisation, summary: updated.summary },
          ),
        },
        tx,
      );
      return { ok: true as const, value: updated };
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, code: "slug_taken" };
    throw err;
  }
}
