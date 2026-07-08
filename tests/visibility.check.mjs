// tests/visibility.check.mjs
// Repository-level visibility checks against the seeded database.
//
// These run the SAME ancestor-aware visibility SQL that lib/db/content.ts uses
// (VISIBLE_CTE mirrored below), so they verify the database-level enforcement
// that the learner pages depend on — not just frontend filtering.
//
// Run with: node --env-file=.env.local tests/visibility.check.mjs
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is not set");
  process.exit(1);
}

// Mirrors VISIBLE_CTE in lib/db/content.ts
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

const client = new pg.Client({ connectionString: databaseUrl });

let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

async function visibleCodes(nodeType) {
  const { rows } = await client.query(
    `${VISIBLE_CTE}
     SELECT cn.code, cn.slug
     FROM content_nodes cn
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type = $1
     ORDER BY cn.position`,
    [nodeType],
  );
  return rows;
}

async function credentialResolves(slug) {
  const { rows } = await client.query(
    `${VISIBLE_CTE}
     SELECT cn.id FROM content_nodes cn
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE cn.node_type = 'credential' AND cn.slug = $1`,
    [slug],
  );
  return rows.length > 0 ? rows[0].id : null;
}

async function visibleSectionCount(credentialId) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS n
     FROM content_links cl
     JOIN content_nodes child ON child.id = cl.child_id
     WHERE cl.parent_id = $1 AND cl.relation = 'contains'
       AND child.node_type = 'section'
       AND child.publication_status = 'published'
       AND child.visibility = 'visible' AND child.deleted_at IS NULL`,
    [credentialId],
  );
  return rows[0].n;
}

async function programmeCredentialCodes(programmeSlug) {
  const { rows } = await client.query(
    `${VISIBLE_CTE}
     SELECT cn.code
     FROM content_nodes p
     JOIN content_links cl ON cl.parent_id = p.id AND cl.relation = 'includes'
     JOIN content_nodes cn ON cn.id = cl.child_id
     JOIN effective_visibility ev ON ev.node_id = cn.id
     WHERE p.slug = $1 AND cn.node_type = 'credential'
     ORDER BY cl.position`,
    [programmeSlug],
  );
  return rows.map((r) => r.code);
}

async function main() {
  await client.connect();

  const courses = await visibleCodes("credential");
  const courseCodes = courses.map((c) => c.code);
  console.log("Courses (/courses):");
  check("published credential MC01 appears", courseCodes.includes("MC01"));
  check("draft credential MC02 does NOT appear", !courseCodes.includes("MC02"));
  check("hidden credential MC03 does NOT appear", !courseCodes.includes("MC03"));
  check(
    "published child under hidden project MC90 does NOT appear (ancestor rule)",
    !courseCodes.includes("MC90"),
  );

  console.log("Course detail (/courses/[slug]):");
  const mc01Id = await credentialResolves("advanced-design-of-sustainable-cities");
  check("MC01 detail resolves", !!mc01Id);
  check("MC01 exposes only published+visible sections (4)", (await visibleSectionCount(mc01Id)) === 4);
  check("draft credential slug resolves to null", (await credentialResolves("renewable-energy-investments-draft")) === null);
  check("hidden credential slug resolves to null", (await credentialResolves("hidden-thermal-simulation")) === null);
  check("ancestor-hidden credential slug resolves to null", (await credentialResolves("orphan-under-hidden-project")) === null);

  console.log("Programmes (/programs):");
  const programmes = await visibleCodes("programme");
  const programmeCodes = programmes.map((p) => p.code);
  check("published programme MP1 appears", programmeCodes.includes("MP1"));
  check("draft/hidden programme MP2 does NOT appear", !programmeCodes.includes("MP2"));

  const mp1Creds = await programmeCredentialCodes("sustainable-energy-technologies");
  check("MP1 includes published credential MC01", mp1Creds.includes("MC01"));
  check("MP1 excludes its hidden credential MC03 (child visibility)", !mp1Creds.includes("MC03"));

  console.log("");
  console.log(`Total: ${courses.length} public courses, ${programmes.length} public programmes.`);
  if (failures > 0) {
    console.error(`\n${failures} check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log("\nAll visibility checks PASSED.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
