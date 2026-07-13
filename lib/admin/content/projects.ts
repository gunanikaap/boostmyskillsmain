// Admin Project services (Step 5).
//
// A Project is a content_nodes row with node_type='project'. Projects are the
// anchor for credentials (content_links 'contains') and, from Day 5, for
// certificate template/issuer snapshots.
//
// STATUS DEFAULT (documented per Step 4): a new Project is created draft+hidden,
// the content_nodes column defaults, exactly like credentials and programmes.
// This is the simplest safe default — a project only becomes an ancestor that
// lets learners see anything once an admin publishes it, so a half-built project
// can never leak its children into the catalogue via the ancestor-visibility rule.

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
        },
        tx,
      );
      await recordAuditEvent(
        actor.value.id,
        "project_created",
        "project",
        node.id,
        { slug: node.slug, title: node.title, publication_status: node.publication_status },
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
          organisation: input.organisation?.trim() || null,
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
