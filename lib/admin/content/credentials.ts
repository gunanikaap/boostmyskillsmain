// Admin Micro Credential services (Step 5).
//
// A Micro Credential is a content_nodes row with node_type='credential', linked
// under its Project by content_links('contains'). Required fields come from
// US-A-01: Name, Number (MC01), Organisation, Author, Project, About/context.
//
// `author` has no column in the Day 1 schema and gets one in metadata.author
// rather than a migration (see day6_start_review.md §11).
//
// New credentials are ALWAYS draft (Step 4). The status is never read from input.

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { validateHierarchyEdge } from "@/lib/content/validators";
import { requireAdminActor } from "./guard";
import { recordAuditEvent, changedFields } from "./audit";
import {
  generateUniqueSlug,
  getNodeById,
  getParentProject,
  insertNode,
  isUniqueViolation,
  linkNodes,
  listNodesByType,
  unlinkNodes,
  updateNodeFields,
} from "./nodes";
import { validateCredentialInput } from "./validators";
import type {
  AdminCredentialDetail,
  AdminNode,
  AdminResult,
  CredentialInput,
  PublicationStatus,
} from "./types";

export interface CredentialFilters {
  status?: PublicationStatus;
  projectId?: string;
}

export async function listAdminCredentials(
  actorId: string | null,
  filters: CredentialFilters = {},
  db: Queryable = { query },
): Promise<AdminResult<AdminNode[]>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  let nodes = await listNodesByType("credential", db);
  if (filters.status) {
    nodes = nodes.filter((n) => n.publication_status === filters.status);
  }
  if (filters.projectId) {
    const kept: AdminNode[] = [];
    for (const node of nodes) {
      const project = await getParentProject(node.id, db);
      if (project?.id === filters.projectId) kept.push(node);
    }
    nodes = kept;
  }
  return { ok: true, value: nodes };
}

export async function getAdminCredential(
  actorId: string | null,
  id: string,
  db: Queryable = { query },
): Promise<AdminResult<AdminCredentialDetail>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const node = await getNodeById("credential", id, db);
  if (!node) return { ok: false, code: "not_found" };

  const project = await getParentProject(node.id, db);
  return {
    ok: true,
    value: { ...node, projectId: project?.id ?? null, projectTitle: project?.title ?? null },
  };
}

export async function createCredential(
  actorId: string | null,
  input: CredentialInput,
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const validation = validateCredentialInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: validation.errors };
  }

  // The parent must be a real, live project. This is what makes project -> credential
  // a legal 'contains' edge; validateHierarchyEdge then re-checks the type pairing.
  const project = await getNodeById("project", input.projectId);
  if (!project) {
    return { ok: false, code: "invalid_input", fieldErrors: { projectId: "Select a Project." } };
  }
  const edge = validateHierarchyEdge("project", "credential", "contains");
  if (!edge.ok) return { ok: false, code: "invalid_link" };

  try {
    return await withTransaction(async (tx) => {
      const slug = await generateUniqueSlug("credential", input.slug || input.title, {}, tx);
      const node = await insertNode(
        {
          nodeType: "credential",
          slug,
          title: input.title.trim(),
          code: input.code.trim(),
          organisation: input.organisation.trim(),
          summary: input.summary.trim(),
          metadata: { author: input.author.trim() },
        },
        tx,
      );
      await linkNodes(project.id, node.id, "contains", 0, tx);

      await recordAuditEvent(
        actor.value.id,
        "credential_created",
        "credential",
        node.id,
        {
          slug: node.slug,
          code: node.code,
          project_id: project.id,
          publication_status: node.publication_status, // always 'draft'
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

export async function updateCredential(
  actorId: string | null,
  id: string,
  input: CredentialInput,
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const validation = validateCredentialInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: validation.errors };
  }

  const existing = await getNodeById("credential", id);
  if (!existing) return { ok: false, code: "not_found" };

  const project = await getNodeById("project", input.projectId);
  if (!project) {
    return { ok: false, code: "invalid_input", fieldErrors: { projectId: "Select a Project." } };
  }
  const edge = validateHierarchyEdge("project", "credential", "contains");
  if (!edge.ok) return { ok: false, code: "invalid_link" };

  const currentProject = await getParentProject(id);

  try {
    return await withTransaction(async (tx) => {
      const slug = input.slug
        ? await generateUniqueSlug("credential", input.slug, { excludeId: id }, tx)
        : existing.slug;

      const updated = await updateNodeFields(
        "credential",
        id,
        {
          slug,
          title: input.title.trim(),
          code: input.code.trim(),
          organisation: input.organisation.trim(),
          summary: input.summary.trim(),
          metadata: { author: input.author.trim() },
        },
        tx,
      );
      if (!updated) return { ok: false as const, code: "not_found" as const };

      // Re-parent only when the project actually changed, so we never churn the
      // 'contains' edge (and never orphan the credential mid-transaction).
      if (currentProject && currentProject.id !== project.id) {
        await unlinkNodes(currentProject.id, [id], "contains", tx);
      }
      if (!currentProject || currentProject.id !== project.id) {
        await linkNodes(project.id, id, "contains", 0, tx);
      }

      await recordAuditEvent(
        actor.value.id,
        "credential_updated",
        "credential",
        id,
        {
          fields: changedFields(
            {
              title: existing.title,
              slug: existing.slug,
              code: existing.code,
              organisation: existing.organisation,
              summary: existing.summary,
              author: existing.metadata.author ?? null,
              project_id: currentProject?.id ?? null,
            },
            {
              title: updated.title,
              slug: updated.slug,
              code: updated.code,
              organisation: updated.organisation,
              summary: updated.summary,
              author: updated.metadata.author ?? null,
              project_id: project.id,
            },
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
