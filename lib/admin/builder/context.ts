// Day 7 — authoritative builder-route context enforcement (Codex D7-CX-001).
//
// THE THREAT: the builder route is /admin/credentials/<credentialId>/builder, and every
// mutating form carries that credentialId as a hidden field plus a target node/parent id.
// Both are attacker-controlled. Without binding them, an admin acting from Credential A's
// builder could POST Credential A's context together with a node id belonging to Credential
// B and mutate B's tree — a cross-Credential context/IDOR defect. Being an admin does not
// make a mismatched context valid.
//
// THE FIX: before any builder write, prove server-side (from content_nodes / content_links,
// the one authoritative model) that the target node — or, for a create, its parent — really
// belongs to the Credential named in the route. Ancestry is derived from the database, never
// inferred from a hidden field, a route parameter, a redirect URL, or a client-claimed kind.
//
// These helpers take an explicit `db` so callers run them INSIDE the same transaction as the
// mutation, closing any check-then-write race.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { isUuid } from "@/lib/admin/content/validators";
import type { AdminResult } from "@/lib/admin/content/types";
import type { NodeType } from "@/lib/db/content";

/**
 * The Credential a node ultimately belongs to, found by walking `contains` edges upward
 * until a credential is reached. A credential resolves to ITSELF. Returns null for a
 * malformed, missing, soft-deleted, or non-credential-rooted node.
 *
 * The authored tree is a strict credential > section > subsection > unit chain, so there is
 * one path up; the bounded depth is a guard against any accidental cycle, and ORDER BY depth
 * picks the nearest credential if a node were ever multiply-parented.
 */
export async function resolveOwningCredentialId(
  nodeId: string,
  db: Queryable = { query },
): Promise<string | null> {
  if (!isUuid(nodeId)) return null;
  const rows = await db.query<{ id: string }>(
    `WITH RECURSIVE up(id, node_type, depth) AS (
       SELECT cn.id, cn.node_type, 0
         FROM content_nodes cn
        WHERE cn.id = $1 AND cn.deleted_at IS NULL
       UNION ALL
       SELECT p.id, p.node_type, up.depth + 1
         FROM up
         JOIN content_links cl ON cl.child_id = up.id AND cl.relation = 'contains'
         JOIN content_nodes p ON p.id = cl.parent_id AND p.deleted_at IS NULL
        WHERE up.node_type <> 'credential' AND up.depth < 12
     )
     SELECT id FROM up WHERE node_type = 'credential' ORDER BY depth LIMIT 1`,
    [nodeId],
  );
  return rows[0]?.id ?? null;
}

/**
 * Assert that `nodeId` exists, is exactly `expectedKind`, and belongs to `credentialId`.
 *
 * This is the route-context gate for every builder mutation. For a create it is called on
 * the PARENT (the credential itself for a Section, the Section for a Subsection, the
 * Subsection for a Unit); for update/archive/delete/move/reorder it is called on the TARGET
 * (or, for reorder, the shared parent).
 *
 * Fails as `not_found` on ANY mismatch — missing, malformed, wrong kind, or owned by a
 * different Credential — so a mismatch reveals nothing about the other Credential's title or
 * structure and performs no write.
 */
export async function assertNodeInCredential(
  credentialId: string,
  nodeId: string,
  expectedKind: NodeType,
  db: Queryable = { query },
): Promise<AdminResult<{ credentialId: string }>> {
  if (!isUuid(credentialId) || !isUuid(nodeId)) return { ok: false, code: "not_found" };

  const rows = await db.query<{ node_type: string }>(
    `SELECT node_type FROM content_nodes WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [nodeId],
  );
  if (rows[0]?.node_type !== expectedKind) return { ok: false, code: "not_found" };

  // A credential owns itself; any structure node must resolve up to exactly this credential.
  const owner =
    expectedKind === "credential" ? nodeId : await resolveOwningCredentialId(nodeId, db);
  if (owner !== credentialId) return { ok: false, code: "not_found" };

  return { ok: true, value: { credentialId } };
}
