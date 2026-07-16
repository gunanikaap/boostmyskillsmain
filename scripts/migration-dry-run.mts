// Day 9 — migration dry-run CLI. READ-ONLY.
//
//   npm run migration:dry-run
//   npm run migration:dry-run -- --json
//
// Makes NO database change, NO Clerk write, and sends NO email. It does not even open a
// database connection: lib/migration/dryRun.ts imports no pool, no Clerk client and no
// mail client, and a test asserts that.
//
// Deterministic: identical inputs produce byte-identical output (no clock, no randomness).
// Exit code is 0 when the tool ran; a blocked migration is a REPORTED FACT, not a crash.

import { runMigrationDryRun } from "@/lib/migration/dryRun";
import { renderDryRunReport, findForbiddenFields } from "@/lib/migration/report";
import { resolveSourceRoot } from "@/lib/migration/sourceReaders";

function main(): void {
  const asJson = process.argv.includes("--json");
  const report = runMigrationDryRun(resolveSourceRoot());

  const rendered = asJson ? JSON.stringify(report, null, 2) : renderDryRunReport(report);

  // Refuse to print a report that mentions a forbidden learner field. This should be
  // impossible (no learner record is ever read), so it is a last-line assertion.
  const leaks = findForbiddenFields(rendered);
  if (leaks.length > 0) {
    console.error(`REFUSING TO PRINT: the report referenced forbidden field(s): ${leaks.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  console.log(rendered);
}

try {
  main();
} catch (err) {
  console.error(`MIGRATION DRY-RUN FAILED: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
