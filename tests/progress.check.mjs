// tests/progress.check.mjs
// SQL CONTRACT / REGRESSION CHECK (secondary). This mirrors the progress SQL
// invariants against seeded data; the production progress services are
// behaviourally proven by tests/integration/progress.itest.mts (run via
// `npm run itest:progress`). Keep this as a fast DB-invariant regression check.
//
// Progress records + rollups against the seeded database. Mirrors the SQL the
// progress service runs (eligible-unit resolution, the mark-progress upsert,
// completed counts) and imports the REAL pure status validator as code.
//
// Run with: node --env-file=.env.local tests/progress.check.mjs
import pg from "pg";
import { isProgressStatus } from "../lib/progress/types.ts";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is not set");
  process.exit(1);
}

const LEARNER = "22222222-2222-2222-2222-222222222222";
const OTHER = "11111111-1111-1111-1111-111111111111"; // second user (isolation test)
const MC01 = "c0000000-0000-0000-0000-000000000001";
const MC03 = "c0000000-0000-0000-0000-000000000003"; // hidden -> no eligible units
const MP1 = "b0000000-0000-0000-0000-000000000001";
const MP2 = "b0000000-0000-0000-0000-000000000002"; // draft programme -> no eligible units
const U1 = "f0000000-0000-0000-0000-000000000001";
const U2 = "f0000000-0000-0000-0000-000000000002";
const U3 = "f0000000-0000-0000-0000-000000000003";

const client = new pg.Client({ connectionString: databaseUrl });
let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

// Mirrors computeSummary in lib/progress/progress.ts.
function computeSummary(total, completed) {
  if (total <= 0) return { total: 0, completed: 0, percentage: 0 };
  const bounded = Math.max(0, Math.min(completed, total));
  return { total, completed: bounded, percentage: Math.max(0, Math.min(100, Math.round((bounded / total) * 100))) };
}

// Mirrors getEligibleUnitIdsUnder.
async function eligibleUnitsUnder(nodeId) {
  const { rows } = await client.query(
    `WITH RECURSIVE
     ancestry(node_id, anc_id) AS (
       SELECT cn.id, cn.id FROM content_nodes cn
       UNION ALL
       SELECT a.node_id, cl.parent_id FROM ancestry a
       JOIN content_links cl ON cl.child_id = a.anc_id AND cl.relation = 'contains'
     ),
     effective_visibility AS (
       SELECT a.node_id FROM ancestry a
       JOIN content_nodes anc ON anc.id = a.anc_id
       GROUP BY a.node_id
       HAVING bool_and(anc.publication_status='published' AND anc.visibility='visible' AND anc.deleted_at IS NULL)
     ),
     descendants(id) AS (
       SELECT $1::uuid
       UNION
       SELECT cl.child_id FROM descendants d JOIN content_links cl ON cl.parent_id = d.id AND cl.relation='contains'
     )
     SELECT DISTINCT cn.id FROM content_nodes cn
     JOIN descendants dd ON dd.id = cn.id
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type='unit'`,
    [nodeId],
  );
  return rows.map((r) => r.id);
}

// Mirrors getEligibleProgrammeCredentialIds + programme unit union.
async function programmeEligibleUnits(programmeId) {
  const { rows } = await client.query(
    `WITH RECURSIVE ancestry(node_id, anc_id) AS (
       SELECT cn.id, cn.id FROM content_nodes cn
       UNION ALL SELECT a.node_id, cl.parent_id FROM ancestry a
       JOIN content_links cl ON cl.child_id = a.anc_id AND cl.relation='contains'
     ), effective_visibility AS (
       SELECT a.node_id FROM ancestry a JOIN content_nodes anc ON anc.id = a.anc_id
       GROUP BY a.node_id
       HAVING bool_and(anc.publication_status='published' AND anc.visibility='visible' AND anc.deleted_at IS NULL)
     )
     SELECT cn.id FROM content_links cl
     JOIN content_nodes cn ON cn.id = cl.child_id
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cl.parent_id=$1 AND cl.relation='includes' AND cn.node_type='credential'`,
    [programmeId],
  );
  const set = new Set();
  for (const r of rows) for (const u of await eligibleUnitsUnder(r.id)) set.add(u);
  return [...set];
}

async function credentialAncestor(nodeId) {
  const { rows } = await client.query(
    `WITH RECURSIVE chain(id, node_type, depth) AS (
       SELECT cn.id, cn.node_type, 0 FROM content_nodes cn WHERE cn.id=$1
       UNION ALL SELECT p.id, p.node_type, c.depth+1 FROM chain c
       JOIN content_links cl ON cl.child_id=c.id AND cl.relation='contains'
       JOIN content_nodes p ON p.id=cl.parent_id
     ) SELECT id FROM chain WHERE node_type='credential' ORDER BY depth LIMIT 1`,
    [nodeId],
  );
  return rows[0]?.id ?? null;
}

async function isEnrolled(userId, nodeId) {
  const { rows } = await client.query(
    `SELECT 1 FROM enrollments WHERE user_id=$1 AND node_id=$2 AND status='active' LIMIT 1`,
    [userId, nodeId],
  );
  return rows.length > 0;
}

async function markUnit(userId, unitId, status) {
  const completion = status === "completed" ? 1 : status === "in_progress" ? 0.5 : 0;
  await client.query(
    `INSERT INTO progress_records (user_id, node_id, status, completion, completed_at)
     VALUES ($1,$2,$3,$4, CASE WHEN $3='completed' THEN now() ELSE NULL END)
     ON CONFLICT (user_id, node_id) DO UPDATE
       SET status=EXCLUDED.status, completion=EXCLUDED.completion,
           completed_at=CASE WHEN EXCLUDED.status='completed' THEN now() ELSE NULL END`,
    [userId, unitId, status, completion],
  );
}

async function completedCount(userId, unitIds) {
  if (unitIds.length === 0) return 0;
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM progress_records
      WHERE user_id=$1 AND status='completed' AND node_id = ANY($2::uuid[])`,
    [userId, unitIds],
  );
  return rows[0].n;
}

async function nodeProgress(userId, nodeId) {
  const units = await eligibleUnitsUnder(nodeId);
  return computeSummary(units.length, await completedCount(userId, units));
}

async function programmeProgress(userId, programmeId) {
  const units = await programmeEligibleUnits(programmeId);
  return computeSummary(units.length, await completedCount(userId, units));
}

async function cleanup() {
  for (const u of [LEARNER, OTHER]) {
    await client.query(`DELETE FROM progress_records WHERE user_id=$1`, [u]);
    await client.query(`DELETE FROM enrollments WHERE user_id=$1`, [u]);
  }
}

async function main() {
  await client.connect();
  await cleanup();

  console.log("Status validation (pure, real code):");
  check("'completed' is a valid status", isProgressStatus("completed"));
  check("'done' is rejected", !isProgressStatus("done"));

  console.log("Eligible units (draft/hidden unit u4 excluded):");
  const mc01Units = await eligibleUnitsUnder(MC01);
  check("MC01 has exactly 3 eligible units", mc01Units.length === 3);

  console.log("Progress requires an enrolment:");
  check("credential ancestor of U1 is MC01", (await credentialAncestor(U1)) === MC01);
  check("learner NOT enrolled -> progress write would be denied", !(await isEnrolled(LEARNER, MC01)));

  // Enrol, then record progress.
  await client.query(
    `INSERT INTO enrollments (user_id, node_id, status, metadata)
     VALUES ($1,$2,'active','{"source":"direct"}'::jsonb)
     ON CONFLICT (user_id,node_id) DO UPDATE SET status='active'`,
    [LEARNER, MC01],
  );
  check("learner now enrolled -> progress write allowed", await isEnrolled(LEARNER, MC01));

  console.log("Credential + programme rollups:");
  const empty = await nodeProgress(LEARNER, MC01);
  check("no units complete -> 0%", empty.percentage === 0);

  await markUnit(LEARNER, U1, "completed");
  await markUnit(LEARNER, U2, "completed");
  const partial = await nodeProgress(LEARNER, MC01);
  check("2 of 3 complete -> 67% (bounded)", partial.percentage === 67);
  check("percentage within 0..100", partial.percentage >= 0 && partial.percentage <= 100);
  const progPartial = await programmeProgress(LEARNER, MP1);
  check("MP1 programme rollup mirrors its only credential (67%)", progPartial.percentage === 67);

  await markUnit(LEARNER, U3, "completed");
  check("all 3 complete -> credential 100%", (await nodeProgress(LEARNER, MC01)).percentage === 100);
  check("all 3 complete -> programme 100%", (await programmeProgress(LEARNER, MP1)).percentage === 100);

  console.log("Empty structures return 0% without crashing:");
  check("hidden credential MC03 (no eligible units) -> 0%", (await nodeProgress(LEARNER, MC03)).percentage === 0);
  check("draft programme MP2 (no eligible creds/units) -> 0%", (await programmeProgress(LEARNER, MP2)).percentage === 0);

  console.log("Progress is per-learner (no cross-learner leakage):");
  const otherCred = await nodeProgress(OTHER, MC01);
  check("other user sees 0% despite learner completions", otherCred.percentage === 0);
  check("learner still sees 100%", (await nodeProgress(LEARNER, MC01)).percentage === 100);

  await cleanup();

  console.log("");
  if (failures > 0) {
    console.error(`${failures} progress check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log("All progress checks PASSED.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
