// Day 9 — migration dry-run tests.
//
// Proves the properties the brief demands of the dry-run: it runs, it is deterministic, it
// mutates nothing, it never touches Clerk or mail, it reports missing data as a BLOCKER
// instead of fabricating success, it excludes sensitive fields, and it fails safely on
// malformed input.
//
// The "no Clerk write / no mail / no DB" guarantees are asserted STRUCTURALLY, against the
// real import graph of lib/migration/*, rather than by mocking — a module that cannot
// reach a client cannot call it, and this test fails the moment someone adds the import.
//
// Run: node --import tsx tests/migration-dry-run.check.mts

import { readFileSync, readdirSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { runMigrationDryRun, readOlxCourses } from "@/lib/migration/dryRun";
import { renderDryRunReport, findForbiddenFields, US_L_04_BLOCKED_STATEMENT } from "@/lib/migration/report";
import {
  buildCourseKey,
  deterministicSourceId,
  idempotencyLookupSql,
  isCourseKey,
  redactForReport,
  sourceMetadataPatch,
  FORBIDDEN_PII_FIELDS,
} from "@/lib/migration/mappers";
import { resolveSourceRoot, listOlxArchives, listAnalysisDataFiles } from "@/lib/migration/sourceReaders";
import type { MigrationCategory } from "@/lib/migration/types";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

const MIGRATION_DIR = resolve("lib/migration");
const REAL_ROOT = resolveSourceRoot();

// ---------------------------------------------------------------------------
console.log("The command runs against the real source root:");
const report = runMigrationDryRun(REAL_ROOT);
{
  check("dry-run returns a report", typeof report === "object" && report !== null);
  check("report records the source root", report.sourceRoot === REAL_ROOT);
  check("report inspected at least 4 sources", report.sourcesInspected.length >= 4);
  check("rendering does not throw", typeof renderDryRunReport(report) === "string");
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Structural guarantee — the dry-run CANNOT write, call Clerk, or send mail:");
{
  const sources = readdirSync(MIGRATION_DIR)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({ file: f, text: readFileSync(join(MIGRATION_DIR, f), "utf8") }));

  check("lib/migration has source files to inspect", sources.length >= 4);

  const importLines = (text: string): string[] =>
    text.split(/\r?\n/).filter((l) => /^\s*import\s|require\(/.test(l));

  for (const { file, text } of sources) {
    const imports = importLines(text).join("\n");
    check(`${file}: imports no database pool`, !/from\s+["'][^"']*db\/pool["']/.test(imports));
    check(`${file}: imports no Clerk client`, !/clerk/i.test(imports));
    check(`${file}: imports no mail/email client`, !/nodemailer|sendgrid|postmark|["'][^"']*\bmail\b/i.test(imports));
    check(`${file}: imports no transaction helper`, !/db\/tx/.test(imports));
  }

  // No SQL write verb may appear as executable code anywhere in the module.
  for (const { file, text } of sources) {
    // Strip comments and template/quoted docs are fine; we look for write verbs followed by
    // a target, which is how a real statement reads.
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const writeVerb = /\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|TRUNCATE|DROP\s+TABLE|ALTER\s+TABLE)\b/i;
    check(`${file}: contains no SQL write statement`, !writeVerb.test(code));
  }

  // The only SQL in the module is the documented read-only idempotency lookup.
  check("the only SQL exposed is a SELECT", /^\s*SELECT\b/i.test(idempotencyLookupSql().trim()));
  check("idempotency lookup keys on the deterministic source id", idempotencyLookupSql().includes("source_id"));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Determinism — identical inputs produce identical output:");
{
  const a = runMigrationDryRun(REAL_ROOT);
  const b = runMigrationDryRun(REAL_ROOT);
  check("two runs are byte-identical (JSON)", JSON.stringify(a) === JSON.stringify(b));
  check("two rendered reports are byte-identical", renderDryRunReport(a) === renderDryRunReport(b));
  check("no timestamp leaked into the report", !/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(JSON.stringify(a)));
  check(
    "archives are processed in sorted (deterministic) order",
    JSON.stringify(a.olxCourses.map((c) => c.archive)) ===
      JSON.stringify([...a.olxCourses.map((c) => c.archive)].sort()),
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Every required category is present and correctly classified:");
{
  const expected: MigrationCategory[] = [
    "learners",
    "openedx_user_ids",
    "clerk_identity_mapping",
    "enrolments",
    "progress_completion",
    "grades_pass_status",
    "certificates",
    "certificate_verification_uuids",
    "course_content_mappings",
    "programme_mappings",
    "public_course_urls",
    "programme_uuid_urls",
    "certificate_urls",
    "static_assets_pdfs",
    "raw_olx",
  ];
  const present = new Set(report.categories.map((c) => c.category));
  for (const c of expected) check(`category present: ${c}`, present.has(c));
  check("no duplicate categories", present.size === report.categories.length);
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Missing data becomes a BLOCKER, never a fabricated zero:");
{
  const learnerCategories: MigrationCategory[] = [
    "learners",
    "openedx_user_ids",
    "enrolments",
    "progress_completion",
    "grades_pass_status",
    "certificates",
    "certificate_verification_uuids",
  ];
  for (const name of learnerCategories) {
    const c = report.categories.find((x) => x.category === name)!;
    check(`${name}: marked unavailable`, c.sourceKind === "unavailable");
    check(`${name}: detected is NULL, not 0`, c.detected === null);
    check(`${name}: carries at least one blocker`, c.blockers.length > 0);
    check(`${name}: names the source files required`, c.requiredSourceFiles.length > 0);
  }
  check("US-L-04 is reported blocked", report.usLl04Blocked === true);
  check("learner migration is reported impossible", report.learnerMigrationPossible === false);

  const rendered = renderDryRunReport(report);
  check("report prints UNAVAILABLE for learner counts", rendered.includes("detected=UNAVAILABLE"));
  check("report never prints a fabricated learner zero", !/learners\s+unavailable\s+detected=0/.test(rendered));
  check("report contains the exact US-L-04 statement", rendered.includes(US_L_04_BLOCKED_STATEMENT));
  check(
    "report states that no approved learner dataset was available",
    rendered.includes(
      "No approved LMS/Credentials learner dataset was available for Day 9 validation; therefore no real learner migration was attempted.",
    ),
  );
  check(
    "the exact required wording is used verbatim",
    US_L_04_BLOCKED_STATEMENT ===
      "US-L-04 remains blocked/post-Day-10. Day 9 proves dry-run tooling and mapping design only.",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Real course content is genuinely derived (not quoted):");
{
  const content = report.categories.find((c) => c.category === "course_content_mappings")!;
  const archives = listOlxArchives(REAL_ROOT);
  check("course content is sourced from real archives", content.sourceKind === "real_source");
  check("detected count equals the archives actually on disk", content.detected === archives.length);
  check("at least one real OLX archive was found", archives.length > 0);
  check("every archive parsed without error", report.olxCourses.every((c) => c.parseError === null));
  check("every parsed course produced a FULL composite key", report.olxCourses.every((c) => c.courseKey === null || isCourseKey(c.courseKey)));
  check(
    "course key is the composite, not the bare course number",
    report.olxCourses.every((c) => c.courseKey === null || c.courseNumber === null || c.courseKey !== c.courseNumber),
  );
  check("units were actually counted (non-zero content)", report.olxCourses.some((c) => c.units > 0));
  check(
    "the sample is honestly flagged as partial coverage",
    content.warnings.some((w) => w.includes("SAMPLE")) && content.blockers.some((b) => b.startsWith("B9")),
  );
  check(
    "OLX courses cross-reference to the audited live URL set",
    report.olxCourses.some((c) => c.matchesAuditedLiveCourse),
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Deterministic source-id strategy:");
{
  const key = buildCourseKey("UNIGE", "SC-MC03", "2026-T2");
  check("full course key is composed correctly", key === "course-v1:UNIGE+SC-MC03+2026-T2");
  check("a missing part yields null (no invented key)", buildCourseKey("UNIGE", null, "2026-T2") === null);
  check("a blank part yields null", buildCourseKey("UNIGE", "  ", "2026-T2") === null);
  check("isCourseKey accepts a real key", isCourseKey("course-v1:UGA+MC36v1+2024_01"));
  check("isCourseKey rejects a bare number", !isCourseKey("MC36v1"));

  const id1 = deterministicSourceId("open_edx_olx", "course", key);
  const id2 = deterministicSourceId("open_edx_olx", "course", key);
  check("same input yields the same source id", id1 === id2 && id1 !== null);
  check("source id embeds system + type + natural key", id1 === "open_edx_olx:course:course-v1:UNIGE+SC-MC03+2026-T2");
  check("different systems yield different ids", deterministicSourceId("open_edx_lms", "course", key) !== id1);
  check("different types yield different ids", deterministicSourceId("open_edx_olx", "user", key) !== id1);
  check("a missing natural key yields null, not a fabricated id", deterministicSourceId("open_edx_olx", "user", null) === null);
  check("a blank natural key yields null", deterministicSourceId("open_edx_olx", "user", "   ") === null);

  const patch = sourceMetadataPatch({ system: "open_edx_olx", sourceId: id1!, courseId: "SC-MC03", courseOrg: "UNIGE" });
  check("metadata patch nests under `source` (matches Day 8)", typeof patch.source === "object");
  check("metadata patch carries the deterministic source id", (patch.source as Record<string, unknown>).source_id === id1);
  check(
    "metadata patch uses the Day 8 system name",
    (patch.source as Record<string, unknown>).system === "open_edx_olx",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Sensitive fields are excluded / redacted:");
{
  const rendered = renderDryRunReport(report);
  check("rendered report references no forbidden field as data", findForbiddenFields(rendered).length === 0);
  check("rendered report contains no email address", !/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(rendered));
  check("rendered report contains no connection string", !/postgres(ql)?:\/\//i.test(rendered));
  // Look for a secret VALUE (an assignment), not the mere word. The report legitimately
  // says "password-hasher distribution" — that is a migration REQUIREMENT (which hashing
  // algorithm Open edX used decides whether Clerk can import hashes at all), not a secret.
  const secretAssignment = /\b(secret|password|passwd|api[_-]?key|access[_-]?key|token|bearer)\b\s*[:=]\s*\S/i;
  check("rendered report contains no secret assignment", !secretAssignment.test(rendered));
  check("the secret-assignment detector actually detects one", secretAssignment.test('api_key: "abc123"'));
  check("the detector tolerates the legitimate password-hasher requirement", !secretAssignment.test("password hasher distribution is unknown"));

  const redacted = redactForReport({
    id: "u1",
    email: "someone@example.com",
    username: "someone",
    full_name: "Some One",
    password_hash: "x",
    course_id: "course-v1:A+B+C",
  });
  check("redaction keeps non-identifying fields", redacted.id === "u1" && redacted.course_id === "course-v1:A+B+C");
  for (const field of ["email", "username", "full_name", "password_hash"]) {
    check(`redaction strips ${field}`, !(field in redacted));
  }
  check("FORBIDDEN_PII_FIELDS covers the obvious identifiers", ["email", "username", "password"].every((f) => (FORBIDDEN_PII_FIELDS as readonly string[]).includes(f)));

  // The leak detector must actually detect a leak.
  check("leak detector catches an injected email field", findForbiddenFields('  email: "a@b.com"').includes("email"));
  check("leak detector ignores ordinary prose", findForbiddenFields("this report carries no email at all").length === 0);
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Malformed / empty input fails safely:");
{
  const tmp = mkdtempSync(join(tmpdir(), "day9-migration-"));
  try {
    // 1. A completely empty source root.
    const empty = runMigrationDryRun(tmp);
    check("empty root does not throw", typeof empty === "object");
    check("empty root reports every source missing", empty.sourcesMissing.length === empty.sourcesInspected.length);
    check("empty root still reports US-L-04 blocked", empty.usLl04Blocked === true);
    check("empty root reports NO courses (null, not fabricated)", empty.categories.find((c) => c.category === "course_content_mappings")!.detected === null);
    check("empty root renders without throwing", typeof renderDryRunReport(empty) === "string");
    check("empty root leaks no forbidden field", findForbiddenFields(renderDryRunReport(empty)).length === 0);

    // 2. A malformed archive must be REJECTED, not crash the run.
    const olxDir = join(tmp, "olx_samples");
    mkdirSync(olxDir, { recursive: true });
    writeFileSync(join(olxDir, "garbage.tar.gz"), Buffer.from("this is definitely not a gzip stream"));
    const withGarbage = runMigrationDryRun(tmp);
    check("malformed archive does not throw", typeof withGarbage === "object");
    check("malformed archive is detected", withGarbage.olxCourses.length === 1);
    check("malformed archive is reported as an error, not parsed", withGarbage.olxCourses[0].parseError !== null);
    check(
      "malformed archive is rejected by the Day 8 safety gate",
      (withGarbage.olxCourses[0].parseError ?? "").includes("archive safety"),
    );
    check("malformed archive yields no fabricated course key", withGarbage.olxCourses[0].courseKey === null);
    check(
      "malformed archive surfaces in the category errors",
      withGarbage.categories.find((c) => c.category === "course_content_mappings")!.errors.length === 1,
    );

    // 3. A data file appearing under analysis is detected, but it is not treated as an
    //    approved learner dataset or a reason to unblock US-L-04.
    const analysisDir = join(tmp, "openedx_mongo_prod", "analysis_outputs", "integrated");
    mkdirSync(analysisDir, { recursive: true });
    writeFileSync(join(analysisDir, "learners.json"), "[]");
    check("a real data file is detected", listAnalysisDataFiles(tmp).includes("learners.json"));
    const withData = runMigrationDryRun(tmp);
    check(
      "an arbitrary data file does NOT unblock US-L-04",
      withData.learnerMigrationPossible === false && withData.usLl04Blocked === true,
    );
    check(
      "a newly-found data file is flagged for manual source review",
      withData.categories.find((c) => c.category === "learners")!.notes.includes("no approved LMS/Credentials learner dataset"),
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Read-only against the real reference data (nothing was modified):");
{
  const before = listOlxArchives(REAL_ROOT).map((a) => a);
  readOlxCourses(REAL_ROOT);
  const after = listOlxArchives(REAL_ROOT).map((a) => a);
  check("the OLX sample directory is unchanged", JSON.stringify(before) === JSON.stringify(after));
  check("the analysis directory still holds no data files", listAnalysisDataFiles(REAL_ROOT).length === 0);
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} migration-dry-run check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} migration-dry-run checks PASSED.`);
