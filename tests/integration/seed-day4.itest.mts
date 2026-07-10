// Regression for D4-CODEX-003: the Day 4 seed must be ATOMIC and VERIFIED — it
// fails non-zero when its Day 3 prerequisites are absent/incorrect and leaves no
// partial update, and it is idempotent on the valid path.
//
// Runs entirely inside a THROWAWAY schema on a dedicated client (its own
// search_path), so the real `public` dev schema is never touched. The schema is
// dropped in finally.
//
// Run: node --env-file=.env.local --import tsx tests/integration/seed-day4.itest.mts

import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { check, section, summarize } from "./harness.mts";

const READ = "f0000000-0000-0000-0000-000000000001";
const VIDEO = "f0000000-0000-0000-0000-000000000002";
const MCQ = "f0000000-0000-0000-0000-000000000003";
const MC01 = "c0000000-0000-0000-0000-000000000001";

async function main(): Promise<void> {
  const [m001, m002, m003, day1, day3, day4] = await Promise.all([
    readFile(path.resolve("db/migrations/001_core_schema.sql"), "utf8"),
    readFile(path.resolve("db/migrations/002_day3_enrolment_progress.sql"), "utf8"),
    readFile(path.resolve("db/migrations/003_day4_assessment.sql"), "utf8"),
    readFile(path.resolve("db/seeds/day1_seed.sql"), "utf8"),
    readFile(path.resolve("db/seeds/day3_units_seed.sql"), "utf8"),
    readFile(path.resolve("db/seeds/day4_unit_content_seed.sql"), "utf8"),
  ]);

  const schema = `seed_test_${randomUUID().slice(0, 8)}`;
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  async function payloadCount(): Promise<number> {
    const r = await client.query(
      `SELECT count(*)::int AS n FROM content_nodes
        WHERE id IN ($1,$2,$3) AND (metadata ? 'reading' OR metadata ? 'video' OR metadata ? 'mcq')`,
      [READ, VIDEO, MCQ],
    );
    return r.rows[0].n;
  }
  async function runDay4(): Promise<{ threw: boolean; message: string }> {
    try {
      await client.query(day4);
      return { threw: false, message: "" };
    } catch (e) {
      return { threw: true, message: e instanceof Error ? e.message : String(e) };
    }
  }

  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    // Build the schema in the temp namespace (001/002/003 are additive + idempotent).
    await client.query(m001);
    await client.query(m002);
    await client.query(m003);

    section("Missing Day 3 target units -> Day 4 seed FAILS and leaves no partial update:");
    await client.query(day1); // Day 1 only: MC01 + sections exist, but NO Day 3 units/subsection
    const before = await payloadCount();
    const missing = await runDay4();
    check("Day 4 seed threw (non-zero) when Day 3 units absent", missing.threw === true);
    check("failure names a prerequisite", /prerequisite/i.test(missing.message));
    check("no partial payload attached", (await payloadCount()) === before && before === 0);

    section("Valid Day 1 -> Day 3 -> Day 4 path attaches exactly three payloads:");
    await client.query(day3); // now the subsection + 3 units exist
    const okRun = await runDay4();
    check("Day 4 seed succeeds with valid prerequisites", okRun.threw === false);
    check("exactly 3 payload units attached", (await payloadCount()) === 3);
    const shapes = await client.query(
      `SELECT
         bool_or(id = $1 AND metadata ? 'reading') AS reading,
         bool_or(id = $2 AND metadata ? 'video') AS video,
         bool_or(id = $3 AND jsonb_array_length(COALESCE(metadata#>'{mcq,questions}','[]'::jsonb)) = 2) AS mcq
       FROM content_nodes WHERE id IN ($1,$2,$3)`,
      [READ, VIDEO, MCQ],
    );
    check("reading payload on reading unit", shapes.rows[0].reading === true);
    check("video payload on video unit", shapes.rows[0].video === true);
    check("mcq payload (2 questions) on mcq unit", shapes.rows[0].mcq === true);

    section("Re-running the valid Day 4 seed is idempotent (no duplicates, same state):");
    const nodesBefore = (await client.query(`SELECT count(*)::int AS n FROM content_nodes`)).rows[0].n;
    const linksBefore = (await client.query(`SELECT count(*)::int AS n FROM content_links`)).rows[0].n;
    const rerun = await runDay4();
    check("second run succeeds", rerun.threw === false);
    check("still exactly 3 payload units", (await payloadCount()) === 3);
    check("no new content_nodes rows", (await client.query(`SELECT count(*)::int AS n FROM content_nodes`)).rows[0].n === nodesBefore);
    check("no new content_links rows", (await client.query(`SELECT count(*)::int AS n FROM content_links`)).rows[0].n === linksBefore);

    section("Missing target CREDENTIAL -> Day 4 seed FAILS with no partial update:");
    // Soft-delete the target credential; the seed must refuse.
    await client.query(`UPDATE content_nodes SET metadata = metadata - 'reading' WHERE id = $1`, [READ]);
    await client.query(`UPDATE content_nodes SET metadata = metadata - 'video' WHERE id = $1`, [VIDEO]);
    await client.query(`UPDATE content_nodes SET metadata = metadata - 'mcq' WHERE id = $1`, [MCQ]);
    await client.query(`UPDATE content_nodes SET deleted_at = now() WHERE id = $1`, [MC01]);
    const noCred = await runDay4();
    check("Day 4 seed threw when credential missing", noCred.threw === true);
    check("failure names credential prerequisite", /credential/i.test(noCred.message));
    check("no payload re-attached while credential missing", (await payloadCount()) === 0);
  } finally {
    await client.query(`SET search_path TO public`).catch(() => {});
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await client.end();
  }

  summarize("seed-day4");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
