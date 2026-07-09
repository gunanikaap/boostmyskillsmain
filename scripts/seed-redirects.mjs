// scripts/seed-redirects.mjs
// Loads db/seeds/day2_redirects_seed.sql (additive, idempotent).
// Run with: node --env-file=.env.local scripts/seed-redirects.mjs
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const seedFile = join(__dirname, "..", "db", "seeds", "day2_redirects_seed.sql");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    "ERROR: DATABASE_URL is not set (use: node --env-file=.env.local scripts/seed-redirects.mjs)",
  );
  process.exit(1);
}

const client = new pg.Client({ connectionString: databaseUrl });

async function main() {
  await client.connect();
  const sql = await readFile(seedFile, "utf8");
  console.log("> seeding db/seeds/day2_redirects_seed.sql");
  await client.query(sql);

  const { rows } = await client.query(
    `SELECT old_path, new_path, redirect_type, is_active
       FROM redirects ORDER BY old_path`,
  );
  console.log(`Seed complete. redirects (${rows.length}):`);
  for (const r of rows) {
    console.log(`   ${r.old_path} -> ${r.new_path} (${r.redirect_type}${r.is_active ? "" : ", inactive"})`);
  }
}

main()
  .catch((err) => {
    console.error(`REDIRECT SEED FAILED:\n${err.message}`);
    process.exit(1);
  })
  .finally(() => client.end());
