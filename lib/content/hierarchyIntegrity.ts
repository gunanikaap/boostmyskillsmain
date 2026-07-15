// Canonical structural hierarchy authority (Codex D7-RR2-001).
//
// ONE server-side source of truth for the exact authored path
//   Credential -> Section -> Subsection -> Unit
// shared by EVERY consumer that must not accept a malformed/ambiguous graph:
//   * builder mutations (create/update/archive/delete/move/reorder) — via
//     lib/admin/builder/context.ts, which re-exports from here;
//   * publish readiness + the publish action;
//   * learner direct unit authorization (getUnitForLearner, submitMcqAttempt);
//   * the learner player tree (ambiguous-node pruning);
//   * certificate eligibility (required-MCQ-unit scoping).
//
// Before this module existed, publish readiness walked only expected child kinds (so a
// direct `Credential -> Unit` rogue edge was never visited) and learner reads resolved the
// NEAREST credential ancestor with `ORDER BY depth LIMIT 1` (so a depth-1 rogue edge, and
// either arm of a two-full-path unit, were accepted). Both are replaced by the exact-path
// invariant here: at every authored level a node must have EXACTLY ONE structural (`contains`)
// parent, of exactly the required kind, up to the route Credential. Zero (orphan) or two-plus
// (ambiguous / rogue extra edge / second full path) fail CLOSED — never a nearest-owner pick.
// No LIMIT/MIN/MAX/DISTINCT ON/ordering is used to choose one owner from an ambiguous graph.
// Walks are bounded to the fixed authored depth, so cycles cannot hang and never yield a path.
//
// All SQL is parameterized; the module takes an explicit `db` so callers run it inside their
// own transaction. It imports no client/browser code and never returns server-held MCQ answers.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import type { NodeType } from "@/lib/db/content";
import type { AdminResult } from "@/lib/admin/content/types";

/** The three authored structural kinds below a Credential. */
export type StructureKind = "section" | "subsection" | "unit";

/** Max authored depth Credential(0) -> Section(1) -> Subsection(2) -> Unit(3); a cap for walks. */
const MAX_STRUCTURAL_DEPTH = 3;

/**
 * The exact `contains`-parent kind sequence each structural kind must have, from the node up
 * to the Credential (final element always `credential`). One entry per upward step.
 */
const PARENT_KIND_CHAIN: Readonly<Record<StructureKind, readonly NodeType[]>> = {
  section: ["credential"],
  subsection: ["section", "credential"],
  unit: ["subsection", "section", "credential"],
};

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/**
 * DISTINCT structural (`contains`) parents of a node, with kinds. Soft-deleted parents are
 * excluded. `content_links_edge_uidx (parent_id, child_id, relation)` already prevents
 * duplicate identical edges; DISTINCT is belt-and-braces, and the caller asserts the COUNT so
 * genuine multiple parents remain visible and fail closed.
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

/** Machine-readable outcome of the exact-path check. */
export type HierarchyPathReason =
  | "ok"
  | "malformed_uuid"
  | "not_found"
  | "wrong_kind"
  | "orphan"
  | "ambiguous_parent"
  | "invalid_parent_child"
  | "foreign_credential";

/**
 * Classify whether `nodeId` sits on the EXACT authored path for `expectedKind`, rooted at
 * `credentialId`. Returns a precise reason (used by the readiness report); the assert-style
 * wrappers below collapse every non-`ok` reason to a safe `not_found`.
 *
 * The walk requires, at each step: exactly one `contains` parent, of exactly the required
 * kind, and — at the top — that credential equals `credentialId`. Bounded to the fixed depth,
 * so a cyclic graph terminates without hanging and never produces a valid path.
 */
export async function classifyExactNodePath(
  credentialId: string,
  nodeId: string,
  expectedKind: StructureKind,
  db: Queryable = { query },
): Promise<HierarchyPathReason> {
  if (!isUuid(credentialId) || !isUuid(nodeId)) return "malformed_uuid";

  const node = await db.query<{ node_type: string }>(
    `SELECT node_type FROM content_nodes WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [nodeId],
  );
  if (!node[0]) return "not_found";
  if (node[0].node_type !== expectedKind) return "wrong_kind";

  let currentId = nodeId;
  for (const requiredParentKind of PARENT_KIND_CHAIN[expectedKind]) {
    const parents = await containsParents(currentId, db);
    if (parents.length === 0) return "orphan";
    if (parents.length > 1) return "ambiguous_parent";
    const parent = parents[0];
    if (parent.node_type !== requiredParentKind) return "invalid_parent_child";
    if (requiredParentKind === "credential") {
      return parent.id === credentialId ? "ok" : "foreign_credential";
    }
    currentId = parent.id;
  }
  return "not_found"; // unreachable: the chain always ends at 'credential'
}

/**
 * Assert `nodeId` sits on the exact authored path under `credentialId`. Any failure is a safe
 * `not_found` (reveals nothing about another Credential). The builder mutation callers use this
 * form; it is exported here so there is ONE implementation.
 */
export async function assertExactNodePathInCredential(
  credentialId: string,
  nodeId: string,
  expectedKind: StructureKind,
  db: Queryable = { query },
): Promise<AdminResult<{ credentialId: string }>> {
  const reason = await classifyExactNodePath(credentialId, nodeId, expectedKind, db);
  return reason === "ok"
    ? { ok: true, value: { credentialId } }
    : { ok: false, code: "not_found" };
}

/** Convenience: assert a Unit sits on the exact Credential -> Section -> Subsection -> Unit path. */
export async function assertExactUnitPathInCredential(
  credentialId: string,
  unitId: string,
  db: Queryable = { query },
): Promise<AdminResult<{ credentialId: string }>> {
  return assertExactNodePathInCredential(credentialId, unitId, "unit", db);
}

/** True iff the unit has exactly one valid authored path to `credentialId`. */
export async function unitHasExactPathInCredential(
  credentialId: string,
  unitId: string,
  db: Queryable = { query },
): Promise<boolean> {
  return (await classifyExactNodePath(credentialId, unitId, "unit", db)) === "ok";
}

/**
 * The UNIQUE Credential that owns a Unit via the exact authored path, or null when the unit is
 * malformed or ambiguous (orphan, wrong-kind intermediate, or ANY level with ≠1 structural
 * parent — including a unit with two Subsection parents, i.e. two full Credential paths).
 *
 * Unlike the old nearest-ancestor resolver, this NEVER picks one owner from an ambiguous graph:
 * ambiguity yields null and the caller fails closed. Used where the credential is not supplied
 * by the caller (e.g. progress writes keyed only on a unit id).
 */
export async function resolveExactUnitCredentialId(
  unitId: string,
  db: Queryable = { query },
): Promise<string | null> {
  if (!isUuid(unitId)) return null;
  const node = await db.query<{ node_type: string }>(
    `SELECT node_type FROM content_nodes WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [unitId],
  );
  if (node[0]?.node_type !== "unit") return null;

  let currentId = unitId;
  for (const requiredParentKind of PARENT_KIND_CHAIN.unit) {
    const parents = await containsParents(currentId, db);
    if (parents.length !== 1) return null; // orphan or ambiguous -> fail closed
    const parent = parents[0];
    if (parent.node_type !== requiredParentKind) return null;
    if (requiredParentKind === "credential") return parent.id;
    currentId = parent.id;
  }
  return null;
}

/**
 * Validate the PROPOSED PARENT of a create. Section: the parent is the route Credential itself
 * (must be exactly `credentialId` and a live Credential). Subsection: the parent must be a
 * Section on the exact path. Unit: the parent must be a Subsection on the exact path. Wrong
 * parent KIND is caught by the caller's resolveParent (`invalid_link`); a foreign or malformed
 * parent is `not_found`.
 */
export async function assertCreateParentInCredential(
  credentialId: string,
  childType: StructureKind,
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
  const parentKind: StructureKind = childType === "subsection" ? "section" : "subsection";
  return assertExactNodePathInCredential(credentialId, parentId, parentKind, db);
}

// ---------------------------------------------------------------------------
// Whole-credential integrity (publish readiness + player pruning)
// ---------------------------------------------------------------------------

export interface HierarchyViolation {
  nodeId: string;
  nodeType: string;
  reason: HierarchyPathReason | "wrong_kind_in_hierarchy" | "structural_cycle";
}

export interface HierarchyIntegrityReport {
  ok: boolean;
  violations: HierarchyViolation[];
}

/**
 * Every ACTIVE node `contains`-reachable from the Credential, regardless of kind, with the
 * depth it was first reached at. Cycle-safe (a `path` array blocks revisiting) and bounded, so
 * it cannot hang. Crucially it does NOT pre-filter by expected kind — that is what lets it see
 * a rogue direct `Credential -> Unit` (or any wrong-kind edge) that a kind-filtered top-down
 * walk would silently skip.
 */
async function reachableActiveNodes(
  credentialId: string,
  db: Queryable,
): Promise<Array<{ id: string; node_type: string; depth: number; truncated: boolean }>> {
  const cap = MAX_STRUCTURAL_DEPTH + 2; // allow seeing one level of overlong/cycle, then stop
  return db.query<{ id: string; node_type: string; depth: number; truncated: boolean }>(
    `WITH RECURSIVE reach(id, node_type, depth, path, truncated) AS (
       SELECT child.id, child.node_type, 1, ARRAY[$1::uuid, child.id], false
         FROM content_links cl
         JOIN content_nodes child ON child.id = cl.child_id AND child.deleted_at IS NULL
        WHERE cl.parent_id = $1 AND cl.relation = 'contains'
          AND child.publication_status = 'published' AND child.visibility = 'visible'
       UNION ALL
       SELECT c.id, c.node_type, r.depth + 1, r.path || c.id, (r.depth + 1 >= $2)
         FROM reach r
         JOIN content_links cl ON cl.parent_id = r.id AND cl.relation = 'contains'
         JOIN content_nodes c ON c.id = cl.child_id AND c.deleted_at IS NULL
        WHERE r.depth < $2 AND NOT c.id = ANY(r.path)
          AND c.publication_status = 'published' AND c.visibility = 'visible'
     )
     SELECT DISTINCT ON (id) id, node_type, depth, truncated
       FROM reach ORDER BY id, depth`,
    [credentialId, cap],
  );
}

/**
 * Inspect a Credential's whole active structural subtree and report every integrity violation.
 *
 * For each active reachable node: a non-structural kind (Programme, Credential, Project, …)
 * appearing under the Credential is an invalid edge; a Section/Subsection/Unit is validated by
 * the exact-path oracle (which catches shortcuts, wrong-kind parents, orphans, multiple/ambiguous
 * parents, foreign-credential crossings and depth). A node reached at the cap depth flags a
 * cycle/overlong path. `ok` is true only when the subtree contains no violations — this is the
 * check publish must pass.
 */
export async function inspectCredentialHierarchyIntegrity(
  credentialId: string,
  db: Queryable = { query },
): Promise<HierarchyIntegrityReport> {
  const violations: HierarchyViolation[] = [];
  if (!isUuid(credentialId)) return { ok: false, violations: [{ nodeId: credentialId, nodeType: "credential", reason: "malformed_uuid" }] };

  const reached = await reachableActiveNodes(credentialId, db);
  for (const node of reached) {
    if (node.truncated) {
      violations.push({ nodeId: node.id, nodeType: node.node_type, reason: "structural_cycle" });
      continue;
    }
    if (node.node_type !== "section" && node.node_type !== "subsection" && node.node_type !== "unit") {
      // A non-structural node reachable under the Credential via `contains` is itself an
      // invalid authored edge (e.g. Credential -> Programme, or Credential -> Credential).
      violations.push({ nodeId: node.id, nodeType: node.node_type, reason: "wrong_kind_in_hierarchy" });
      continue;
    }
    const reason = await classifyExactNodePath(credentialId, node.id, node.node_type, db);
    if (reason !== "ok") {
      violations.push({ nodeId: node.id, nodeType: node.node_type, reason });
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * The subset of `nodeIds` that carry MORE THAN ONE distinct structural parent — i.e. ambiguous /
 * multiply-parented nodes. Used by the player tree to prune any node that a top-down walk would
 * otherwise display even though it is not uniquely owned.
 */
export async function getAmbiguousNodeIds(
  nodeIds: string[],
  db: Queryable = { query },
): Promise<Set<string>> {
  if (nodeIds.length === 0) return new Set();
  const rows = await db.query<{ child_id: string }>(
    `SELECT cl.child_id
       FROM content_links cl
      WHERE cl.child_id = ANY($1::uuid[]) AND cl.relation = 'contains'
      GROUP BY cl.child_id
     HAVING count(DISTINCT cl.parent_id) > 1`,
    [nodeIds],
  );
  return new Set(rows.map((r) => r.child_id));
}
