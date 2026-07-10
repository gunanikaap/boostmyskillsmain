// Production-module integration test: migration transaction atomicity.
// Imports the REAL runner core (scripts/migrateCore.mjs) and exercises:
//  - the transaction-wrapper normalizer against the actual 001 + 002 files,
//    a no-transaction migration, and an unsupported nested-transaction case;
//  - runner-owned atomic apply in an ISOLATED temp schema: success creates the
//    schema object AND the tracking row together; a deliberately failing
//    migration leaves NEITHER (rollback proven). 001 is never modified and the
//    real dev schema (public) is never touched.
//
// Run: node --env-file=.env.local --import tsx tests/integration/migrate.itest.mts

import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { stripOuterTransaction, splitStatements, applyMigration } from "../../scripts/migrateCore.mjs";
import { check, checkThrows, section, summarize } from "./harness.mts";

async function main(): Promise<void> {
  const m001 = await readFile(path.resolve("db/migrations/001_core_schema.sql"), "utf8");
  const m002 = await readFile(path.resolve("db/migrations/002_day3_enrolment_progress.sql"), "utf8");

  section("Transaction-wrapper normalizer (dollar-quote aware):");
  const n001 = stripOuterTransaction(m001);
  check("001 outer BEGIN stripped", n001.strippedBegin === true);
  check("001 outer COMMIT stripped", n001.strippedCommit === true);
  check("001 inner plpgsql BEGIN/END preserved", /\$\$\s*BEGIN/i.test(n001.sql) && /END;\s*\$\$/i.test(n001.sql));
  check("001 normalized body has no leading BEGIN statement", !/^\s*BEGIN\s*;/i.test(n001.sql));
  const n002 = stripOuterTransaction(m002);
  check("002 outer BEGIN/COMMIT stripped", n002.strippedBegin && n002.strippedCommit);
  check("002 inner CREATE INDEX preserved", /CREATE INDEX IF NOT EXISTS/i.test(n002.sql));

  const noTx = "CREATE TABLE demo_notx (id int);";
  const nn = stripOuterTransaction(noTx);
  check("no-transaction migration unchanged", nn.strippedBegin === false && nn.strippedCommit === false && nn.sql === noTx);

  check("splitStatements is dollar-quote aware (001 top-level stmts > 5)", splitStatements(m001).length > 5);

  const nested = "BEGIN;\nCREATE TABLE a (id int);\nBEGIN;\nCREATE TABLE b (id int);\nCOMMIT;";
  await checkThrows("unsupported nested transaction-control rejected", async () => stripOuterTransaction(nested));

  // ---- Isolated atomic-apply tests in a throwaway schema ----
  const schema = `mig_test_${randomUUID().slice(0, 8)}`;
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(`CREATE TABLE schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);

    section("Successful migration: schema object + tracking row committed together:");
    const okSql =
      "BEGIN;\nCREATE TABLE demo_ok (id int);\n" +
      "CREATE FUNCTION demo_fn() RETURNS int AS $$ BEGIN RETURN 1; END; $$ LANGUAGE plpgsql;\nCOMMIT;";
    await applyMigration(client, "900_ok.sql", okSql);
    const okTable = await client.query(
      `SELECT to_regclass($1) IS NOT NULL AS ok`,
      [`"${schema}".demo_ok`],
    );
    check("demo_ok table created", okTable.rows[0].ok === true);
    const okFn = await client.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'demo_fn'`);
    check("plpgsql function created (inner BEGIN/END survived)", okFn.rows[0].n === 1);
    const okTrack = await client.query(`SELECT count(*)::int AS n FROM schema_migrations WHERE filename = '900_ok.sql'`);
    check("tracking row recorded", okTrack.rows[0].n === 1);

    section("Rerun would skip (tracking row present):");
    const applied = new Set((await client.query(`SELECT filename FROM schema_migrations`)).rows.map((r) => r.filename));
    check("runner applied-set contains 900_ok.sql -> skip on rerun", applied.has("900_ok.sql"));

    section("Failing migration rolls back BOTH schema change and tracking row:");
    const badSql = "BEGIN;\nCREATE TABLE demo_bad (id int);\nINSERT INTO no_such_table_xyz VALUES (1);\nCOMMIT;";
    await checkThrows("failing migration throws", () => applyMigration(client, "901_bad.sql", badSql));
    const badTable = await client.query(`SELECT to_regclass($1) IS NULL AS gone`, [`"${schema}".demo_bad`]);
    check("demo_bad table NOT created (schema rolled back)", badTable.rows[0].gone === true);
    const badTrack = await client.query(`SELECT count(*)::int AS n FROM schema_migrations WHERE filename = '901_bad.sql'`);
    check("no tracking row for failed migration (atomic)", badTrack.rows[0].n === 0);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {});
    await client.end();
  }
  summarize("migration-atomicity integration");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
