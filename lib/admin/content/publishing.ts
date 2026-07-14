// Publish / hide / unhide (Step 10).
//
// The three states the spec insists must not be confused map onto the TWO
// independent columns the Day 1 schema already has:
//
//   draft      -> publication_status='draft'      (never learner-visible)
//   published  -> publication_status='published' + visibility='visible'
//   hidden     -> visibility='hidden'             (preserved in admin, gone for learners)
//
// Learner visibility is not re-implemented here. The ancestor-aware VISIBLE_CTE in
// lib/content/visibility.ts and lib/db/content.ts is the single authority; flipping
// these two columns is all it takes for the catalogue, the player and the fan-out
// to agree immediately (every learner page is `dynamic = "force-dynamic"`).
//
// NON-DESTRUCTIVE BY CONSTRUCTION: hiding only writes content_nodes.visibility.
// It never touches enrollments, progress_records, assessment_attempts or
// certificates, so enrolments survive, issued certificates survive, and public
// certificate verification keeps working. (Those tables also FK to content_nodes
// with ON DELETE RESTRICT, so the database would refuse a destructive delete.)

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "./guard";
import { recordAuditEvent, type AuditAction, type AuditEntityType } from "./audit";
import { getLinkedChildIds, getNodeById } from "./nodes";
import { checkPublishReadiness } from "./validators";
import {
  checkCertificationRuleReadiness,
  collectStructureReadiness,
} from "@/lib/admin/builder/publishReadiness";
import type { AdminNode, AdminNodeType, AdminResult, PublishReadiness } from "./types";

/** Publish-readiness for a node as it currently stands in the database. */
export async function getPublishReadiness(
  actorId: string | null,
  nodeType: AdminNodeType,
  id: string,
  db: Queryable = { query },
): Promise<AdminResult<PublishReadiness>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const node = await getNodeById(nodeType, id, db);
  if (!node) return { ok: false, code: "not_found" };

  return { ok: true, value: await readinessFor(node, db) };
}

/**
 * Readiness for a node as it currently stands in the database.
 *
 * DAY 7: for a CREDENTIAL this now also walks the authored structure. A credential with
 * no sections, an empty section, an empty subsection, a malformed unit payload or a
 * broken certification rule is NOT publishable. Because `publishNode()` gates on this
 * function, the existing Publish button picks the new rules up with no second publish
 * path and no change to its own logic — and the failure is atomic, since the readiness
 * check runs before the transaction that performs the UPDATE ever opens.
 *
 * Projects and programmes are unchanged: they have no authored structure of their own.
 */
async function readinessFor(node: AdminNode, db: Queryable): Promise<PublishReadiness> {
  const linkedCredentialCount =
    node.node_type === "programme"
      ? (await getLinkedChildIds(node.id, "includes", db)).length
      : undefined;

  const catalogue = checkPublishReadiness({
    node_type: node.node_type,
    title: node.title,
    slug: node.slug,
    code: node.code,
    organisation: node.organisation,
    summary: node.summary,
    linkedCredentialCount,
  });

  if (node.node_type !== "credential") return catalogue;

  const structureErrors = [
    ...(await collectStructureReadiness(node.id, db)),
    ...checkCertificationRuleReadiness(node.id, node.metadata),
  ];
  if (structureErrors.length === 0) return catalogue;

  const errors = { ...catalogue.errors };
  structureErrors.forEach((e, i) => {
    errors[`structure_${i}`] = e.message;
  });
  return { ok: false, errors };
}

function auditAction(nodeType: AdminNodeType, verb: "published" | "hidden" | "unhidden"): AuditAction {
  return `${nodeType}_${verb}` as AuditAction;
}

/**
 * Publish a node.
 *
 * Refuses unless publish-readiness passes. Publishing a PROGRAMME does not touch
 * its linked credentials — Step 8's explicit default is no auto-publish, so a
 * programme can go live while its credentials stay draft (the fan-out will just
 * skip them).
 *
 * VISIBILITY, precisely:
 *
 * `content_nodes.visibility` DEFAULTS to 'hidden' (001_core_schema.sql), so a node
 * that has never been published is draft+hidden. If publish only moved
 * publication_status, a brand-new credential would land published+hidden and stay
 * invisible — publish would do nothing. That default is therefore the documented
 * model invariant that forces the FIRST publication to also make the node visible.
 *
 * But publish must NOT silently undo a deliberate hide. So visibility is set to
 * 'visible' only on first publication (published_at IS NULL). Re-publishing a node
 * an admin has explicitly hidden leaves it hidden — un-hiding is a separate,
 * explicit action (unhideNode), which is exactly the draft/published/hidden
 * separation the spec insists on.
 */
export async function publishNode(
  actorId: string | null,
  nodeType: AdminNodeType,
  id: string,
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const node = await getNodeById(nodeType, id);
  if (!node) return { ok: false, code: "not_found" };

  const readiness = await readinessFor(node, { query });
  if (!readiness.ok) {
    return { ok: false, code: "not_publishable", fieldErrors: readiness.errors };
  }

  return withTransaction(async (tx) => {
    const rows = await tx.query<AdminNode>(
      `UPDATE content_nodes
          SET publication_status = 'published',
              -- First publication only: a never-published node is hidden by column
              -- default, so it must become visible or publishing would be a no-op.
              -- An explicit later hide is preserved (use unhide to reverse it).
              visibility = CASE
                             WHEN published_at IS NULL THEN 'visible'::visibility_status
                             ELSE visibility
                           END,
              published_at = COALESCE(published_at, now())
        WHERE id = $1 AND node_type = $2 AND deleted_at IS NULL
        RETURNING id, node_type, slug, title, code, organisation, summary, banner_url,
                  publication_status, visibility, metadata, published_at, created_at, updated_at`,
      [id, nodeType],
    );
    if (!rows[0]) return { ok: false as const, code: "not_found" as const };

    await recordAuditEvent(
      actor.value.id,
      auditAction(nodeType, "published"),
      nodeType as AuditEntityType,
      id,
      {
        slug: rows[0].slug,
        from_status: node.publication_status,
        to_status: "published",
        first_publication: node.published_at === null,
      },
      tx,
    );
    return { ok: true as const, value: rows[0] };
  });
}

/**
 * Hide a node: visibility -> hidden. publication_status is left alone, so a hidden
 * node remembers whether it was published and unhide restores it exactly.
 *
 * The node disappears from the catalogue immediately — and so does everything
 * beneath it, because the ancestor rule fails for every `contains` descendant.
 */
export async function hideNode(
  actorId: string | null,
  nodeType: AdminNodeType,
  id: string,
): Promise<AdminResult<AdminNode>> {
  return setVisibility(actorId, nodeType, id, "hidden");
}

/** Unhide a node: visibility -> visible. A still-draft node remains invisible to learners. */
export async function unhideNode(
  actorId: string | null,
  nodeType: AdminNodeType,
  id: string,
): Promise<AdminResult<AdminNode>> {
  return setVisibility(actorId, nodeType, id, "visible");
}

async function setVisibility(
  actorId: string | null,
  nodeType: AdminNodeType,
  id: string,
  visibility: "hidden" | "visible",
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const node = await getNodeById(nodeType, id);
  if (!node) return { ok: false, code: "not_found" };

  return withTransaction(async (tx) => {
    const rows = await tx.query<AdminNode>(
      `UPDATE content_nodes
          SET visibility = $3::visibility_status
        WHERE id = $1 AND node_type = $2 AND deleted_at IS NULL
        RETURNING id, node_type, slug, title, code, organisation, summary, banner_url,
                  publication_status, visibility, metadata, published_at, created_at, updated_at`,
      [id, nodeType, visibility],
    );
    if (!rows[0]) return { ok: false as const, code: "not_found" as const };

    await recordAuditEvent(
      actor.value.id,
      auditAction(nodeType, visibility === "hidden" ? "hidden" : "unhidden"),
      nodeType as AuditEntityType,
      id,
      { slug: rows[0].slug, visibility, publication_status: rows[0].publication_status },
      tx,
    );
    return { ok: true as const, value: rows[0] };
  });
}

// Named wrappers the specification asks for by name (Step 5).
export const publishCredential = (actorId: string | null, id: string) =>
  publishNode(actorId, "credential", id);
export const hideCredential = (actorId: string | null, id: string) =>
  hideNode(actorId, "credential", id);
export const unhideCredential = (actorId: string | null, id: string) =>
  unhideNode(actorId, "credential", id);

export const publishProgramme = (actorId: string | null, id: string) =>
  publishNode(actorId, "programme", id);
export const hideProgramme = (actorId: string | null, id: string) =>
  hideNode(actorId, "programme", id);
export const unhideProgramme = (actorId: string | null, id: string) =>
  unhideNode(actorId, "programme", id);

export const publishProject = (actorId: string | null, id: string) =>
  publishNode(actorId, "project", id);
export const hideProject = (actorId: string | null, id: string) =>
  hideNode(actorId, "project", id);
export const unhideProject = (actorId: string | null, id: string) =>
  unhideNode(actorId, "project", id);
