// Day 7 — authoritative builder-route context enforcement (Codex D7-CX-001, D7-RX-001).
//
// THE THREAT: the builder route is /admin/credentials/<credentialId>/builder, and every
// mutating form carries that credentialId as a hidden field plus a target node/parent id.
// Both are attacker-controlled. Without binding them, an admin acting from Credential A's
// builder could POST Credential A's context together with a node id belonging to Credential
// B and mutate B's tree — a cross-Credential context/IDOR defect. Being an admin does not
// make a mismatched context valid.
//
// WHY "NEAREST OWNING CREDENTIAL" WAS NOT ENOUGH (D7-RX-001): the first remediation walked
// `contains` edges up to the first Credential it could reach (`ORDER BY depth LIMIT 1`). That
// proves a Credential is *reachable*, not that the node sits on the ONE exact authored path
// Credential -> Section -> Subsection -> Unit. A malformed/pre-existing row — a direct
// `credential -> unit` edge, a Section with two Credential parents, a Unit with two Subsection
// parents, a valid path plus a rogue shortcut — could pass and be mutated.
//
// THE FIX: prove the EXACT kind-specific path. At every authored level the node must have
// EXACTLY ONE structural (`contains`) parent, of exactly the required kind, up to the route
// Credential. Zero parents (orphan) or two-plus (ambiguous / multi-parent / rogue extra edge)
// fail CLOSED — never "pick one". The walk is a bounded fixed-depth loop (max 3 steps:
// Credential -> Section -> Subsection -> Unit), so it cannot recurse or hang on a cycle, and it
// never uses LIMIT/MIN/MAX/DISTINCT-ON to disambiguate. Everything is read from
// content_nodes/content_links (the one authoritative model) and takes an explicit `db`, so
// callers run it INSIDE the mutation transaction, closing any check-then-write race. Failure is
// always `not_found`, revealing nothing about another Credential.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { isUuid } from "@/lib/admin/content/validators";
import type { AdminResult } from "@/lib/admin/content/types";
import type { NodeType } from "@/lib/db/content";
import type { StructureNodeType } from "./types";

/**
 * The exact sequence of `contains`-parent kinds each structure kind must have, walking UP from
 * the node to the Credential. The final element is always `credential`. There is one entry per
 * upward step, so the loop length is fixed and small.
 */
const PARENT_KIND_CHAIN: Readonly<Record<StructureNodeType, readonly NodeType[]>> = {
  section: ["credential"],
  subsection: ["section", "credential"],
  unit: ["subsection", "section", "credential"],
};

/**
 * The DISTINCT structural (`contains`) parents of a node, with their kinds. Soft-deleted
 * parents are excluded. DISTINCT guards against any accidental duplicate edge; the caller
 * asserts the COUNT, so genuine multiple parents are visible and fail closed.
 */
async function containsParents(
  nodeId: string,
  db: Queryable,
): Promise<Array<{ id: string; node_type: string }>> {
  return db.query<{ id: string; node_type: string }>(
    `SELECT DISTINCT cl.parent_id AS id, p.node_type
       FROM content_links cl
       JOIN content_nodes p ON p.id = cl.parent_id AND p.deleted_at IS NULL
      WHERE cl.child_id = $1 AND cl.relation = 'contains'`,
    [nodeId],
  );
}

/**
 * Prove `nodeId` sits on the EXACT authored path for `expectedKind`, rooted at `credentialId`:
 *   Section    : Credential -> Section
 *   Subsection : Credential -> Section -> Subsection
 *   Unit       : Credential -> Section -> Subsection -> Unit
 *
 * Rejects (as `not_found`, before any mutation): a missing/soft-deleted node; a wrong-kind
 * target; an orphan (no structural parent); MULTIPLE structural parents at any level; a
 * wrong-kind intermediate (e.g. a Programme in the path); a shortcut (credential -> unit,
 * section -> unit); a foreign Credential; a valid path carrying an extra rogue structural
 * parent; and cycles (the loop is bounded to the fixed depth and requires the exact kind at
 * each step, so a cycle simply never produces a valid path and cannot hang).
 *
 * NB: this validates only the authored path BELOW the Credential. The Credential's own
 * relationships (e.g. a legitimate Project -> Credential `contains` edge from the Day 1 model)
 * are intentionally NOT constrained.
 */
export async function assertExactNodePathInCredential(
  credentialId: string,
  nodeId: string,
  expectedKind: StructureNodeType,
  db: Queryable = { query },
): Promise<AdminResult<{ credentialId: string }>> {
  if (!isUuid(credentialId) || !isUuid(nodeId)) return { ok: false, code: "not_found" };

  const node = await db.query<{ node_type: string }>(
    `SELECT node_type FROM content_nodes WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [nodeId],
  );
  if (node[0]?.node_type !== expectedKind) return { ok: false, code: "not_found" };

  let currentId = nodeId;
  for (const requiredParentKind of PARENT_KIND_CHAIN[expectedKind]) {
    const parents = await containsParents(currentId, db);
    // Exactly one structural parent: 0 = orphan, >1 = ambiguous / rogue extra edge.
    if (parents.length !== 1) return { ok: false, code: "not_found" };
    const parent = parents[0];
    if (parent.node_type !== requiredParentKind) return { ok: false, code: "not_found" };
    if (requiredParentKind === "credential") {
      if (parent.id !== credentialId) return { ok: false, code: "not_found" };
      return { ok: true, value: { credentialId } };
    }
    currentId = parent.id;
  }
  // Unreachable in practice — the chain always ends at 'credential' and returns above.
  return { ok: false, code: "not_found" };
}

/**
 * Validate the PROPOSED PARENT of a create, so a new child is never inserted under a foreign
 * or malformed parent.
 *   - Section: the parent is the route Credential itself — it must be exactly `credentialId`
 *     and a live Credential.
 *   - Subsection: the parent must be a Section on the exact path Credential -> Section.
 *   - Unit: the parent must be a Subsection on the exact path Credential -> Section -> Subsection.
 *
 * Wrong PARENT KIND is caught earlier by the caller's `resolveParent` (which returns
 * `invalid_link`); this function returns `not_found` for a foreign or structurally malformed
 * parent.
 */
export async function assertCreateParentInCredential(
  credentialId: string,
  childType: StructureNodeType,
  parentId: string,
  db: Queryable = { query },
): Promise<AdminResult<{ credentialId: string }>> {
  if (childType === "section") {
    if (!isUuid(credentialId) || parentId !== credentialId) return { ok: false, code: "not_found" };
    const cred = await db.query<{ one: number }>(
      `SELECT 1 AS one FROM content_nodes
        WHERE id = $1 AND node_type = 'credential' AND deleted_at IS NULL LIMIT 1`,
      [credentialId],
    );
    return cred.length === 1
      ? { ok: true, value: { credentialId } }
      : { ok: false, code: "not_found" };
  }
  const parentKind: StructureNodeType = childType === "subsection" ? "section" : "subsection";
  return assertExactNodePathInCredential(credentialId, parentId, parentKind, db);
}
