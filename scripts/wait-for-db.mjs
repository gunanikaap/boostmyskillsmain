// scripts/wait-for-db.mjs
// Polls the database until it accepts connections (max ~30s).
// Run with: node --env-file=.env.local scripts/wait-for-db.mjs
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is not set");
  process.exit(1);
}

const deadline = Date.now() + 30_000;

async function tryConnect() {
  const client = new pg.Client({ connectionString: databaseUrl });
  try {
    await client.connect();
    await client.query("SELECT 1");
    await client.end();
    return true;
  } catch {
    try { await client.end(); } catch {}
    return false;
  }
}

async function main() {
  process.stdout.write("Waiting for database");
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (await tryConnect()) {
      console.log("\nDatabase is ready.");
      return;
    }
    if (Date.now() > deadline) {
      console.error("\nTimed out waiting for the database.");
      process.exit(1);
    }
    process.stdout.write(".");
    await new Promise((r) => setTimeout(r, 1000));
  }
}

main();
