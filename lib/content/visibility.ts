// Ancestor-aware visibility — the SINGLE server-side authority the Day 3
// enrolment, programme-registration and progress services share, so they can
// never disagree with the Day 1 catalogue on what a learner may see or act on.
//
// The `VISIBLE_CTE` below is intentionally byte-for-byte the same ancestor rule
// used by lib/db/content.ts (catalogue) and mirrored by
// tests/visibility.check.mjs. A node is "effectively visible" only when it — and
// EVERY one of its `contains` ancestors, including itself — is published,
// visible and not soft-deleted. A published credential under a hidden project is
// therefore not visible here, exactly as on /courses.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import type { NodeType } from "@/lib/db/content";

// Mirrors VISIBLE_CTE in lib/db/content.ts (keep in sync).
export const VISIBLE_CTE = `
  WITH RECURSIVE ancestry(node_id, anc_id) AS (
    SELECT cn.id, cn.id FROM content_nodes cn
    UNION ALL
    SELECT a.node_id, cl.parent_id
    FROM ancestry a
    JOIN content_links cl ON cl.child_id = a.anc_id AND cl.relation = 'contains'
  ),
  effective_visibility AS (
    SELECT a.node_id
    FROM ancestry a
    JOIN content_nodes anc ON anc.id = a.anc_id
    GROUP BY a.node_id
    HAVING bool_and(
      anc.publication_status = 'published'
      AND anc.visibility = 'visible'
      AND anc.deleted_at IS NULL
    )
  )
`;

export interface NodeBasics {
  id: string;
  node_type: NodeType;
  slug: string;
  title: string;
  publication_status: string;
  visibility: string;
  deleted_at: string | null;
}

/** Raw node state regardless of visibility (used to classify WHY a node is ineligible). */
export async function getNodeBasics(
  nodeId: string,
  db: Queryable = { query },
): Promise<NodeBasics | null> {
  const rows = await db.query<NodeBasics>(
    `SELECT id, node_type, slug, title, publication_status, visibility, deleted_at
       FROM content_nodes WHERE id = $1 LIMIT 1`,
    [nodeId],
  );
  return rows[0] ?? null;
}

/** True only when the node and its whole `contains` ancestry are published+visible+not deleted. */
export async function isNodeEffectivelyVisible(
  nodeId: string,
  db: Queryable = { query },
): Promise<boolean> {
  const rows = await db.query<{ ok: boolean }>(
    `${VISIBLE_CTE}
     SELECT true AS ok FROM effective_visibility WHERE node_id = $1 LIMIT 1`,
    [nodeId],
  );
  return rows.length > 0;
}

/** Ordered, de-duplicated ids of a programme's `includes` credentials that are effectively visible. */
export async function getEligibleProgrammeCredentialIds(
  programmeId: string,
  db: Queryable = { query },
): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `${VISIBLE_CTE}
     SELECT cn.id, min(cl.position) AS pos, min(cn.title) AS title
     FROM content_links cl
     JOIN content_nodes cn ON cn.id = cl.child_id
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cl.parent_id = $1
       AND cl.relation = 'includes'
       AND cn.node_type = 'credential'
     GROUP BY cn.id
     ORDER BY pos, title`,
    [programmeId],
  );
  return rows.map((r) => r.id);
}

/** Effectively-visible `unit` ids that are `contains`-descendants of the given node. */
export async function getEligibleUnitIdsUnder(
  nodeId: string,
  db: Queryable = { query },
): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `WITH RECURSIVE
     ancestry(node_id, anc_id) AS (
       SELECT cn.id, cn.id FROM content_nodes cn
       UNION ALL
       SELECT a.node_id, cl.parent_id
       FROM ancestry a
       JOIN content_links cl ON cl.child_id = a.anc_id AND cl.relation = 'contains'
     ),
     effective_visibility AS (
       SELECT a.node_id FROM ancestry a
       JOIN content_nodes anc ON anc.id = a.anc_id
       GROUP BY a.node_id
       HAVING bool_and(
         anc.publication_status = 'published'
         AND anc.visibility = 'visible'
         AND anc.deleted_at IS NULL
       )
     ),
     descendants(id) AS (
       SELECT $1::uuid
       UNION
       SELECT cl.child_id
       FROM descendants d
       JOIN content_links cl ON cl.parent_id = d.id AND cl.relation = 'contains'
     )
     SELECT DISTINCT cn.id
     FROM content_nodes cn
     JOIN descendants dd ON dd.id = cn.id
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type = 'unit'`,
    [nodeId],
  );
  return rows.map((r) => r.id);
}

/** The nearest `credential` ancestor of a unit via the `contains` chain, or null. */
export async function getCredentialAncestorId(
  nodeId: string,
  db: Queryable = { query },
): Promise<string | null> {
  const rows = await db.query<{ id: string }>(
    `WITH RECURSIVE chain(id, node_type, depth) AS (
       SELECT cn.id, cn.node_type, 0 FROM content_nodes cn WHERE cn.id = $1
       UNION ALL
       SELECT p.id, p.node_type, c.depth + 1
       FROM chain c
       JOIN content_links cl ON cl.child_id = c.id AND cl.relation = 'contains'
       JOIN content_nodes p ON p.id = cl.parent_id
     )
     SELECT id FROM chain WHERE node_type = 'credential' ORDER BY depth LIMIT 1`,
    [nodeId],
  );
  return rows[0]?.id ?? null;
}
