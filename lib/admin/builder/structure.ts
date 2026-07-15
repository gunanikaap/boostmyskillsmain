// Day 7 native builder — structure services.
//
// Credential -> Section -> Subsection -> Unit, authored natively in the admin console.
//
// NO NEW TABLES. Sections/subsections/units are content_nodes rows; the tree is
// content_links('contains') rows ordered by `position`; typed unit content is
// content_nodes.metadata. That is the same representation the Day 4 learner player
// already reads, so builder-created content needs no adapter: writing the link rows
// IS the integration.
//
// SECURITY (identical posture to the Day 6 services):
//   * every mutation starts with requireAdminActor() — the actor id is only ever used
//     to LOOK UP the row; authorization is decided by users.role in the database;
//   * the parent is re-read from the database and its node_type re-checked, so a client
//     can never assert "this credential is a subsection" and smuggle in an illegal edge;
//   * all SQL is parameterised; multi-step writes run in ONE transaction with the audit
//     row, so a change that cannot be audited does not happen.

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "@/lib/admin/content/guard";
import { recordAuditEvent, changedFields, type AuditAction } from "@/lib/admin/content/audit";
import {
  generateUniqueSlug,
  getNodeById,
  isUniqueViolation,
  linkNodes,
  getParentProject,
} from "@/lib/admin/content/nodes";
import { isUuid } from "@/lib/admin/content/validators";
import { assertCreateParentInCredential, assertExactNodePathInCredential } from "./context";
import { readUnitType } from "@/lib/player/unitContent";
import type { AdminResult, PublicationStatus, Visibility } from "@/lib/admin/content/types";
import type {
  BuilderSection,
  BuilderSubsection,
  BuilderUnit,
  CredentialStructure,
  SectionInput,
  StructureNodeType,
  SubsectionInput,
  UnitInput,
} from "./types";
import {
  PARENT_OF,
  validateParentChildPair,
  validateSectionInput,
  validateStoredUnitMetadata,
  validateSubsectionInput,
  validateUnitPayload,
} from "./validators";

interface StructureRow {
  id: string;
  node_type: StructureNodeType;
  title: string;
  slug: string;
  publication_status: PublicationStatus;
  visibility: Visibility;
  metadata: unknown;
  position: number;
}

/** A structure node plus the parent it currently hangs under. */
export interface StructureNodeWithParent {
  id: string;
  node_type: StructureNodeType;
  title: string;
  slug: string;
  publication_status: PublicationStatus;
  visibility: Visibility;
  metadata: unknown;
  parentId: string | null;
}

/**
 * Load a structure node together with its `contains` parent, constrained to the
 * expected kind. Returns null for a malformed uuid, a soft-deleted row, or a row of
 * the wrong node_type — so an admin cannot address a credential as if it were a unit.
 */
export async function getStructureNode(
  nodeType: StructureNodeType,
  id: string,
  db: Queryable = { query },
): Promise<StructureNodeWithParent | null> {
  if (!isUuid(id)) return null;
  const rows = await db.query<StructureRow & { parent_id: string | null }>(
    `SELECT cn.id, cn.node_type, cn.title, cn.slug, cn.publication_status, cn.visibility,
            cn.metadata, 0 AS position,
            (SELECT cl.parent_id FROM content_links cl
              WHERE cl.child_id = cn.id AND cl.relation = 'contains' LIMIT 1) AS parent_id
       FROM content_nodes cn
      WHERE cn.id = $1 AND cn.node_type = $2::node_type AND cn.deleted_at IS NULL
      LIMIT 1`,
    [id, nodeType],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    node_type: row.node_type,
    title: row.title,
    slug: row.slug,
    publication_status: row.publication_status,
    visibility: row.visibility,
    metadata: row.metadata,
    parentId: row.parent_id,
  };
}

/** Children of one parent, in the SAME order the learner player uses (position, then title). */
async function childrenOf(
  parentId: string,
  childType: StructureNodeType,
  db: Queryable,
): Promise<StructureRow[]> {
  return db.query<StructureRow>(
    `SELECT cn.id, cn.node_type, cn.title, cn.slug, cn.publication_status, cn.visibility,
            cn.metadata, cl.position
       FROM content_links cl
       JOIN content_nodes cn ON cn.id = cl.child_id AND cn.deleted_at IS NULL
      WHERE cl.parent_id = $1 AND cl.relation = 'contains' AND cn.node_type = $2::node_type
      ORDER BY cl.position, cn.title`,
    [parentId, childType],
  );
}

/**
 * Units that a learner has already touched — any progress record or graded attempt.
 * This is the input to the deletion-safety rule: learner history is never destroyed.
 */
async function unitsWithLearnerHistory(
  unitIds: string[],
  db: Queryable,
): Promise<Set<string>> {
  if (unitIds.length === 0) return new Set();
  const rows = await db.query<{ node_id: string }>(
    `SELECT DISTINCT node_id FROM progress_records WHERE node_id = ANY($1::uuid[])
      UNION
     SELECT DISTINCT node_id FROM assessment_attempts WHERE node_id = ANY($1::uuid[])`,
    [unitIds],
  );
  return new Set(rows.map((r) => r.node_id));
}

/**
 * The full ordered tree for one credential.
 *
 * Deliberately shows DRAFT and HIDDEN nodes too — this is the admin's authoring view,
 * not a learner view. Learner visibility is decided by the shared VISIBLE_CTE authority
 * and is not re-implemented here.
 */
export async function listCredentialStructure(
  actorId: string | null,
  credentialId: string,
  db: Queryable = { query },
): Promise<AdminResult<CredentialStructure>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const credential = await getNodeById("credential", credentialId, db);
  if (!credential) return { ok: false, code: "not_found" };

  const project = await getParentProject(credential.id, db);

  const sectionRows = await childrenOf(credential.id, "section", db);
  const sections: BuilderSection[] = [];

  // Collect every unit id first so learner history is ONE query, not one per unit.
  const subsectionRowsBySection = new Map<string, StructureRow[]>();
  const unitRowsBySubsection = new Map<string, StructureRow[]>();
  const allUnitIds: string[] = [];

  for (const s of sectionRows) {
    const subs = await childrenOf(s.id, "subsection", db);
    subsectionRowsBySection.set(s.id, subs);
    for (const sub of subs) {
      const units = await childrenOf(sub.id, "unit", db);
      unitRowsBySubsection.set(sub.id, units);
      for (const u of units) allUnitIds.push(u.id);
    }
  }

  const withHistory = await unitsWithLearnerHistory(allUnitIds, db);

  for (const s of sectionRows) {
    const subsections: BuilderSubsection[] = (subsectionRowsBySection.get(s.id) ?? []).map((sub) => {
      const units: BuilderUnit[] = (unitRowsBySubsection.get(sub.id) ?? []).map((u) => {
        const payload = validateStoredUnitMetadata(u.metadata);
        return {
          id: u.id,
          title: u.title,
          slug: u.slug,
          publication_status: u.publication_status,
          visibility: u.visibility,
          position: u.position,
          unitType: readUnitType(u.metadata) === "unknown" ? "unknown" : readUnitType(u.metadata),
          payloadOk: payload.ok,
          payloadError: payload.ok ? null : (payload.error ?? "This unit's content is invalid."),
          hasLearnerHistory: withHistory.has(u.id),
        } as BuilderUnit;
      });
      return {
        id: sub.id,
        title: sub.title,
        slug: sub.slug,
        publication_status: sub.publication_status,
        visibility: sub.visibility,
        position: sub.position,
        units,
      };
    });

    sections.push({
      id: s.id,
      title: s.title,
      slug: s.slug,
      publication_status: s.publication_status,
      visibility: s.visibility,
      position: s.position,
      subsections,
    });
  }

  return {
    ok: true,
    value: {
      credentialId: credential.id,
      credentialTitle: credential.title,
      credentialSlug: credential.slug,
      code: credential.code,
      publication_status: credential.publication_status,
      visibility: credential.visibility,
      projectId: project?.id ?? null,
      projectTitle: project?.title ?? null,
      sections,
    },
  };
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

/** The next free sibling position under a parent (1-based, matching the seed convention). */
async function nextPosition(parentId: string, db: Queryable): Promise<number> {
  const rows = await db.query<{ next: number }>(
    `SELECT COALESCE(MAX(cl.position), 0) + 1 AS next
       FROM content_links cl
      WHERE cl.parent_id = $1 AND cl.relation = 'contains'`,
    [parentId],
  );
  return rows[0]?.next ?? 1;
}

/**
 * Insert a structure node, born PUBLISHED + VISIBLE.
 *
 * This is deliberate and it is the crux of how the builder connects to the player, so it
 * is worth being explicit. `content_nodes.visibility` DEFAULTS to 'hidden' and
 * publication_status to 'draft'. But the shared ancestor rule (VISIBLE_CTE) makes a unit
 * learner-visible only when the unit AND EVERY `contains` ANCESTOR are published+visible.
 * A section born draft+hidden would therefore be invisible to learners *forever* — even
 * after its credential was published — and the builder would silently produce content no
 * learner could ever reach.
 *
 * A Section/Subsection/Unit has no independent catalogue identity: it is never listed,
 * never linked and never addressable on its own. Its learner visibility is entirely
 * derived from its Credential. So the Credential's draft/published state stays the single
 * gate (exactly as Day 6 designed it), and the structure beneath it is born active — the
 * same state the Day 1-4 seeds create structure rows in.
 *
 * The consequence is explicit: adding a Section to an ALREADY-PUBLISHED credential makes
 * it live at once. That is the intended editing model (you are editing a live course), and
 * the admin's control for staging is `archiveStructureNode`, not a draft state. Day 6
 * Projects use the same `active_visible` reasoning.
 */
async function insertStructureNode(
  nodeType: StructureNodeType,
  slug: string,
  title: string,
  metadata: object,
  db: Queryable,
): Promise<{ id: string; slug: string; title: string }> {
  const rows = await db.query<{ id: string; slug: string; title: string }>(
    `INSERT INTO content_nodes
       (node_type, slug, title, metadata, publication_status, visibility, published_at)
     VALUES ($1::node_type, $2, $3, $4::jsonb,
             'published'::publication_status, 'visible'::visibility_status, now())
     RETURNING id, slug, title`,
    [nodeType, slug, title, JSON.stringify(metadata)],
  );
  return rows[0];
}

/**
 * Verify the parent exists, is the RIGHT KIND, and may legally contain this child.
 *
 * The parent's node_type comes from the DATABASE, never from the form. That is what makes
 * "create a unit under a programme" or "create a section under a unit" impossible rather
 * than merely discouraged. A wrong-kind parent is `invalid_link`; missing is `not_found`.
 */
async function resolveParent(
  childType: StructureNodeType,
  parentId: string,
  db: Queryable,
): Promise<AdminResult<{ id: string }>> {
  if (!isUuid(parentId)) return { ok: false, code: "not_found" };

  const rows = await db.query<{ id: string; node_type: string }>(
    `SELECT id, node_type FROM content_nodes WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [parentId],
  );
  const parent = rows[0];
  if (!parent) return { ok: false, code: "not_found" };

  const expected = PARENT_OF[childType];
  if (parent.node_type !== expected) return { ok: false, code: "invalid_link" };
  if (!validateParentChildPair(parent.node_type, childType, "contains").ok) {
    return { ok: false, code: "invalid_link" };
  }
  return { ok: true, value: { id: parent.id } };
}

/**
 * Insert a structure node under `parentId`, binding the write to the route Credential.
 *
 * Two server-side gates, both INSIDE the write transaction so neither can race the insert:
 *   1. `resolveParent` — the parent must be the right KIND (wrong kind is `invalid_link`),
 *      which is what forbids "a unit under a programme" or "a section under a unit".
 *   2. Exact-path ownership (D7-CX-001 / D7-RX-001) — `assertCreateParentInCredential` proves the
 *      parent sits on the EXACT authored path under the route Credential (the Credential itself
 *      for a Section; a Section on Credential -> Section for a Subsection; a Subsection on
 *      Credential -> Section -> Subsection for a Unit). A foreign, orphaned, multiply-parented or
 *      otherwise malformed parent is `not_found`, revealing nothing. So an admin on Credential
 *      A's builder cannot create a Subsection/Unit under Credential B — or under a structurally
 *      broken node — by posting a parent id with A's context.
 */
async function createStructureNode(
  actorId: string | null,
  credentialId: string,
  childType: StructureNodeType,
  parentId: string,
  title: string,
  metadata: object,
  auditAction: AuditAction,
  auditExtra: Record<string, string | number | boolean | null | string[]> = {},
): Promise<AdminResult<{ id: string; slug: string; title: string }>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  try {
    return await withTransaction(async (tx) => {
      // 1. Parent must be the right KIND (wrong kind -> invalid_link, preserving the hierarchy
      //    rejections). 2. Parent must sit on the EXACT authored path under the route Credential
      //    (foreign or malformed parent -> not_found). Both inside the write transaction, so no
      //    child/link is inserted under a foreign or structurally broken parent.
      const parent = await resolveParent(childType, parentId, tx);
      if (!parent.ok) return parent;

      const context = await assertCreateParentInCredential(credentialId, childType, parentId, tx);
      if (!context.ok) return context;

      const slug = await generateUniqueSlug(childType, title, {}, tx);
      const node = await insertStructureNode(childType, slug, title.trim(), metadata, tx);
      const position = await nextPosition(parentId, tx);
      await linkNodes(parentId, node.id, "contains", position, tx);

      await recordAuditEvent(
        actor.value.id,
        auditAction,
        childType,
        node.id,
        { slug: node.slug, parent_id: parentId, credential_id: credentialId, position, ...auditExtra },
        tx,
      );
      return { ok: true as const, value: node };
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, code: "slug_taken" };
    throw err;
  }
}

export async function createSection(
  actorId: string | null,
  credentialId: string,
  input: SectionInput,
): Promise<AdminResult<{ id: string; slug: string; title: string }>> {
  const validation = validateSectionInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { title: validation.error! } };
  }
  // A Section's parent is the route Credential itself.
  return createStructureNode(actorId, credentialId, "section", credentialId, input.title, {}, "section_created");
}

export async function createSubsection(
  actorId: string | null,
  credentialId: string,
  sectionId: string,
  input: SubsectionInput,
): Promise<AdminResult<{ id: string; slug: string; title: string }>> {
  const validation = validateSubsectionInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { title: validation.error! } };
  }
  return createStructureNode(actorId, credentialId, "subsection", sectionId, input.title, {}, "subsection_created");
}

export async function createUnit(
  actorId: string | null,
  credentialId: string,
  subsectionId: string,
  input: UnitInput,
): Promise<AdminResult<{ id: string; slug: string; title: string }>> {
  const payload = validateUnitPayload(input);
  if (!payload.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { unit: payload.error } };
  }
  return createStructureNode(
    actorId,
    credentialId,
    "unit",
    subsectionId,
    input.title,
    payload.metadata,
    "unit_created",
    { unit_type: payload.metadata.unit_type },
  );
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

async function updateStructureNode(
  actorId: string | null,
  credentialId: string,
  nodeType: StructureNodeType,
  id: string,
  title: string,
  metadata: object | null,
  auditAction: AuditAction,
): Promise<AdminResult<{ id: string; title: string }>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const before = await getStructureNode(nodeType, id);
  if (!before) return { ok: false, code: "not_found" };

  return withTransaction(async (tx) => {
    // Route-context gate (D7-CX-001 / D7-RX-001): the target must sit on the EXACT authored
    // path under the route Credential. Runs in the same transaction as the write.
    const context = await assertExactNodePathInCredential(credentialId, id, nodeType, tx);
    if (!context.ok) return context;

    // metadata is REPLACED for a unit (a payload edit must be able to remove a question,
    // which a shallow `||` merge could not do) and left alone when null.
    const rows = await tx.query<{ id: string; title: string }>(
      `UPDATE content_nodes
          SET title    = $3,
              metadata = CASE WHEN $4::boolean THEN $5::jsonb ELSE metadata END
        WHERE id = $1 AND node_type = $2::node_type AND deleted_at IS NULL
        RETURNING id, title`,
      [id, nodeType, title.trim(), metadata !== null, JSON.stringify(metadata ?? {})],
    );
    if (!rows[0]) return { ok: false as const, code: "not_found" as const };

    await recordAuditEvent(
      actor.value.id,
      auditAction,
      nodeType,
      id,
      {
        fields: changedFields(
          { title: before.title, metadata: before.metadata },
          { title: rows[0].title, metadata: metadata ?? before.metadata },
        ),
      },
      tx,
    );
    return { ok: true as const, value: rows[0] };
  });
}

export async function updateSection(
  actorId: string | null,
  credentialId: string,
  sectionId: string,
  input: SectionInput,
): Promise<AdminResult<{ id: string; title: string }>> {
  const validation = validateSectionInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { title: validation.error! } };
  }
  return updateStructureNode(actorId, credentialId, "section", sectionId, input.title, null, "section_updated");
}

export async function updateSubsection(
  actorId: string | null,
  credentialId: string,
  subsectionId: string,
  input: SubsectionInput,
): Promise<AdminResult<{ id: string; title: string }>> {
  const validation = validateSubsectionInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { title: validation.error! } };
  }
  return updateStructureNode(
    actorId,
    credentialId,
    "subsection",
    subsectionId,
    input.title,
    null,
    "subsection_updated",
  );
}

export async function updateUnit(
  actorId: string | null,
  credentialId: string,
  unitId: string,
  input: UnitInput,
): Promise<AdminResult<{ id: string; title: string }>> {
  const payload = validateUnitPayload(input);
  if (!payload.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { unit: payload.error } };
  }
  return updateStructureNode(
    actorId,
    credentialId,
    "unit",
    unitId,
    input.title,
    payload.metadata,
    "unit_updated",
  );
}

// ---------------------------------------------------------------------------
// Archive / delete — deletion safety
// ---------------------------------------------------------------------------

/** Every `contains` descendant of a node (used to scope the learner-history check). */
async function descendantIds(nodeId: string, db: Queryable): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `WITH RECURSIVE d(id) AS (
       SELECT $1::uuid
       UNION
       SELECT cl.child_id
         FROM d
         JOIN content_links cl ON cl.parent_id = d.id AND cl.relation = 'contains'
     )
     SELECT id FROM d`,
    [nodeId],
  );
  return rows.map((r) => r.id);
}

/**
 * Whether a structure node can be hard-deleted, i.e. whether any learner has progress or
 * a graded attempt against it or anything beneath it.
 *
 * Learner history is never destroyed and never cascade-deleted. A node that has been
 * used is ARCHIVED instead — which hides it from learners through the ordinary ancestor
 * rule while leaving enrolments, progress_records, assessment_attempts and certificates
 * exactly as they were.
 */
export async function canDeleteStructureNode(
  nodeId: string,
  db: Queryable = { query },
): Promise<{ deletable: boolean; blockedBy: number }> {
  const ids = await descendantIds(nodeId, db);
  const touched = await unitsWithLearnerHistory(ids, db);
  return { deletable: touched.size === 0, blockedBy: touched.size };
}

/**
 * ARCHIVE: publication_status -> 'archived', visibility -> 'hidden'.
 *
 * Non-destructive by construction. It writes two columns on ONE node; every descendant
 * disappears from the learner tree automatically because the shared ancestor rule fails
 * for them. Nothing is deleted, so a learner's history and any issued certificate remain
 * valid and verifiable.
 */
export async function archiveStructureNode(
  actorId: string | null,
  credentialId: string,
  nodeType: StructureNodeType,
  id: string,
): Promise<AdminResult<{ id: string }>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const node = await getStructureNode(nodeType, id);
  if (!node) return { ok: false, code: "not_found" };

  return withTransaction(async (tx) => {
    // Route-context gate (D7-CX-001 / D7-RX-001): exact authored path, inside the transaction.
    const context = await assertExactNodePathInCredential(credentialId, id, nodeType, tx);
    if (!context.ok) return context;

    const rows = await tx.query<{ id: string }>(
      `UPDATE content_nodes
          SET publication_status = 'archived'::publication_status,
              visibility         = 'hidden'::visibility_status
        WHERE id = $1 AND node_type = $2::node_type AND deleted_at IS NULL
        RETURNING id`,
      [id, nodeType],
    );
    if (!rows[0]) return { ok: false as const, code: "not_found" as const };

    await recordAuditEvent(
      actor.value.id,
      `${nodeType}_archived` as AuditAction,
      nodeType,
      id,
      { slug: node.slug, from_status: node.publication_status },
      tx,
    );
    return { ok: true as const, value: rows[0] };
  });
}

/**
 * DELETE a structure node — permitted ONLY when neither it nor any descendant carries
 * learner history. Otherwise the caller is told to archive instead (`conflict`).
 *
 * "Delete" is a SOFT delete (deleted_at) plus removal of the `contains` edges, which is
 * what every read path in the codebase already understands (`deleted_at IS NULL` is in
 * every query, and the FKs from progress/attempts/certificates are ON DELETE RESTRICT,
 * so a hard row delete could not happen even by accident). Sibling positions are
 * renormalised in the same transaction so the remaining order stays gapless.
 */
export async function deleteStructureNode(
  actorId: string | null,
  credentialId: string,
  nodeType: StructureNodeType,
  id: string,
): Promise<AdminResult<{ id: string }>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const node = await getStructureNode(nodeType, id);
  if (!node) return { ok: false, code: "not_found" };

  // D7-RX-002: the route-context/path gate runs BEFORE the learner-history preflight, so a
  // foreign or malformed target fails closed as `not_found` and never leaks a `conflict` about
  // another Credential's learner-history state. Only a target that genuinely belongs to this
  // Credential can reach the (owned) history check below.
  const context = await assertExactNodePathInCredential(credentialId, id, nodeType);
  if (!context.ok) return context;

  const safety = await canDeleteStructureNode(id);
  if (!safety.deletable) {
    return {
      ok: false,
      code: "conflict",
      fieldErrors: {
        delete:
          "This cannot be deleted because learners have already worked on it. Archive it instead — that hides it without destroying their progress.",
      },
    };
  }

  return withTransaction(async (tx) => {
    // Re-assert the exact path inside the transaction (authoritative, race-safe): a mismatch
    // performs no soft-delete and no audit.
    const txContext = await assertExactNodePathInCredential(credentialId, id, nodeType, tx);
    if (!txContext.ok) return txContext;

    const ids = await descendantIds(id, tx);
    const parentId = node.parentId;

    // Re-check learner history INSIDE the transaction, not just in the pre-flight above.
    // The pre-flight gives the caller a friendly message, but a learner attempt could land
    // between that check and this delete. Re-checking here — against the same `ids` we are
    // about to soft-delete — closes that window: if any descendant gained progress or an
    // attempt in the meantime, the whole transaction rolls back and nothing is deleted.
    // (Even without this, learner rows survive via ON DELETE RESTRICT; this simply refuses
    // to soft-delete a unit the moment it stops being safe to.)
    const touchedNow = await unitsWithLearnerHistory(ids, tx);
    if (touchedNow.size > 0) {
      return {
        ok: false as const,
        code: "conflict" as const,
        fieldErrors: {
          delete:
            "This cannot be deleted because learners have already worked on it. Archive it instead — that hides it without destroying their progress.",
        },
      };
    }

    // Soft-delete the node and everything under it.
    await tx.query(
      `UPDATE content_nodes SET deleted_at = now() WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [ids],
    );
    // Drop the structural edges so the tree no longer walks into it.
    await tx.query(
      `DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`,
      [ids],
    );

    if (parentId) await normalisePositionsIn(parentId, tx);

    await recordAuditEvent(
      actor.value.id,
      `${nodeType}_deleted` as AuditAction,
      nodeType,
      id,
      { slug: node.slug, descendants: ids.length - 1 },
      tx,
    );
    return { ok: true as const, value: { id } };
  });
}

/**
 * Rewrite a parent's child positions to a gapless 1..N in their current order.
 *
 * There is no UNIQUE (parent_id, position) index — duplicate positions are legal in the
 * schema and are silently resolved by the `child.title` tiebreak, which makes ordering
 * look non-deterministic. Normalising after every structural change is what keeps the
 * admin tree and the learner player in exact agreement.
 */
export async function normalisePositionsIn(parentId: string, db: Queryable): Promise<void> {
  await db.query(
    `WITH ordered AS (
       SELECT cl.id,
              row_number() OVER (ORDER BY cl.position, cn.title) AS rn
         FROM content_links cl
         JOIN content_nodes cn ON cn.id = cl.child_id AND cn.deleted_at IS NULL
        WHERE cl.parent_id = $1 AND cl.relation = 'contains'
     )
     UPDATE content_links cl
        SET position = ordered.rn
       FROM ordered
      WHERE cl.id = ordered.id AND cl.position <> ordered.rn`,
    [parentId],
  );
}
