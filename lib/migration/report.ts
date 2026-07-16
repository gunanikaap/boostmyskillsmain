// Day 9 — migration dry-run report rendering. PURE.
//
// Renders a DryRunReport as text. The rendering rule that matters: a null count prints as
// "UNAVAILABLE", never as "0". A reader must never be able to mistake "we have no source"
// for "we looked and found none".

import { FORBIDDEN_PII_FIELDS } from "./mappers";
import type { CategoryResult, DryRunReport } from "./types";

/** The exact status statement the Day 9 brief requires when learner data is unavailable. */
export const US_L_04_BLOCKED_STATEMENT =
  "US-L-04 remains blocked/post-Day-10. Day 9 proves dry-run tooling and mapping design only.";

const UNAVAILABLE = "UNAVAILABLE";

function count(value: number | null): string {
  return value === null ? UNAVAILABLE : String(value);
}

function categoryLine(c: CategoryResult): string {
  return (
    `  ${c.category.padEnd(31)} ${c.sourceKind.padEnd(18)} ` +
    `detected=${count(c.detected).padEnd(12)} mappable=${count(c.mappable).padEnd(12)} unmappable=${count(c.unmappable)}`
  );
}

export function renderDryRunReport(report: DryRunReport): string {
  const lines: string[] = [];

  lines.push("MIGRATION DRY-RUN (READ-ONLY)");
  lines.push("=============================");
  lines.push("");
  lines.push("This run made NO database change, NO Clerk write, and sent NO email.");
  lines.push("A count of UNAVAILABLE means NO APPROVED SOURCE DATA IS AVAILABLE — it does not mean zero.");
  lines.push(
    "No approved LMS/Credentials learner dataset was available for Day 9 validation; therefore no real learner migration was attempted.",
  );
  lines.push("");

  lines.push(`Source root: ${report.sourceRoot}`);
  lines.push("");
  lines.push("SOURCE FILES INSPECTED");
  for (const s of report.sourcesInspected) {
    const size = s.byteSize === null ? "" : ` (${formatBytes(s.byteSize)})`;
    lines.push(`  [${s.present ? "FOUND  " : "MISSING"}] ${s.path}${size}`);
    lines.push(`             ${s.description}`);
  }
  if (report.sourcesMissing.length > 0) {
    lines.push("");
    lines.push(`SOURCE FILES MISSING: ${report.sourcesMissing.join(", ")}`);
  }

  lines.push("");
  lines.push("CATEGORIES");
  for (const c of report.categories) lines.push(categoryLine(c));

  lines.push("");
  lines.push("REAL COURSE CONTENT (parsed from actual OLX archives)");
  if (report.olxCourses.length === 0) {
    lines.push("  none found");
  }
  for (const c of report.olxCourses) {
    if (c.parseError) {
      lines.push(`  ${c.archive}: ERROR — ${c.parseError}`);
      continue;
    }
    lines.push(`  ${c.archive}`);
    lines.push(`    course key : ${c.courseKey ?? UNAVAILABLE}`);
    lines.push(`    source id  : ${c.deterministicSourceId ?? UNAVAILABLE}`);
    lines.push(
      `    live audit : ${c.matchesAuditedLiveCourse ? "MATCHES an audited live course-about URL" : "no matching audited live course URL"}`,
    );
    lines.push(
      `    structure  : ${c.sections} section(s), ${c.subsections} subsection(s), ${c.units} unit(s)`,
    );
    lines.push(
      `    units      : ${c.readingUnits} reading, ${c.videoUnits} video, ${c.mcqUnits} mcq, ${c.unsupportedUnits} unsupported`,
    );
    lines.push(`    assets     : ${c.staticReferences} /static ref(s), ${c.pdfReferences} pdf ref(s)`);
  }

  lines.push("");
  lines.push("WARNINGS / ERRORS");
  for (const c of report.categories) {
    for (const w of c.warnings) lines.push(`  [warn]  ${c.category}: ${w}`);
    for (const e of c.errors) lines.push(`  [error] ${c.category}: ${e}`);
  }

  lines.push("");
  lines.push("BLOCKERS");
  for (const b of report.blockers) lines.push(`  - ${b}`);

  lines.push("");
  lines.push("REQUIRED SOURCE FILES (none of these are available today)");
  for (const f of report.requiredSourceFiles) lines.push(`  - ${f}`);

  lines.push("");
  lines.push("VERDICT");
  lines.push(`  Learner migration possible: ${report.learnerMigrationPossible ? "YES" : "NO"}`);
  if (report.usLl04Blocked) {
    lines.push(`  ${US_L_04_BLOCKED_STATEMENT}`);
  }

  return lines.join("\n");
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

/**
 * Self-check: does the rendered report leak anything it must not?
 *
 * Returns the offending field names. Used by the tests AND by the CLI, so the tool
 * refuses to print a report that mentions a forbidden field.
 */
export function findForbiddenFields(rendered: string): string[] {
  const hits: string[] = [];
  const lower = rendered.toLowerCase();
  for (const field of FORBIDDEN_PII_FIELDS) {
    // Match the field as a JSON-ish key or an assignment, not as ordinary prose — the
    // report legitimately explains that it must not carry these fields.
    const re = new RegExp(`["']?${field}["']?\\s*[:=]\\s*["'\\w@]`, "i");
    if (re.test(lower)) hits.push(field);
  }
  return hits;
}
