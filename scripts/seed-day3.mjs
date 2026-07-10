// scripts/seed-day3.mjs
// Loads db/seeds/day3_units_seed.sql (additive, idempotent). Extends MC01 with a
// section > subsection > unit substructure for progress rollups.
// Run with: node --env-file=.env.local scripts/seed-day3.mjs
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const seedFile = join(__dirname, "..", "db", "seeds", "day3_units_seed.sql");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    "ERROR: DATABASE_URL is not set (use: node --env-file=.env.local scripts/seed-day3.mjs)",
  );
  process.exit(1);
}

const client = new pg.Client({ connectionString: databaseUrl });

async function main() {
  await client.connect();
  const sql = await readFile(seedFile, "utf8");
  console.log("> seeding db/seeds/day3_units_seed.sql");
  await client.query(sql);

  const { rows } = await client.query(
    `SELECT node_type, count(*)::int AS n
       FROM content_nodes
      WHERE node_type IN ('subsection', 'unit')
      GROUP BY node_type ORDER BY node_type`,
  );
  console.log("Seed complete. Day 3 structural nodes:");
  for (const r of rows) console.log(`   ${r.node_type}: ${r.n}`);
}

main()
  .catch((err) => {
    console.error(`DAY3 SEED FAILED:\n${err.message}`);
    process.exit(1);
  })
  .finally(() => client.end());
