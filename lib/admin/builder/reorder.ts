// Day 7 native builder — reorder.
//
// Ordering lives in content_links.position, which is what the learner player orders by
// (`ORDER BY cl.position, child.title`). Reordering therefore changes the learner's view
// immediately and needs no cache invalidation beyond the ordinary revalidate.
//
// WHY THIS IS MORE CAREFUL THAN IT LOOKS:
//
//   The schema has NO unique constraint on (parent_id, position). Duplicate positions are
//   legal and are silently resolved by the `child.title` tiebreak — so a naive "swap two
//   positions" that half-applied, or two admins reordering at once, would produce an order
//   that looks stable in one query and different in the next. Every operation here
//   therefore (a) takes a row lock on the parent's link rows, (b) recomputes the whole
//   sibling order, and (c) rewrites it as a gapless 1..N. The result is deterministic
//   regardless of what the positions looked like beforehand.
//
// NEVER TOUCHES LEARNER DATA. Reorder writes content_links.position and nothing else:
// progress_records, assessment_attempts, enrollments and certificates are not in any
// statement in this file.

import { withTransaction, type Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "@/lib/admin/content/guard";
import { recordAuditEvent, type AuditAction } from "@/lib/admin/content/audit";
import { isUuid } from "@/lib/admin/content/validators";
import { assertCreateParentInCredential, assertExactNodePathInCredential } from "./context";
import type { AdminResult } from "@/lib/admin/content/types";
import type { MoveDirection, StructureNodeType } from "./types";
import { PARENT_OF, validateParentChildPair } from "./validators";

const REORDER_ACTION: Readonly<Record<StructureNodeType, AuditAction>> = {
  section: "sections_reordered",
  subsection: "subsections_reordered",
  unit: "units_reordered",
};

interface SiblingRow {
  link_id: string;
  child_id: string;
  position: number;
  title: string;
}

/**
 * Lock and load the ordered siblings of one parent.
 *
 * `FOR UPDATE OF cl` serialises concurrent reorders of the SAME parent: the second
 * transaction blocks until the first commits, then re-reads the already-updated order.
 * Without it, two simultaneous swaps could interleave and lose one of the moves.
 */
async function lockSiblings(
  parentId: string,
  childType: StructureNodeType,
  tx: Queryable,
): Promise<SiblingRow[]> {
  return tx.query<SiblingRow>(
    `SELECT cl.id AS link_id, cl.child_id, cl.position, cn.title
       FROM content_links cl
       JOIN content_nodes cn ON cn.id = cl.child_id AND cn.deleted_at IS NULL
      WHERE cl.parent_id = $1 AND cl.relation = 'contains' AND cn.node_type = $2::node_type
      ORDER BY cl.position, cn.title
      FOR UPDATE OF cl`,
    [parentId, childType],
  );
}

/** Write a final gapless 1..N order. One statement, inside the caller's transaction. */
async function writeOrder(orderedLinkIds: string[], tx: Queryable): Promise<void> {
  if (orderedLinkIds.length === 0) return;
  await tx.query(
    `UPDATE content_links cl
        SET position = ord.rn
       FROM (SELECT id, row_number() OVER () AS rn
               FROM unnest($1::uuid[]) AS id) AS ord
      WHERE cl.id = ord.id AND cl.position <> ord.rn`,
    [orderedLinkIds],
  );
}

/**
 * Confirm the parent really is the right kind for these children. The parent's node_type
 * is read from the DATABASE — a client cannot claim "this unit's parent is a credential"
 * and reorder units into a credential's sibling list.
 */
async function assertParentKind(
  parentId: string,
  childType: StructureNodeType,
  tx: Queryable,
): Promise<AdminResult<true>> {
  if (!isUuid(parentId)) return { ok: false, code: "not_found" };

  const rows = await tx.query<{ node_type: string }>(
    `SELECT node_type FROM content_nodes WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [parentId],
  );
  const parent = rows[0];
  if (!parent) return { ok: false, code: "not_found" };
  if (parent.node_type !== PARENT_OF[childType]) return { ok: false, code: "invalid_link" };
  if (!validateParentChildPair(parent.node_type, childType, "contains").ok) {
    return { ok: false, code: "invalid_link" };
  }
  return { ok: true, value: true };
}

/**
 * Move ONE node one step up or down among its siblings.
 *
 * This is the intentional single-step swap the UI drives with Up/Down buttons, so it does
 * not require the caller to supply the full sibling list. It is still strictly
 * sibling-scoped: the node is located within its OWN parent's ordered children, and a
 * move at either end is a successful no-op rather than an error.
 */
export async function moveStructureNode(
  actorId: string | null,
  credentialId: string,
  nodeType: StructureNodeType,
  nodeId: string,
  direction: MoveDirection,
): Promise<AdminResult<{ parentId: string }>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;
  if (!isUuid(nodeId)) return { ok: false, code: "not_found" };
  if (direction !== "up" && direction !== "down") return { ok: false, code: "invalid_input" };

  return withTransaction(async (tx) => {
    // Route-context gate (D7-CX-001 / D7-RX-001): the node being moved must sit on the EXACT
    // authored path under the route Credential. A malformed/multi-parent node fails closed, so
    // it can never be reordered. Because the node is verified, so is its parent and siblings.
    const context = await assertExactNodePathInCredential(credentialId, nodeId, nodeType, tx);
    if (!context.ok) return context;

    // The node's parent comes from the database, never from the form.
    const parentRows = await tx.query<{ parent_id: string }>(
      `SELECT cl.parent_id
         FROM content_links cl
         JOIN content_nodes cn ON cn.id = cl.child_id AND cn.deleted_at IS NULL
        WHERE cl.child_id = $1 AND cl.relation = 'contains'
          AND cn.node_type = $2::node_type
        LIMIT 1`,
      [nodeId, nodeType],
    );
    const parentId = parentRows[0]?.parent_id;
    if (!parentId) return { ok: false as const, code: "not_found" as const };

    const kind = await assertParentKind(parentId, nodeType, tx);
    if (!kind.ok) return kind;

    const siblings = await lockSiblings(parentId, nodeType, tx);
    const index = siblings.findIndex((s) => s.child_id === nodeId);
    if (index === -1) return { ok: false as const, code: "not_found" as const };

    const target = direction === "up" ? index - 1 : index + 1;
    // Already at the boundary: normalise anyway so the stored order is gapless, and
    // report success — nudging the first item up is not an error, it just does nothing.
    if (target < 0 || target >= siblings.length) {
      await writeOrder(siblings.map((s) => s.link_id), tx);
      return { ok: true as const, value: { parentId } };
    }

    const reordered = [...siblings];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    await writeOrder(reordered.map((s) => s.link_id), tx);

    await recordAuditEvent(
      actor.value.id,
      REORDER_ACTION[nodeType],
      nodeType,
      nodeId,
      { parent_id: parentId, direction, from_index: index + 1, to_index: target + 1 },
      tx,
    );
    return { ok: true as const, value: { parentId } };
  });
}

/**
 * Reorder ALL of a parent's children to an explicit order.
 *
 * Stricter than the Up/Down swap by design — the caller is asserting a complete order, so
 * the supplied set must be EXACTLY the parent's current children:
 *
 *   * a duplicate id is rejected;
 *   * a foreign id (belonging to another parent, or not a sibling at all) is rejected —
 *     this is what makes cross-parent movement impossible;
 *   * an omitted sibling is rejected, because silently appending the missing ones would
 *     invent an order the admin never asked for.
 */
export async function reorderChildren(
  actorId: string | null,
  credentialId: string,
  parentId: string,
  childType: StructureNodeType,
  orderedIds: string[],
): Promise<AdminResult<{ parentId: string; order: string[] }>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;
  if (!isUuid(parentId)) return { ok: false, code: "not_found" };
  if (orderedIds.some((id) => !isUuid(id))) return { ok: false, code: "invalid_input" };

  const unique = new Set(orderedIds);
  if (unique.size !== orderedIds.length) {
    return {
      ok: false,
      code: "invalid_input",
      fieldErrors: { order: "The same item was listed more than once." },
    };
  }

  return withTransaction(async (tx) => {
    // 1. Kind first (a wrong-kind parent is `invalid_link`). 2. The parent must sit on the
    //    EXACT authored path under the route Credential (foreign/malformed parent -> not_found).
    //    Reordering B's Section list from A's context therefore fails before any position write.
    const kind = await assertParentKind(parentId, childType, tx);
    if (!kind.ok) return kind;

    const parentContext = await assertCreateParentInCredential(credentialId, childType, parentId, tx);
    if (!parentContext.ok) return parentContext;

    const siblings = await lockSiblings(parentId, childType, tx);
    const siblingIds = new Set(siblings.map((s) => s.child_id));

    if (orderedIds.length !== siblings.length || !orderedIds.every((id) => siblingIds.has(id))) {
      // Covers all three failures at once: a foreign id is not in siblingIds; an omitted
      // sibling makes the lengths differ; a cross-parent id is by definition foreign.
      return {
        ok: false as const,
        code: "invalid_input" as const,
        fieldErrors: { order: "The new order must list exactly the items of this parent, once each." },
      };
    }

    // Every reordered child must itself sit on the EXACT authored path (D7-RX-001): this
    // rejects a sibling that carries a rogue SECOND structural parent even though it is a
    // legitimate child of `parentId`. A valid path plus an extra rogue edge fails closed.
    for (const id of orderedIds) {
      const childContext = await assertExactNodePathInCredential(credentialId, id, childType, tx);
      if (!childContext.ok) return childContext;
    }

    const byChildId = new Map(siblings.map((s) => [s.child_id, s]));
    const orderedLinkIds = orderedIds.map((id) => byChildId.get(id)!.link_id);
    await writeOrder(orderedLinkIds, tx);

    await recordAuditEvent(
      actor.value.id,
      REORDER_ACTION[childType],
      childType,
      parentId,
      { parent_id: parentId, count: orderedIds.length },
      tx,
    );
    return { ok: true as const, value: { parentId, order: orderedIds } };
  });
}

// Named helpers the specification asks for by name. Each threads the route Credential so the
// context gate applies whichever entry point a caller uses.
export const moveSectionUp = (actorId: string | null, credentialId: string, id: string) =>
  moveStructureNode(actorId, credentialId, "section", id, "up");
export const moveSectionDown = (actorId: string | null, credentialId: string, id: string) =>
  moveStructureNode(actorId, credentialId, "section", id, "down");
export const moveSubsectionUp = (actorId: string | null, credentialId: string, id: string) =>
  moveStructureNode(actorId, credentialId, "subsection", id, "up");
export const moveSubsectionDown = (actorId: string | null, credentialId: string, id: string) =>
  moveStructureNode(actorId, credentialId, "subsection", id, "down");
export const moveUnitUp = (actorId: string | null, credentialId: string, id: string) =>
  moveStructureNode(actorId, credentialId, "unit", id, "up");
export const moveUnitDown = (actorId: string | null, credentialId: string, id: string) =>
  moveStructureNode(actorId, credentialId, "unit", id, "down");

// For a Section reorder the parent IS the Credential; for deeper levels the caller passes the
// owning Credential alongside the direct parent.
export const reorderSections = (actorId: string | null, credentialId: string, ids: string[]) =>
  reorderChildren(actorId, credentialId, credentialId, "section", ids);
export const reorderSubsections = (
  actorId: string | null,
  credentialId: string,
  sectionId: string,
  ids: string[],
) => reorderChildren(actorId, credentialId, sectionId, "subsection", ids);
export const reorderUnits = (
  actorId: string | null,
  credentialId: string,
  subsectionId: string,
  ids: string[],
) => reorderChildren(actorId, credentialId, subsectionId, "unit", ids);
