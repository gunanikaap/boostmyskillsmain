// tests/integration/sample-content.itest.mts
//
// DB-BACKED checks for the sustainability sample pack, against the real local
// PostgreSQL. The pure-data half is tests/sample-content.check.mts; this file is
// specifically the part that CANNOT be proved without a database:
//
//   * the seed is genuinely idempotent (re-run it and compare a full fingerprint)
//   * the Days 1–6 seeds are still intact and untouched afterwards
//   * the learner read paths return the pack through the real services
//   * no answer key crosses the learner boundary
//
// Prereq: npm run migrate && npm run seed:all && npm run seed:sample-content
// Run:    npm run itest:sample-content

import { execFileSync } from "node:child_process";
import { query, pool } from "@/lib/db/pool";
import { check, summarize, section } from "./harness.mts";
import { listPublishedCredentials, listPublishedProgrammes } from "@/lib/db/content";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { readMcqContent, toLearnerSafeMcq } from "@/lib/player/unitContent";
import { SAMPLE_PACK, SAMPLE_PACK_ID } from "@/data/sample-content/sustainability-v1";

/**
 * A complete, order-stable fingerprint of everything the pack owns: every node's
 * identity + state + metadata, and every link's endpoints + relation + position.
 * If re-seeding changes ANY of it — a duplicate row, a reordered link, a second
 * assessment — this string changes and the idempotency check fails.
 */
async function fingerprint(): Promise<string> {
  const nodes = await query<{ f: string }>(
    `SELECT (id::text || '|' || node_type || '|' || slug || '|' || title || '|' ||
             publication_status || '|' || visibility || '|' || position::text || '|' ||
             md5(metadata::text)) AS f
       FROM content_nodes
      WHERE metadata->>'samplePackId' = $1 AND deleted_at IS NULL
      ORDER BY id`,
    [SAMPLE_PACK_ID],
  );
  const links = await query<{ f: string }>(
    `SELECT (cl.parent_id::text || '>' || cl.child_id::text || '|' || cl.relation || '|' || cl.position::text) AS f
       FROM content_links cl
       JOIN content_nodes p ON p.id = cl.parent_id
      WHERE p.metadata->>'samplePackId' = $1
      ORDER BY cl.parent_id, cl.child_id, cl.relation`,
    [SAMPLE_PACK_ID],
  );
  return [...nodes.map((n) => n.f), "--", ...links.map((l) => l.f)].join("\n");
}

async function counts(): Promise<Record<string, number>> {
  const rows = await query<{ node_type: string; n: string }>(
    `SELECT node_type, count(*)::text AS n FROM content_nodes
      WHERE metadata->>'samplePackId' = $1 AND deleted_at IS NULL GROUP BY node_type`,
    [SAMPLE_PACK_ID],
  );
  return Object.fromEntries(rows.map((r) => [r.node_type, Number(r.n)]));
}

/** Non-sample content, fingerprinted. Must be byte-identical before and after re-seeding. */
async function foreignFingerprint(): Promise<string> {
  const rows = await query<{ f: string }>(
    `SELECT (id::text || '|' || node_type || '|' || slug || '|' || publication_status || '|' ||
             visibility || '|' || position::text || '|' || md5(metadata::text) || '|' ||
             coalesce(deleted_at::text,'-')) AS f
       FROM content_nodes
      WHERE metadata->>'samplePackId' IS DISTINCT FROM $1
      ORDER BY id`,
    [SAMPLE_PACK_ID],
  );
  const links = await query<{ f: string }>(
    `SELECT (cl.parent_id::text || '>' || cl.child_id::text || '|' || cl.relation || '|' || cl.position::text) AS f
       FROM content_links cl
       JOIN content_nodes p ON p.id = cl.parent_id
      WHERE p.metadata->>'samplePackId' IS DISTINCT FROM $1
      ORDER BY cl.parent_id, cl.child_id, cl.relation`,
    [SAMPLE_PACK_ID],
  );
  return [...rows.map((r) => r.f), "--", ...links.map((l) => l.f)].join("\n");
}

async function main(): Promise<void> {
  section("Seeded state");
  const c0 = await counts();
  check("pack is seeded: 2 projects", c0.project === 2);
  check("pack is seeded: 10 credentials", c0.credential === 10);
  check("pack is seeded: 4 programmes", c0.programme === 4);
  check("pack is seeded: 30 sections", c0.section === 30);
  check("pack is seeded: 30 subsections", c0.subsection === 30);
  check("pack is seeded: 60 units", c0.unit === 60);

  const before = await fingerprint();
  const foreignBefore = await foreignFingerprint();

  // --- 18. IDEMPOTENCY: re-run the REAL seed script, not a re-implementation ---
  // Invoked as the node binary + the exact args `npm run seed:sample-content` uses,
  // rather than shelling out to npm: spawning `npm.cmd` without a shell is EINVAL on
  // Windows/Node 24, and going through a shell buys nothing here. This IS the seed.
  section("Idempotency (re-running the real seed script)");
  execFileSync(
    process.execPath,
    ["--env-file=.env.local", "--import", "tsx", "scripts/seed-sample-content.mts"],
    { stdio: "pipe", cwd: process.cwd() },
  );

  const after = await fingerprint();
  const c1 = await counts();
  check("18a. re-seeding creates no duplicate nodes", JSON.stringify(c0) === JSON.stringify(c1),
    `${JSON.stringify(c0)} -> ${JSON.stringify(c1)}`);
  check("18b. re-seeding leaves the pack byte-identical (nodes, links, order, metadata)", before === after);

  const dupLinks = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM (
       SELECT parent_id, child_id, relation FROM content_links
       GROUP BY parent_id, child_id, relation HAVING count(*) > 1) d`,
  );
  check("18c. no duplicate links anywhere in content_links", Number(dupLinks[0].n) === 0);

  const dupAssess = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM content_nodes
      WHERE metadata->>'samplePackId' = $1 AND metadata->>'unit_type' = 'mcq'
        AND jsonb_array_length(metadata#>'{mcq,questions}') <> 5`,
    [SAMPLE_PACK_ID],
  );
  check("18d. every sample MCQ still has exactly 5 questions (no duplication)", Number(dupAssess[0].n) === 0);

  // --- 19/30. Existing Days 1-6 seed content untouched -------------------------
  section("Existing content is untouched");
  check("19a. non-sample content is byte-identical after re-seeding", foreignBefore === await foreignFingerprint());
  const day1 = await query<{ slug: string }>(
    `SELECT slug FROM content_nodes WHERE id IN (
       'a0000000-0000-0000-0000-000000000001',
       'c0000000-0000-0000-0000-000000000001',
       'b0000000-0000-0000-0000-000000000001',
       'f0000000-0000-0000-0000-000000000003') AND deleted_at IS NULL ORDER BY slug`,
  );
  check("19b. Day 1/3/4 project, credential, programme and MCQ unit all still present", day1.length === 4);
  const day4Mcq = await query<{ n: string }>(
    `SELECT jsonb_array_length(metadata#>'{mcq,questions}')::text AS n FROM content_nodes
      WHERE id = 'f0000000-0000-0000-0000-000000000003'`,
  );
  check("19c. Day 4 seeded MCQ payload still intact (2 questions)", Number(day4Mcq[0].n) === 2);

  // --- Learner read paths through the real services ---------------------------
  section("Learner read paths");
  const cat = await listPublishedCredentials();
  const catSlugs = new Set(cat.map((c) => c.slug));
  check("catalogue returns all 10 sample credentials", SAMPLE_PACK.credentials.every((c) => catSlugs.has(c.slug)));
  check("catalogue still returns the pre-existing Day 1 credential",
    catSlugs.has("advanced-design-of-sustainable-cities"));
  const progs = await listPublishedProgrammes();
  check("programme list returns all 4 sample programmes",
    SAMPLE_PACK.programmes.every((p) => progs.some((q) => q.slug === p.slug)));
  const gwe = progs.find((p) => p.slug === "sample-green-workplace-essentials");
  check("programme page lists its credentials in the authored order",
    !!gwe && gwe.credentials.map((c) => c.code).join(",") === "BMS-SUS-101,BMS-CLI-101,BMS-ENE-101,BMS-RWR-101",
    gwe ? gwe.credentials.map((c) => c.code).join(",") : "missing");

  // --- Answer key never crosses the learner boundary ---------------------------
  // A FRESH synthetic learner, removed in `finally` — the seeded learner is shared, so
  // enrolling them here would leak an enrolment into every other suite's view of the DB.
  section("Answer-key privacy (real player read path)");
  const target = SAMPLE_PACK.credentials[0];
  const [learner] = await query<{ id: string }>(
    `INSERT INTO users (email, display_name, role) VALUES ($1,$2,'learner') RETURNING id`,
    [`itest-sample-${process.pid}-${Date.now()}@boostmyskills.test`, "Sample ITest Learner"],
  );
  try {
    await query(`INSERT INTO enrollments (user_id, node_id, status) VALUES ($1,$2,'active')`,
      [learner.id, target.id]);
    const pd = await getCredentialPlayer(learner.id, target.slug);
    check("enrolled learner can open the sample player", pd !== null);
    check("player renders 3 sections / 1 subsection / 2 units each, in order",
      !!pd && pd.sections.length === 3 &&
        pd.sections.every((s) => s.subsections.length === 1 && s.subsections[0].units.length === 2));

    const mcqRow = await query<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM content_nodes WHERE slug = 'sample-sus-101-u-3-2'`);
    const mcq = readMcqContent(mcqRow[0].metadata)!;
    const safe = toLearnerSafeMcq(mcq);
    const safeJson = JSON.stringify(safe);
    check("server-side payload HAS the answer key", mcq.questions.every((q) => q.correctOptionIds.length === 1));
    check("learner-safe payload does NOT contain the answer key",
      !safeJson.includes("correct") && !safeJson.includes("explanation"));
    check("learner-safe payload still has all 5 questions and 4 options each",
      safe.questions.length === 5 && safe.questions.every((q) => q.options.length === 4));
  } finally {
    await query(`DELETE FROM enrollments WHERE user_id = $1`, [learner.id]);
    await query(`DELETE FROM users       WHERE id      = $1`, [learner.id]);
  }

  summarize("sample-content integration");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
