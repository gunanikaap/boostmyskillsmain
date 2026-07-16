// Day 9 — redirect importer CLI.
//
//   npm run redirects:import              # DRY RUN (default) — reads only, writes nothing
//   npm run redirects:import -- --apply   # writes the planned rows to `redirects`
//
// DRY RUN IS THE DEFAULT. Without --apply this process performs SELECTs only; nothing in
// the database changes. --apply is idempotent (upsert on the UNIQUE old_path), so running
// it twice reports `unchanged` rather than duplicating rows.
//
// Follows the Day 8 CLI convention (scripts/olx-import.mts): .mts + tsx, --env-file for
// DATABASE_URL, no secret is printed.

import { buildRedirectPlan, applyRedirectPlan } from "@/lib/redirects/redirectImporter";
import { renderPlanReport } from "@/lib/redirects/redirectReport";
import { pool } from "@/lib/db/pool";

async function main() {
  const apply = process.argv.includes("--apply");

  const plan = await buildRedirectPlan();
  console.log(renderPlanReport(plan));
  console.log("");

  if (!apply) {
    console.log("DRY RUN — no database change was made. Re-run with --apply to write these rows.");
    return;
  }

  const result = await applyRedirectPlan(plan);
  console.log("APPLIED");
  console.log(`  inserted:  ${result.inserted}`);
  console.log(`  updated:   ${result.updated}`);
  console.log(`  unchanged: ${result.unchanged}`);
  if (result.rejected.length > 0) {
    console.log(`  REJECTED:  ${result.rejected.length}`);
    for (const r of result.rejected) console.log(`    ${r.source} — ${r.reason}`);
  }
}

main()
  .catch((err) => {
    console.error(`REDIRECT IMPORT FAILED: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
