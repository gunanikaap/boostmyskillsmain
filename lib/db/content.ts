import { query } from "./pool";

// ---------------------------------------------------------------------------
// Domain types (mirror the content_nodes columns used by the learner UI)
// ---------------------------------------------------------------------------
export type NodeType = "project" | "programme" | "credential" | "section" | "subsection" | "unit";

export interface ContentNode {
  id: string;
  node_type: NodeType;
  slug: string;
  title: string;
  subtitle: string | null;
  organisation: string | null;
  code: string | null;
  project_code: string | null;
  summary: string | null;
  learning_objectives: string | null;
  banner_url: string | null;
  duration_text: string | null;
}

export interface SectionNode {
  id: string;
  slug: string;
  title: string;
  position: number;
}

export interface CredentialDetail extends ContentNode {
  sections: SectionNode[];
}

export interface ProgrammeDetail extends ContentNode {
  credentials: ContentNode[];
}

// ---------------------------------------------------------------------------
// Ancestor-aware visibility.
//
// `effective_visibility` yields every node id that is itself published+visible
// AND whose entire chain of `contains` ancestors is also published+visible+not
// deleted. This is enforced in SQL — the UI never has to filter. A published
// credential under a hidden project is therefore excluded here, at the source.
// ---------------------------------------------------------------------------
const VISIBLE_CTE = `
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

const NODE_COLUMNS = `
  cn.id, cn.node_type, cn.slug, cn.title, cn.subtitle, cn.organisation,
  cn.code, cn.project_code, cn.summary, cn.learning_objectives,
  cn.banner_url, cn.duration_text
`;

// ---------------------------------------------------------------------------
// Credentials (courses)
// ---------------------------------------------------------------------------
export async function listPublishedCredentials(): Promise<ContentNode[]> {
  return query<ContentNode>(
    `${VISIBLE_CTE}
     SELECT ${NODE_COLUMNS}
     FROM content_nodes cn
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type = 'credential'
     ORDER BY cn.position, cn.title`,
  );
}

export async function getPublishedCredentialBySlug(slug: string): Promise<CredentialDetail | null> {
  const rows = await query<ContentNode>(
    `${VISIBLE_CTE}
     SELECT ${NODE_COLUMNS}
     FROM content_nodes cn
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type = 'credential' AND cn.slug = $1
     LIMIT 1`,
    [slug],
  );
  if (rows.length === 0) return null;
  const credential = rows[0];

  const sections = await query<SectionNode>(
    `SELECT child.id, child.slug, child.title, cl.position
     FROM content_links cl
     JOIN content_nodes child ON child.id = cl.child_id
     WHERE cl.parent_id = $1
       AND cl.relation = 'contains'
       AND child.node_type = 'section'
       AND child.publication_status = 'published'
       AND child.visibility = 'visible'
       AND child.deleted_at IS NULL
     ORDER BY cl.position, child.title`,
    [credential.id],
  );

  return { ...credential, sections };
}

// ---------------------------------------------------------------------------
// Programmes
// ---------------------------------------------------------------------------
export async function listPublishedProgrammes(): Promise<ProgrammeDetail[]> {
  const programmes = await query<ContentNode>(
    `${VISIBLE_CTE}
     SELECT ${NODE_COLUMNS}
     FROM content_nodes cn
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type = 'programme'
     ORDER BY cn.position, cn.title`,
  );

  // Attach each programme's included, effectively-visible credentials.
  const result: ProgrammeDetail[] = [];
  for (const programme of programmes) {
    const credentials = await getProgrammeCredentials(programme.id);
    result.push({ ...programme, credentials });
  }
  return result;
}

export async function getPublishedProgrammeBySlug(slug: string): Promise<ProgrammeDetail | null> {
  const rows = await query<ContentNode>(
    `${VISIBLE_CTE}
     SELECT ${NODE_COLUMNS}
     FROM content_nodes cn
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type = 'programme' AND cn.slug = $1
     LIMIT 1`,
    [slug],
  );
  if (rows.length === 0) return null;
  const programme = rows[0];
  const credentials = await getProgrammeCredentials(programme.id);
  return { ...programme, credentials };
}

// Included credentials of a programme (relation 'includes'), each of which must
// itself be effectively visible (published + visible + visible ancestors).
async function getProgrammeCredentials(programmeId: string): Promise<ContentNode[]> {
  return query<ContentNode>(
    `${VISIBLE_CTE}
     SELECT ${NODE_COLUMNS}
     FROM content_links cl
     JOIN content_nodes cn ON cn.id = cl.child_id
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cl.parent_id = $1
       AND cl.relation = 'includes'
       AND cn.node_type = 'credential'
     ORDER BY cl.position, cn.title`,
    [programmeId],
  );
}
