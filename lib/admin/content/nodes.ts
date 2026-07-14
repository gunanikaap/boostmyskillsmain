// Shared content_nodes / content_links data access for the Day 6 admin console.
//
// All SQL is parameterised ($1, $2 ...) and every function takes the optional
// `db: Queryable = { query }` last argument, so a caller can run it inside a
// transaction (the house pattern from lib/enrollments / lib/certificates).
//
// Day 6 adds NO tables and NO columns. Projects, credentials and programmes are
// all content_nodes rows; programme membership is content_links('includes');
// fields without a column (author, bannerFileId) live in content_nodes.metadata.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import type { NodeType } from "@/lib/db/content";
import { slugify } from "./validators";
import type {
  AdminNode,
  AdminNodeMetadata,
  AdminNodeType,
  PublicationStatus,
  Visibility,
} from "./types";

/** Postgres unique_violation — the slug race we cannot prevent, only detect. */
const UNIQUE_VIOLATION = "23505";

export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === UNIQUE_VIOLATION;
}

/**
 * The admin console reads STATE (publication_status, visibility, metadata) that
 * the learner column list in lib/db/content.ts deliberately never selects.
 */
const ADMIN_NODE_COLUMNS = `
  cn.id, cn.node_type, cn.slug, cn.title, cn.code, cn.organisation, cn.summary,
  cn.banner_url, cn.publication_status, cn.visibility, cn.metadata,
  cn.published_at, cn.created_at, cn.updated_at
`;

interface NodeRow {
  id: string;
  node_type: AdminNodeType;
  slug: string;
  title: string;
  code: string | null;
  organisation: string | null;
  summary: string | null;
  banner_url: string | null;
  publication_status: PublicationStatus;
  visibility: Visibility;
  metadata: AdminNodeMetadata | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export function mapNode(row: NodeRow): AdminNode {
  return { ...row, metadata: row.metadata ?? {} };
}

export async function listNodesByType(
  nodeType: AdminNodeType,
  db: Queryable = { query },
): Promise<AdminNode[]> {
  const rows = await db.query<NodeRow>(
    `SELECT ${ADMIN_NODE_COLUMNS}
       FROM content_nodes cn
      WHERE cn.node_type = $1 AND cn.deleted_at IS NULL
      ORDER BY cn.created_at DESC, cn.title`,
    [nodeType],
  );
  return rows.map(mapNode);
}

/** Fetch one admin node by id, constrained to the expected type. */
export async function getNodeById(
  nodeType: AdminNodeType,
  id: string,
  db: Queryable = { query },
): Promise<AdminNode | null> {
  let rows: NodeRow[];
  try {
    rows = await db.query<NodeRow>(
      `SELECT ${ADMIN_NODE_COLUMNS}
         FROM content_nodes cn
        WHERE cn.id = $1 AND cn.node_type = $2 AND cn.deleted_at IS NULL
        LIMIT 1`,
      [id, nodeType],
    );
  } catch {
    return null; // malformed uuid -> not found, never a raw DB error
  }
  return rows[0] ? mapNode(rows[0]) : null;
}

/**
 * A slug unique within its node_type, matching the partial unique index
 * `content_nodes (node_type, slug) WHERE deleted_at IS NULL`.
 *
 * This narrows the race window but cannot close it — two concurrent creates can
 * both see a free slug. The database index is the real guarantee; callers catch
 * `isUniqueViolation` and surface `slug_taken`.
 */
export async function generateUniqueSlug(
  // Day 7 compatibility: widened from AdminNodeType to NodeType so the native builder
  // can slug sections/subsections/units too. Purely a widening — the body only uses
  // the value as a `node_type` lookup key and a fallback slug base, so Day 6 callers
  // are unaffected.
  nodeType: NodeType,
  desired: string,
  opts: { excludeId?: string } = {},
  db: Queryable = { query },
): Promise<string> {
  const base = slugify(desired) || nodeType;
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const rows = await db.query<{ id: string }>(
      `SELECT id FROM content_nodes
        WHERE node_type = $1 AND slug = $2 AND deleted_at IS NULL
          AND ($3::uuid IS NULL OR id <> $3::uuid)
        LIMIT 1`,
      [nodeType, candidate, opts.excludeId ?? null],
    );
    if (rows.length === 0) return candidate;
  }
  // 50 collisions on one base is pathological; fall back to a unique suffix.
  return `${base}-${Date.now().toString(36)}`;
}

/**
 * The ONLY two initial states a new content node may be born in.
 *
 * This is a closed internal union, not a status field. It is chosen by the
 * service (server-side) and can NEVER originate from client input: no caller in
 * lib/admin/content/adminActions.ts reads any status/visibility/published value
 * out of FormData, so there is no path from a form to this value. Arbitrary
 * publication state is still not writable — `updateNodeFields` cannot touch
 * publication_status, visibility or deleted_at at all, and only `publishing.ts`
 * performs state transitions.
 */
export type InitialNodeState = "draft_hidden" | "active_visible";

const INITIAL_STATE_SQL: Readonly<
  Record<InitialNodeState, { publication: "draft" | "published"; visibility: "hidden" | "visible" }>
> = {
  draft_hidden: { publication: "draft", visibility: "hidden" },
  active_visible: { publication: "published", visibility: "visible" },
};

export interface InsertNodeInput {
  nodeType: AdminNodeType;
  slug: string;
  title: string;
  code?: string | null;
  organisation?: string | null;
  summary?: string | null;
  metadata?: AdminNodeMetadata;
  /**
   * Trusted, service-selected initial state. Defaults to draft_hidden, which is
   * what Credentials and Programmes must always use (Day 6 Step 4). Only the
   * Project service passes `active_visible` — see lib/admin/content/projects.ts.
   */
  initialState?: InitialNodeState;
}

/**
 * Insert a content node.
 *
 * publication_status and visibility are NOT accepted as free values from the
 * caller: the caller may only choose between the two named trusted states above.
 * A "status", "publication_status" or "visibility" field posted by a form is
 * never read anywhere, so it cannot influence the persisted state.
 *
 * `published_at` is stamped only for an `active_visible` node, so a Project born
 * active is correctly treated as already-published by publishing.ts (its
 * first-publication rule keys off `published_at IS NULL`).
 */
export async function insertNode(
  input: InsertNodeInput,
  db: Queryable = { query },
): Promise<AdminNode> {
  const state = INITIAL_STATE_SQL[input.initialState ?? "draft_hidden"];

  const rows = await db.query<NodeRow>(
    `INSERT INTO content_nodes
       (node_type, slug, title, code, organisation, summary, metadata,
        publication_status, visibility, published_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb,
             $8::publication_status, $9::visibility_status,
             CASE WHEN $8 = 'published' THEN now() ELSE NULL END)
     RETURNING id, node_type, slug, title, code, organisation, summary, banner_url,
               publication_status, visibility, metadata, published_at, created_at, updated_at`,
    [
      input.nodeType,
      input.slug,
      input.title,
      input.code ?? null,
      input.organisation ?? null,
      input.summary ?? null,
      JSON.stringify(input.metadata ?? {}),
      state.publication,
      state.visibility,
    ],
  );
  return mapNode(rows[0]);
}

export interface UpdateNodeFields {
  slug?: string;
  title?: string;
  code?: string | null;
  organisation?: string | null;
  summary?: string | null;
  /** Shallow-merged into the existing metadata jsonb (never replaces it wholesale). */
  metadata?: AdminNodeMetadata;
  bannerUrl?: string | null;
}

/**
 * Update editable content fields. Deliberately cannot touch publication_status,
 * visibility or deleted_at — publish/hide/unhide is the publishing service's job,
 * so an edit form can never smuggle a state change through.
 */
export async function updateNodeFields(
  nodeType: AdminNodeType,
  id: string,
  fields: UpdateNodeFields,
  db: Queryable = { query },
): Promise<AdminNode | null> {
  const rows = await db.query<NodeRow>(
    `UPDATE content_nodes cn
        SET slug         = COALESCE($3, cn.slug),
            title        = COALESCE($4, cn.title),
            code         = CASE WHEN $5::boolean THEN $6 ELSE cn.code END,
            organisation = CASE WHEN $7::boolean THEN $8 ELSE cn.organisation END,
            summary      = CASE WHEN $9::boolean THEN $10 ELSE cn.summary END,
            banner_url   = CASE WHEN $11::boolean THEN $12 ELSE cn.banner_url END,
            metadata     = cn.metadata || $13::jsonb
      WHERE cn.id = $1 AND cn.node_type = $2 AND cn.deleted_at IS NULL
      RETURNING id, node_type, slug, title, code, organisation, summary, banner_url,
                publication_status, visibility, metadata, published_at, created_at, updated_at`,
    [
      id,
      nodeType,
      fields.slug ?? null,
      fields.title ?? null,
      fields.code !== undefined,
      fields.code ?? null,
      fields.organisation !== undefined,
      fields.organisation ?? null,
      fields.summary !== undefined,
      fields.summary ?? null,
      fields.bannerUrl !== undefined,
      fields.bannerUrl ?? null,
      JSON.stringify(fields.metadata ?? {}),
    ],
  );
  return rows[0] ? mapNode(rows[0]) : null;
}

// ---------------------------------------------------------------------------
// content_links
// ---------------------------------------------------------------------------

/** Every `contains` ancestor of a node — the input to the cycle check. */
export async function getAncestorIds(
  nodeId: string,
  db: Queryable = { query },
): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `WITH RECURSIVE anc(id) AS (
       SELECT $1::uuid
       UNION
       SELECT cl.parent_id
       FROM anc a
       JOIN content_links cl ON cl.child_id = a.id AND cl.relation = 'contains'
     )
     SELECT id FROM anc WHERE id <> $1::uuid`,
    [nodeId],
  );
  return rows.map((r) => r.id);
}

/**
 * Create an edge if it does not already exist.
 *
 * Duplicate prevention is the database's `UNIQUE (parent_id, child_id, relation)`
 * index, not an application check — ON CONFLICT DO NOTHING is race-proof where a
 * SELECT-then-INSERT would not be.
 */
export async function linkNodes(
  parentId: string,
  childId: string,
  relation: "contains" | "includes",
  position: number,
  db: Queryable = { query },
): Promise<void> {
  await db.query(
    `INSERT INTO content_links (parent_id, child_id, relation, position)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (parent_id, child_id, relation)
     DO UPDATE SET position = EXCLUDED.position`,
    [parentId, childId, relation, position],
  );
}

export async function unlinkNodes(
  parentId: string,
  childIds: string[],
  relation: "contains" | "includes",
  db: Queryable = { query },
): Promise<void> {
  if (childIds.length === 0) return;
  await db.query(
    `DELETE FROM content_links
      WHERE parent_id = $1 AND relation = $2 AND child_id = ANY($3::uuid[])`,
    [parentId, relation, childIds],
  );
}

/** Remove every edge of a relation from a parent. The delete half of an atomic replace. */
export async function deleteAllLinks(
  parentId: string,
  relation: "contains" | "includes",
  db: Queryable = { query },
): Promise<void> {
  await db.query(`DELETE FROM content_links WHERE parent_id = $1 AND relation = $2`, [
    parentId,
    relation,
  ]);
}

/**
 * Load several nodes by id in one round trip, for validating children against
 * TRUSTED database rows rather than anything the client asserted.
 * Soft-deleted rows are excluded, so a deleted child simply does not come back.
 */
export async function getNodesByIds(
  ids: string[],
  db: Queryable = { query },
): Promise<Array<{ id: string; node_type: string; title: string }>> {
  if (ids.length === 0) return [];
  try {
    return await db.query<{ id: string; node_type: string; title: string }>(
      `SELECT id, node_type, title
         FROM content_nodes
        WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [ids],
    );
  } catch {
    return []; // a malformed uuid in the array -> treat as "none resolved"
  }
}

/** Current children of a node for a relation, in stored order. */
export async function getLinkedChildIds(
  parentId: string,
  relation: "contains" | "includes",
  db: Queryable = { query },
): Promise<string[]> {
  const rows = await db.query<{ child_id: string }>(
    `SELECT cl.child_id
       FROM content_links cl
       JOIN content_nodes cn ON cn.id = cl.child_id AND cn.deleted_at IS NULL
      WHERE cl.parent_id = $1 AND cl.relation = $2
      ORDER BY cl.position, cn.title`,
    [parentId, relation],
  );
  return rows.map((r) => r.child_id);
}

/** The project a credential belongs to (its `contains` parent), if any. */
export async function getParentProject(
  credentialId: string,
  db: Queryable = { query },
): Promise<{ id: string; title: string } | null> {
  const rows = await db.query<{ id: string; title: string }>(
    `SELECT p.id, p.title
       FROM content_links cl
       JOIN content_nodes p ON p.id = cl.parent_id
      WHERE cl.child_id = $1
        AND cl.relation = 'contains'
        AND p.node_type = 'project'
        AND p.deleted_at IS NULL
      LIMIT 1`,
    [credentialId],
  );
  return rows[0] ?? null;
}

/** How many credentials a project contains (for the admin project list). */
export async function countProjectCredentials(
  projectId: string,
  db: Queryable = { query },
): Promise<number> {
  const rows = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM content_links cl
       JOIN content_nodes cn ON cn.id = cl.child_id
      WHERE cl.parent_id = $1
        AND cl.relation = 'contains'
        AND cn.node_type = 'credential'
        AND cn.deleted_at IS NULL`,
    [projectId],
  );
  return rows[0]?.n ?? 0;
}
