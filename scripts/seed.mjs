// scripts/seed.mjs
// Loads db/seeds/day1_seed.sql. Run with: node --env-file=.env.local scripts/seed.mjs
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const seedFile = join(__dirname, "..", "db", "seeds", "day1_seed.sql");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is not set (use: node --env-file=.env.local scripts/seed.mjs)");
  process.exit(1);
}

const client = new pg.Client({ connectionString: databaseUrl });

async function main() {
  await client.connect();
  const sql = await readFile(seedFile, "utf8");
  console.log("> seeding db/seeds/day1_seed.sql");
  await client.query(sql);

  const { rows } = await client.query(
    `SELECT node_type, count(*)::int AS n FROM content_nodes GROUP BY node_type ORDER BY node_type`,
  );
  console.log("Seed complete. content_nodes by type:");
  for (const r of rows) console.log(`   ${r.node_type}: ${r.n}`);
}

main()
  .catch((err) => {
    console.error(`SEED FAILED:\n${err.message}`);
    process.exit(1);
  })
  .finally(() => client.end());
