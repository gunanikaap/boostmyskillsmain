// tests/enrollment.check.mjs
// SQL CONTRACT / REGRESSION CHECK (secondary). This mirrors the SQL invariants
// against seeded data; it does NOT exercise the production TypeScript services.
// The production enrolment/fan-out modules are behaviourally proven by
// tests/integration/enrollment.itest.mts (run via `npm run itest:enroll`). Keep
// this as a fast DB-invariant regression check only.
//
// Credential enrolment + programme fan-out against the seeded database.
//
// The DB-touching services use the Next `@/` alias, which the node runner can't
// resolve, so — following the established visibility.check.mjs pattern — this
// suite runs the SAME SQL the services run (identical upsert, identical
// visibility gate, identical eligible-credential query) against the real seeded
// data. It proves the invariants the services depend on: visibility gating,
// constraint-backed idempotency, concurrency safety and fan-out eligibility.
//
// Run with: node --env-file=.env.local tests/enrollment.check.mjs
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is not set");
  process.exit(1);
}

// Fixed seed UUIDs (db/seeds/day1_seed.sql + day3_units_seed.sql).
const LEARNER = "22222222-2222-2222-2222-222222222222";
const MC01 = "c0000000-0000-0000-0000-000000000001"; // published + visible credential
const MC02 = "c0000000-0000-0000-0000-000000000002"; // draft credential
const MC03 = "c0000000-0000-0000-0000-000000000003"; // published + hidden credential
const MC90 = "c0000000-0000-0000-0000-000000000090"; // published but under a hidden project
const MP1 = "b0000000-0000-0000-0000-000000000001"; // published + visible programme (includes MC01 + MC03)

// Mirrors lib/content/visibility.ts VISIBLE_CTE.
const VISIBLE_CTE = `
  WITH RECURSIVE ancestry(node_id, anc_id) AS (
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
  )
`;

const client = new pg.Client({ connectionString: databaseUrl });
let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

async function isVisible(nodeId) {
  const { rows } = await client.query(
    `${VISIBLE_CTE} SELECT 1 FROM effective_visibility WHERE node_id = $1 LIMIT 1`,
    [nodeId],
  );
  return rows.length > 0;
}

// Mirrors upsertCredentialEnrollment in lib/enrollments/enrollInCredential.ts.
async function upsertEnrollment(runner, userId, nodeId, source, programmeId) {
  const metadata =
    source === "programme" && programmeId ? { source, programme_id: programmeId } : { source };
  const { rows } = await runner.query(
    `INSERT INTO enrollments (user_id, node_id, status, metadata)
     VALUES ($1, $2, 'active', $3::jsonb)
     ON CONFLICT (user_id, node_id)
     DO UPDATE SET status = 'active'
     RETURNING id, (xmax = 0) AS created`,
    [userId, nodeId, JSON.stringify(metadata)],
  );
  return rows[0];
}

// Mirrors getEligibleProgrammeCredentialIds.
async function eligibleProgrammeCredentials(programmeId) {
  const { rows } = await client.query(
    `${VISIBLE_CTE}
     SELECT cn.id, min(cl.position) AS pos
     FROM content_links cl
     JOIN content_nodes cn ON cn.id = cl.child_id
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cl.parent_id = $1 AND cl.relation = 'includes' AND cn.node_type = 'credential'
     GROUP BY cn.id ORDER BY pos`,
    [programmeId],
  );
  return rows.map((r) => r.id);
}

async function countEnrollment(userId, nodeId) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM enrollments WHERE user_id = $1 AND node_id = $2`,
    [userId, nodeId],
  );
  return rows[0].n;
}

async function cleanup() {
  await client.query(`DELETE FROM progress_records WHERE user_id = $1`, [LEARNER]);
  await client.query(`DELETE FROM enrollments WHERE user_id = $1`, [LEARNER]);
}

async function main() {
  await client.connect();
  await cleanup();

  console.log("Visibility gate (what the enrol service checks before inserting):");
  check("published+visible credential MC01 is enrollable", await isVisible(MC01));
  check("draft credential MC02 is NOT enrollable", !(await isVisible(MC02)));
  check("hidden credential MC03 is NOT enrollable", !(await isVisible(MC03)));
  check("ancestor-hidden credential MC90 is NOT enrollable", !(await isVisible(MC90)));

  console.log("Credential enrolment + idempotency:");
  const first = await upsertEnrollment(client, LEARNER, MC01, "direct", null);
  check("first enrol creates a row (xmax=0)", first.created === true);
  check("exactly one enrolment row after first enrol", (await countEnrollment(LEARNER, MC01)) === 1);
  const second = await upsertEnrollment(client, LEARNER, MC01, "direct", null);
  check("duplicate enrol does NOT create a new row", second.created === false);
  check("still exactly one row after duplicate enrol", (await countEnrollment(LEARNER, MC01)) === 1);

  console.log("Concurrent duplicate enrolment (unique constraint prevents dup rows):");
  await client.query(`DELETE FROM enrollments WHERE user_id = $1 AND node_id = $2`, [LEARNER, MC01]);
  // Two independent clients racing the same insert.
  const c1 = new pg.Client({ connectionString: databaseUrl });
  const c2 = new pg.Client({ connectionString: databaseUrl });
  await Promise.all([c1.connect(), c2.connect()]);
  const [r1, r2] = await Promise.all([
    upsertEnrollment(c1, LEARNER, MC01, "direct", null),
    upsertEnrollment(c2, LEARNER, MC01, "direct", null),
  ]);
  await Promise.all([c1.end(), c2.end()]);
  check("concurrent enrol yields exactly one row", (await countEnrollment(LEARNER, MC01)) === 1);
  check(
    "exactly one of the concurrent upserts inserted",
    (r1.created ? 1 : 0) + (r2.created ? 1 : 0) === 1,
  );

  console.log("Programme registration fan-out (MP1 includes MC01 + hidden MC03):");
  const eligible = await eligibleProgrammeCredentials(MP1);
  check("MP1 eligible credentials = [MC01] (hidden MC03 excluded)", eligible.length === 1 && eligible[0] === MC01);

  await cleanup();
  // Mirror enrollUserInProgramme: one transaction, programme + each eligible credential.
  await client.query("BEGIN");
  await upsertEnrollment(client, LEARNER, MP1, "direct", null);
  for (const credId of eligible) await upsertEnrollment(client, LEARNER, credId, "programme", MP1);
  await client.query("COMMIT");

  check("programme enrolment row exists for MP1", (await countEnrollment(LEARNER, MP1)) === 1);
  check("fan-out enrolled MC01", (await countEnrollment(LEARNER, MC01)) === 1);
  check("fan-out did NOT enrol hidden MC03", (await countEnrollment(LEARNER, MC03)) === 0);

  const mc01Source = await client.query(
    `SELECT metadata->>'source' AS source FROM enrollments WHERE user_id = $1 AND node_id = $2`,
    [LEARNER, MC01],
  );
  check("fan-out enrolment records source='programme'", mc01Source.rows[0].source === "programme");

  console.log("Programme registration idempotency:");
  await client.query("BEGIN");
  const progAgain = await upsertEnrollment(client, LEARNER, MP1, "direct", null);
  const credAgain = await upsertEnrollment(client, LEARNER, MC01, "programme", MP1);
  await client.query("COMMIT");
  check("re-registering does not recreate the programme row", progAgain.created === false);
  check("re-registering does not recreate the credential row", credAgain.created === false);
  check("still one MP1 row", (await countEnrollment(LEARNER, MP1)) === 1);
  check("still one MC01 row", (await countEnrollment(LEARNER, MC01)) === 1);

  await cleanup();

  console.log("");
  if (failures > 0) {
    console.error(`${failures} enrolment check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log("All enrolment checks PASSED.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
