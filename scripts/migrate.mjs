// scripts/migrate.mjs
// Applies db/migrations/*.sql in ascending order, tracked in schema_migrations.
// The RUNNER owns the transaction: each migration's normalized body and its
// schema_migrations insert commit atomically (see scripts/migrateCore.mjs).
// Run with: node --env-file=.env.local scripts/migrate.mjs
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { applyMigration } from "./migrateCore.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(__dirname, "..", "db", "migrations");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is not set (use: node --env-file=.env.local scripts/migrate.mjs)");
  process.exit(1);
}

const client = new pg.Client({ connectionString: databaseUrl });

async function main() {
  await client.connect();

  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename    text PRIMARY KEY,
      applied_at  timestamptz NOT NULL DEFAULT now()
    );
  `);

  const applied = new Set(
    (await client.query("SELECT filename FROM schema_migrations")).rows.map((r) => r.filename),
  );

  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`= skip   ${file} (already applied)`);
      continue;
    }
    const sql = await readFile(join(migrationsDir, file), "utf8");
    console.log(`> apply  ${file}`);
    try {
      // Runner-owned atomic apply: normalized body + schema_migrations insert
      // commit/roll back together on one client.
      await applyMigration(client, file, sql);
      count++;
    } catch (err) {
      console.error(`FAILED on ${file}:\n${err.message}`);
      process.exit(1);
    }
  }

  console.log(count === 0 ? "Nothing to migrate. Schema up to date." : `Applied ${count} migration(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => client.end());
