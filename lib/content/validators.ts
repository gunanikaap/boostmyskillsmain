// Pure content-hierarchy validators — NO value imports (only erasable `import
// type`), so this module is imported directly by the node-based test runner AND
// by the Next app (same pattern as lib/auth/roles.ts). Keep it dependency-free.
//
// These predicates encode the ONLY legal shape of the content tree. They are
// used by the Day 3 services and can also gate any future admin authoring so
// invalid edges never reach the database.

import type { NodeType } from "@/lib/db/content";

export type UnitType = "video" | "reading" | "mcq" | "pdf";

export const NODE_TYPES: readonly NodeType[] = [
  "project",
  "programme",
  "credential",
  "section",
  "subsection",
  "unit",
];

export const UNIT_TYPES: readonly UnitType[] = ["video", "reading", "mcq", "pdf"];

// Structural parent -> child edges (content_links.relation = 'contains').
// NOTE: `project -> programme` is included because the Day 1 seed/model nests
// programmes under a project; removing it would break existing catalogue data.
const CONTAINS_RULES: Readonly<Record<NodeType, readonly NodeType[]>> = {
  project: ["credential", "programme"],
  programme: [], // programmes group credentials via 'includes', not 'contains'
  credential: ["section"],
  section: ["subsection"],
  subsection: ["unit"],
  unit: [],
};

// Membership edges (content_links.relation = 'includes'): programme -> credential.
const INCLUDES_RULES: Readonly<Record<NodeType, readonly NodeType[]>> = {
  project: [],
  programme: ["credential"],
  credential: [],
  section: [],
  subsection: [],
  unit: [],
};

export type Relation = "contains" | "includes";

export type HierarchyError =
  | "unknown_parent_type"
  | "unknown_child_type"
  | "unknown_relation"
  | "invalid_parent_child"
  | "self_reference"
  | "cycle";

export interface HierarchyResult {
  ok: boolean;
  error?: HierarchyError;
}

export function isNodeType(value: unknown): value is NodeType {
  return typeof value === "string" && (NODE_TYPES as readonly string[]).includes(value);
}

export function isUnitType(value: unknown): value is UnitType {
  return typeof value === "string" && (UNIT_TYPES as readonly string[]).includes(value);
}

/**
 * Validate a single parent -> child edge for the given relation. Rejects unknown
 * node types, unknown relations, illegal parent/child pairings and self edges.
 * Cycle detection needs the ancestor set (see `edgeWouldCycle`).
 */
export function validateHierarchyEdge(
  parentType: unknown,
  childType: unknown,
  relation: Relation,
): HierarchyResult {
  if (!isNodeType(parentType)) return { ok: false, error: "unknown_parent_type" };
  if (!isNodeType(childType)) return { ok: false, error: "unknown_child_type" };
  if (relation !== "contains" && relation !== "includes") {
    return { ok: false, error: "unknown_relation" };
  }
  const rules = relation === "contains" ? CONTAINS_RULES : INCLUDES_RULES;
  if (!rules[parentType].includes(childType)) {
    return { ok: false, error: "invalid_parent_child" };
  }
  return { ok: true };
}

/** True when adding parent -> child would create a self edge or a cycle. */
export function edgeWouldCycle(
  parentId: string,
  childId: string,
  parentAncestorIds: readonly string[],
): boolean {
  if (parentId === childId) return true;
  // A child that is already an ancestor of the parent closes a loop.
  return parentAncestorIds.includes(childId);
}
