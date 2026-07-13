// Admin Micro Programme services (Step 5 / Step 8).
//
// A Micro Programme is a content_nodes row with node_type='programme'. Its
// membership is content_links(relation='includes') -> credential, which is
// exactly the relation the learner fan-out (lib/content/visibility.ts
// getEligibleProgrammeCredentialIds) and the catalogue already read.
//
// This module is where the Day 3 Codex follow-up is discharged: content-link
// creation now goes through lib/content/validators.ts on the PRODUCTION write
// path, so an illegal edge (programme -> anything-but-credential), a self edge or
// a cycle is rejected before it can reach the database.
//
// Publishing a programme deliberately does NOT publish its credentials (Step 8).

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { edgeWouldCycle, validateHierarchyEdge } from "@/lib/content/validators";
import { requireAdminActor } from "./guard";
import { recordAuditEvent, changedFields } from "./audit";
import {
  deleteAllLinks,
  generateUniqueSlug,
  getAncestorIds,
  getLinkedChildIds,
  getNodeById,
  getNodesByIds,
  insertNode,
  isUniqueViolation,
  linkNodes,
  listNodesByType,
  updateNodeFields,
} from "./nodes";
import { isUuid, validateProgrammeInput } from "./validators";
import type {
  AdminNode,
  AdminProgrammeDetail,
  AdminResult,
  ProgrammeInput,
  PublicationStatus,
} from "./types";

export interface ProgrammeFilters {
  status?: PublicationStatus;
}

export async function listAdminProgrammes(
  actorId: string | null,
  filters: ProgrammeFilters = {},
  db: Queryable = { query },
): Promise<AdminResult<AdminNode[]>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  let nodes = await listNodesByType("programme", db);
  if (filters.status) nodes = nodes.filter((n) => n.publication_status === filters.status);
  return { ok: true, value: nodes };
}

export async function getAdminProgramme(
  actorId: string | null,
  id: string,
  db: Queryable = { query },
): Promise<AdminResult<AdminProgrammeDetail>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const node = await getNodeById("programme", id, db);
  if (!node) return { ok: false, code: "not_found" };

  // Ordered by content_links.position — the same order the learner page shows.
  const childIds = await getLinkedChildIds(node.id, "includes", db);
  const credentials: AdminProgrammeDetail["credentials"] = [];
  for (const childId of childIds) {
    const child = await getNodeById("credential", childId, db);
    if (child) {
      credentials.push({
        id: child.id,
        title: child.title,
        code: child.code,
        publication_status: child.publication_status,
        visibility: child.visibility,
      });
    }
  }
  return { ok: true, value: { ...node, credentials } };
}

export async function createProgramme(
  actorId: string | null,
  input: ProgrammeInput,
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const validation = validateProgrammeInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: validation.errors };
  }

  // Normalise the requested links BEFORE opening the transaction (pure checks only).
  const requested = input.credentialIds ?? [];
  if (requested.some((id) => !isUuid(id))) {
    return {
      ok: false,
      code: "invalid_input",
      fieldErrors: { credentialIds: "One or more selected Micro Credentials are invalid." },
    };
  }

  try {
    // ONE transaction for the whole create: node + links + audit. If any step
    // fails — including an invalid initial link — everything rolls back and NO
    // programme row, NO links and NO programme_created audit event survive.
    // (Codex D6-CX-002: the previous version created and audited the programme in
    // one transaction and linked afterwards, so a bad link left an orphan draft.)
    const created = await withTransaction(async (tx) => {
      const slug = await generateUniqueSlug("programme", input.slug || input.title, {}, tx);
      const node = await insertNode(
        {
          nodeType: "programme",
          slug,
          title: input.title.trim(),
          code: input.code?.trim() || null,
          organisation: input.organisation.trim(),
          summary: input.summary.trim(),
          // Programmes are always born draft+hidden (Step 4). Unchanged.
        },
        tx,
      );

      await recordAuditEvent(
        actor.value.id,
        "programme_created",
        "programme",
        node.id,
        { slug: node.slug, publication_status: node.publication_status }, // always 'draft'
        tx,
      );

      if (requested.length > 0) {
        // Throws RollbackSignal on an invalid link, which aborts this transaction.
        await applyProgrammeCredentialsInTransaction(actor.value.id, node, requested, tx);
      }

      return node;
    });

    return { ok: true, value: created };
  } catch (err) {
    if (err instanceof RollbackSignal) return err.result; // safe error; nothing was committed
    if (isUniqueViolation(err)) return { ok: false, code: "slug_taken" };
    throw err;
  }
}

export async function updateProgramme(
  actorId: string | null,
  id: string,
  input: ProgrammeInput,
): Promise<AdminResult<AdminNode>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const validation = validateProgrammeInput(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: validation.errors };
  }

  const existing = await getNodeById("programme", id);
  if (!existing) return { ok: false, code: "not_found" };

  const requested = input.credentialIds;
  if (requested && requested.some((cid) => !isUuid(cid))) {
    return {
      ok: false,
      code: "invalid_input",
      fieldErrors: { credentialIds: "One or more selected Micro Credentials are invalid." },
    };
  }

  try {
    // ONE transaction for the field update, the link replacement and both audit
    // events — so an invalid link cannot leave the field edit committed while the
    // membership change is rejected. (Previously this called the exported
    // setProgrammeCredentials afterwards: a second transaction, a second
    // requireAdmin, and a window for a partial update. Same class as D6-CX-002.)
    const updated = await withTransaction(async (tx) => {
      const slug = input.slug
        ? await generateUniqueSlug("programme", input.slug, { excludeId: id }, tx)
        : existing.slug;

      const node = await updateNodeFields(
        "programme",
        id,
        {
          slug,
          title: input.title.trim(),
          code: input.code?.trim() || null,
          organisation: input.organisation.trim(),
          summary: input.summary.trim(),
        },
        tx,
      );
      if (!node) throw new RollbackSignal({ ok: false, code: "not_found" });

      await recordAuditEvent(
        actor.value.id,
        "programme_updated",
        "programme",
        id,
        {
          fields: changedFields(
            {
              title: existing.title,
              slug: existing.slug,
              code: existing.code,
              organisation: existing.organisation,
              summary: existing.summary,
            },
            {
              title: node.title,
              slug: node.slug,
              code: node.code,
              organisation: node.organisation,
              summary: node.summary,
            },
          ),
        },
        tx,
      );

      if (requested) {
        await applyProgrammeCredentialsInTransaction(actor.value.id, node, requested, tx);
      }
      return node;
    });

    return { ok: true, value: updated };
  } catch (err) {
    if (err instanceof RollbackSignal) return err.result;
    if (isUniqueViolation(err)) return { ok: false, code: "slug_taken" };
    throw err;
  }
}

/**
 * Replace a programme's credential membership with exactly `credentialIdsInOrder`.
 *
 * This is a COMPLETE ATOMIC REPLACEMENT, not a set of best-effort inserts. Every
 * step below happens inside ONE transaction, so a partial membership can never be
 * observed and a failure anywhere leaves the previous membership untouched:
 *
 *   1. re-load the parent from the DB and confirm it is a programme;
 *   2. normalise + de-duplicate the submitted ids (preserving the admin's order);
 *   3. load ALL children from the DB in one query — validation is done against
 *      trusted database rows, never against anything the client asserted;
 *   4. reject missing, soft-deleted, or non-credential children;
 *   5. re-validate each edge through the shared hierarchy validator, and refuse
 *      self edges / cycles;
 *   6. DELETE every existing `includes` edge, then re-INSERT in order — this is
 *      what removes stale links, which an upsert alone would silently keep;
 *   7. write contiguous positions 0..n-1 matching the submitted order (no gaps);
 *   8. the UNIQUE(parent_id, child_id, relation) index remains the final backstop;
 *   9. record the audit event on the SAME transaction, so links and audit commit
 *      or roll back together.
 *
 * Nothing is written until all validation has passed.
 *
 * Linking does NOT publish anything. A draft credential may be linked; the learner
 * fan-out simply skips it until it is published, visible and ancestor-visible.
 */
export async function setProgrammeCredentials(
  actorId: string | null,
  programmeId: string,
  credentialIdsInOrder: string[],
): Promise<AdminResult<{ linked: string[] }>> {
  // Read-only authorization first: an unauthorized call must have zero DB,
  // storage and audit side effects, so it never reaches the transaction.
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  if (!isUuid(programmeId)) return { ok: false, code: "not_found" };
  if (credentialIdsInOrder.some((id) => !isUuid(id))) {
    return {
      ok: false,
      code: "invalid_input",
      fieldErrors: { credentialIds: "One or more selected Micro Credentials are invalid." },
    };
  }

  try {
    return await withTransaction(async (tx) => {
      const programme = await getNodeById("programme", programmeId, tx);
      if (!programme) throw new RollbackSignal({ ok: false, code: "not_found" });

      const linked = await applyProgrammeCredentialsInTransaction(
        actor.value.id,
        programme,
        credentialIdsInOrder,
        tx,
      );
      return { ok: true as const, value: { linked } };
    });
  } catch (err) {
    if (err instanceof RollbackSignal) return err.result;
    throw err;
  }
}

/**
 * Carries a safe failure result OUT of a transaction while forcing it to ROLL BACK.
 *
 * This exists because `withTransaction` commits whatever the callback returns —
 * so returning `{ ok: false }` from inside would COMMIT the partial work. Only a
 * thrown error rolls back. This is exactly the mistake behind Codex D6-CX-002.
 */
class RollbackSignal extends Error {
  readonly result: AdminResult<never>;
  constructor(result: AdminResult<never>) {
    super("rollback");
    this.name = "RollbackSignal";
    this.result = result;
  }
}

/**
 * Validate and atomically replace a programme's credential membership, INSIDE the
 * caller's transaction. Shared by createProgramme (initial links) and
 * setProgrammeCredentials (edit-time replacement), so both paths are identical
 * and neither can drift.
 *
 * The caller must already have authorized the actor — `actorUserId` is trusted
 * here and is NOT re-derived (no repeated requireAdmin inside one mutation), and
 * `programme` is a row already loaded from the database inside this transaction.
 *
 * Guarantees:
 *   - children are loaded from the DB and validated as TRUSTED rows (never from
 *     anything the client asserted): missing, soft-deleted and non-credential
 *     children are rejected;
 *   - the shared hierarchy validator gates every edge; self edges and cycles are
 *     refused;
 *   - duplicates collapse to first occurrence, preserving the admin's order;
 *   - membership is REPLACED (delete-all + re-insert), so stale links are removed;
 *   - positions are contiguous 0..n-1 — no gaps;
 *   - the audit event is written on the SAME transaction.
 *
 * Throws RollbackSignal on any validation failure, aborting the whole enclosing
 * transaction — so a failed link can never leave a partially-written programme.
 */
async function applyProgrammeCredentialsInTransaction(
  actorUserId: string,
  programme: AdminNode,
  credentialIdsInOrder: string[],
  tx: Queryable,
): Promise<string[]> {
  // De-duplicate deterministically, preserving first-occurrence order, so
  // positions stay contiguous and a repeated id cannot open a gap.
  const desired = [...new Set(credentialIdsInOrder)];

  // Load every child from the database in one query.
  const children = await getNodesByIds(desired, tx);
  const byId = new Map(children.map((c) => [c.id, c]));

  // Validate everything BEFORE any write.
  const ancestors = await getAncestorIds(programme.id, tx);
  for (const credentialId of desired) {
    const child = byId.get(credentialId);
    if (!child) throw new RollbackSignal({ ok: false, code: "invalid_link" }); // missing or soft-deleted

    const edge = validateHierarchyEdge(programme.node_type, child.node_type, "includes");
    if (!edge.ok) throw new RollbackSignal({ ok: false, code: "invalid_link" }); // e.g. a project or unit

    if (edgeWouldCycle(programme.id, child.id, ancestors)) {
      throw new RollbackSignal({ ok: false, code: "invalid_link" });
    }
  }

  // Atomic replace with contiguous positions.
  await deleteAllLinks(programme.id, "includes", tx);
  for (let i = 0; i < desired.length; i++) {
    await linkNodes(programme.id, desired[i], "includes", i, tx);
  }

  await recordAuditEvent(
    actorUserId,
    "programme_credentials_linked",
    "programme",
    programme.id,
    { credential_ids: desired, count: desired.length },
    tx,
  );

  return desired;
}
