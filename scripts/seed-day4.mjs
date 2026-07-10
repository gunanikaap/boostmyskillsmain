// scripts/seed-day4.mjs
// Loads db/seeds/day4_unit_content_seed.sql (additive, idempotent). Attaches
// playable reading/video/mcq content payloads to the three existing MC01 units.
// Run with: node --env-file=.env.local scripts/seed-day4.mjs
// Prereq: npm run seed && npm run seed:day3
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const seedFile = join(__dirname, "..", "db", "seeds", "day4_unit_content_seed.sql");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    "ERROR: DATABASE_URL is not set (use: node --env-file=.env.local scripts/seed-day4.mjs)",
  );
  process.exit(1);
}

const client = new pg.Client({ connectionString: databaseUrl });

async function main() {
  await client.connect();
  const sql = await readFile(seedFile, "utf8");
  console.log("> seeding db/seeds/day4_unit_content_seed.sql");
  await client.query(sql);

  const { rows } = await client.query(
    `SELECT slug,
            metadata->>'unit_type'                         AS unit_type,
            (metadata ? 'reading')                          AS has_reading,
            (metadata ? 'video')                            AS has_video,
            (metadata ? 'mcq')                              AS has_mcq,
            jsonb_array_length(COALESCE(metadata#>'{mcq,questions}', '[]'::jsonb)) AS mcq_questions
       FROM content_nodes
      WHERE id IN (
        'f0000000-0000-0000-0000-000000000001',
        'f0000000-0000-0000-0000-000000000002',
        'f0000000-0000-0000-0000-000000000003')
      ORDER BY slug`,
  );
  console.log("Day 4 unit content attached:");
  for (const r of rows) {
    const payload =
      r.unit_type === "reading"
        ? `reading=${r.has_reading}`
        : r.unit_type === "video"
          ? `video=${r.has_video}`
          : `mcq=${r.has_mcq} (${r.mcq_questions} questions)`;
    console.log(`   ${r.slug}: unit_type=${r.unit_type}, ${payload}`);
  }

  // Runner-side verification (belt-and-suspenders alongside the atomic SQL
  // assertions, D4-CODEX-003): exactly three payloads — one reading, one video,
  // one MCQ with >=1 question — must be present, or exit non-zero.
  const hasReading = rows.some((r) => r.unit_type === "reading" && r.has_reading);
  const hasVideo = rows.some((r) => r.unit_type === "video" && r.has_video);
  const hasMcq = rows.some((r) => r.unit_type === "mcq" && r.has_mcq && Number(r.mcq_questions) >= 1);
  if (rows.length !== 3 || !hasReading || !hasVideo || !hasMcq) {
    throw new Error(
      `Day 4 seed verification failed: expected 3 payload units (reading/video/mcq); ` +
        `got ${rows.length} rows (reading=${hasReading}, video=${hasVideo}, mcq=${hasMcq}).`,
    );
  }
}

main()
  .catch((err) => {
    console.error(`DAY4 SEED FAILED:\n${err.message}`);
    process.exit(1);
  })
  .finally(() => client.end());
