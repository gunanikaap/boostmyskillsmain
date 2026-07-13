// Integration-test harness (runs under tsx, resolves the Next `@/` alias).
//
// Provides a tiny assertion reporter and an ISOLATED fixture builder. Fixtures
// use fresh random UUIDs and are removed in `finally` via cleanup(); they NEVER
// truncate shared tables or touch unrelated seed rows.

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";

let failures = 0;
let total = 0;
export function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}
export function section(title: string): void {
  console.log(title);
}
export async function checkThrows(name: string, fn: () => Promise<unknown>): Promise<void> {
  let threw = false;
  try {
    await fn();
  } catch {
    threw = true;
  }
  check(name, threw);
}
export function summarize(label: string): void {
  console.log("");
  if (failures > 0) {
    console.error(`${failures}/${total} ${label} check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log(`All ${total} ${label} checks PASSED.`);
  }
}

export type Vis = { pub: "draft" | "published" | "archived"; vis: "visible" | "hidden"; deleted?: boolean };

export interface Fixture {
  tag: string;
  learnerId: string;
  otherLearnerId: string;
  projectId: string;
  credentialId: string;
  credentialSlug: string;
  sectionId: string;
  subsectionId: string;
  unitIds: string[]; // 3 published units
  hiddenUnitId: string; // 1 draft/hidden unit
  programmeId: string;
  programmeSlug: string;
  setVisibility: (nodeId: string, v: Vis) => Promise<void>;
  cleanup: () => Promise<void>;
}

async function insertNode(
  id: string,
  nodeType: string,
  slug: string,
  title: string,
  v: Vis,
  extra: { code?: string; organisation?: string; metadata?: object } = {},
): Promise<void> {
  const publishedAt = v.pub === "published" ? new Date().toISOString() : null;
  await query(
    `INSERT INTO content_nodes
       (id, node_type, slug, title, publication_status, visibility, position,
        published_at, code, organisation, metadata)
     VALUES ($1, $2, $3, $4, $5::publication_status, $6::visibility_status, 1,
        $7, $8, $9, $10::jsonb)`,
    [
      id,
      nodeType,
      slug,
      title,
      v.pub,
      v.vis,
      publishedAt,
      extra.code ?? null,
      extra.organisation ?? null,
      JSON.stringify(extra.metadata ?? {}),
    ],
  );
}

async function link(parent: string, child: string, relation: string, pos: number): Promise<void> {
  await query(
    `INSERT INTO content_links (parent_id, child_id, relation, position)
     VALUES ($1,$2,$3,$4) ON CONFLICT (parent_id, child_id, relation) DO NOTHING`,
    [parent, child, relation, pos],
  );
}

/**
 * Build an isolated project > credential > section > subsection > units tree plus
 * a programme that includes the credential, and two learner users. All rows are
 * uniquely tagged and removed by cleanup(). Everything starts published+visible.
 */
export async function createFixture(): Promise<Fixture> {
  const tag = randomUUID().slice(0, 8);
  const ids = {
    learner: randomUUID(),
    other: randomUUID(),
    project: randomUUID(),
    credential: randomUUID(),
    section: randomUUID(),
    subsection: randomUUID(),
    u1: randomUUID(),
    u2: randomUUID(),
    u3: randomUUID(),
    uHidden: randomUUID(),
    programme: randomUUID(),
  };
  const credentialSlug = `it-cred-${tag}`;
  const programmeSlug = `it-prog-${tag}`;

  await query(
    `INSERT INTO users (id, email, display_name, role) VALUES
       ($1, $2, $3, 'learner'), ($4, $5, $6, 'learner')`,
    [
      ids.learner,
      `it-learner-${tag}@boostmyskills.test`,
      `IT Learner ${tag}`,
      ids.other,
      `it-other-${tag}@boostmyskills.test`,
      `IT Other ${tag}`,
    ],
  );

  const V: Vis = { pub: "published", vis: "visible" };
  await insertNode(ids.project, "project", `it-proj-${tag}`, `IT Project ${tag}`, V);
  await insertNode(ids.credential, "credential", credentialSlug, `IT Credential ${tag}`, V, {
    code: `ITC${tag}`,
    organisation: "IT University",
  });
  await insertNode(ids.section, "section", `it-sec-${tag}`, `IT Section ${tag}`, V);
  await insertNode(ids.subsection, "subsection", `it-sub-${tag}`, `IT Subsection ${tag}`, V);
  await insertNode(ids.u1, "unit", `it-u1-${tag}`, `IT Unit 1 ${tag}`, V, {
    metadata: { unit_type: "reading" },
  });
  await insertNode(ids.u2, "unit", `it-u2-${tag}`, `IT Unit 2 ${tag}`, V, {
    metadata: { unit_type: "video" },
  });
  await insertNode(ids.u3, "unit", `it-u3-${tag}`, `IT Unit 3 ${tag}`, V, {
    metadata: { unit_type: "mcq" },
  });
  await insertNode(ids.uHidden, "unit", `it-uh-${tag}`, `IT Unit Hidden ${tag}`, {
    pub: "draft",
    vis: "hidden",
  });
  await insertNode(ids.programme, "programme", programmeSlug, `IT Programme ${tag}`, V, {
    code: `ITP${tag}`,
  });

  await link(ids.project, ids.credential, "contains", 1);
  await link(ids.project, ids.programme, "contains", 2);
  await link(ids.credential, ids.section, "contains", 1);
  await link(ids.section, ids.subsection, "contains", 1);
  await link(ids.subsection, ids.u1, "contains", 1);
  await link(ids.subsection, ids.u2, "contains", 2);
  await link(ids.subsection, ids.u3, "contains", 3);
  await link(ids.subsection, ids.uHidden, "contains", 4);
  await link(ids.programme, ids.credential, "includes", 1);

  const allNodeIds = [
    ids.project,
    ids.credential,
    ids.section,
    ids.subsection,
    ids.u1,
    ids.u2,
    ids.u3,
    ids.uHidden,
    ids.programme,
  ];
  const userIds = [ids.learner, ids.other];

  return {
    tag,
    learnerId: ids.learner,
    otherLearnerId: ids.other,
    projectId: ids.project,
    credentialId: ids.credential,
    credentialSlug,
    sectionId: ids.section,
    subsectionId: ids.subsection,
    unitIds: [ids.u1, ids.u2, ids.u3],
    hiddenUnitId: ids.uHidden,
    programmeId: ids.programme,
    programmeSlug,
    async setVisibility(nodeId, v) {
      await query(
        `UPDATE content_nodes
            SET publication_status = $2, visibility = $3,
                deleted_at = CASE WHEN $4 THEN now() ELSE NULL END
          WHERE id = $1`,
        [nodeId, v.pub, v.vis, v.deleted ?? false],
      );
    },
    async cleanup() {
      // Day 5: a fixture learner who passes an MCQ now earns a certificate, and
      // certificates reference users/content_nodes with ON DELETE RESTRICT. Remove
      // them first or the users/nodes deletes below would be refused. (Same reason
      // each MCQ test already clears its own assessment_attempts.)
      await query(`DELETE FROM certificates WHERE user_id = ANY($1::uuid[])`, [userIds]);
      await query(`DELETE FROM progress_records WHERE user_id = ANY($1::uuid[])`, [userIds]);
      await query(`DELETE FROM enrollments WHERE user_id = ANY($1::uuid[])`, [userIds]);
      await query(
        `DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`,
        [allNodeIds],
      );
      await query(`DELETE FROM files WHERE node_id = ANY($1::uuid[])`, [allNodeIds]);
      await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [allNodeIds]);
      await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [userIds]);
    },
  };
}

export async function countEnrollments(userId: string, nodeId: string): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM enrollments WHERE user_id = $1 AND node_id = $2`,
    [userId, nodeId],
  );
  return rows[0].n;
}

/** Close the shared pool so the process can exit cleanly. */
export async function closePool(): Promise<void> {
  const { pool } = await import("@/lib/db/pool");
  await pool.end();
}
