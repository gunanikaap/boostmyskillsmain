// Day 9 — the migration dry-run. READ-ONLY BY CONSTRUCTION.
//
// This module imports NO database pool, NO Clerk client and NO mail client. It cannot
// mutate application data, write to Clerk, or send an email, because it has no way to
// reach any of them. A test asserts exactly that against this file's own source text, so
// the guarantee cannot rot.
//
// WHAT IT ACTUALLY PROVES
//
//   * Course content: REAL. The 3 OLX archives on disk are parsed with the SAME Day 8
//     archive-safety gate and parser the admin importer uses, so the per-course counts are
//     genuinely derived, deterministic, and re-derivable by anyone.
//   * URLs: REAL. Counts come from the machine-extracted audit catalogue.
//   * Everything learner-side: UNAVAILABLE. There is no relational dump, so every count is
//     null and every category carries its blockers and the exact files needed.
//
// DETERMINISM: no clock, no randomness, no network. Same inputs -> byte-identical report.

import { validateArchiveBytes } from "@/lib/olx/import/archiveSafety";
import { parseOlxToPlan } from "@/lib/olx/import/courseParser";
import { LEGACY_COURSE_URLS, LEGACY_PROGRAMME_URLS, TEST_COURSE_KEY } from "@/lib/redirects/redirectCatalogue";
import { buildCourseKey, deterministicSourceId } from "./mappers";
import {
  REQUIRED_RELATIONAL_SOURCES,
  SOURCE_PATHS,
  inspectSource,
  listAnalysisDataFiles,
  listAnalysisProseFiles,
  listOlxArchives,
  readOlxArchive,
  resolveSourceRoot,
} from "./sourceReaders";
import type {
  CategoryResult,
  DryRunReport,
  MigrationCategory,
  OlxCourseFinding,
  SourceFileStatus,
} from "./types";

/** The 80 real course keys the 2026-06-30 audit found live, for cross-referencing. */
const AUDITED_COURSE_KEYS = new Set(LEGACY_COURSE_URLS.map((c) => c.courseKey));

const CLERK_BLOCKER =
  "B2: no Clerk migration strategy exists — no Clerk model, no user-id mapping logic, and the password-hasher distribution is unknown.";
const RELATIONAL_BLOCKER =
  "B1: no LMS relational dump is available. openedx_mongo_prod.archive is a modulestore (content-only) dump; analysis_outputs contains prose, not data.";

/** A category with no source at all. Counts are null — never 0. */
function unavailable(
  category: MigrationCategory,
  notes: string,
  extraBlockers: string[] = [],
  requiredSourceFiles: string[] = [],
): CategoryResult {
  return {
    category,
    sourceKind: "unavailable",
    detected: null,
    mappable: null,
    unmappable: null,
    skipped: null,
    unknown: null,
    warnings: [],
    errors: [],
    blockers: [RELATIONAL_BLOCKER, ...extraBlockers],
    requiredSourceFiles,
    notes,
  };
}

/** Parse every real OLX archive found. Deterministic: archives are read in sorted order. */
export function readOlxCourses(root: string): OlxCourseFinding[] {
  const out: OlxCourseFinding[] = [];
  for (const archive of listOlxArchives(root)) {
    let bytes: Uint8Array;
    try {
      bytes = readOlxArchive(root, archive);
    } catch (err) {
      out.push(emptyFinding(archive, `unreadable: ${err instanceof Error ? err.message : "error"}`));
      continue;
    }

    // The SAME hardened gate the admin importer uses — a malformed or hostile reference
    // archive is rejected here exactly as it would be on upload.
    const validated = validateArchiveBytes(bytes, archive, "application/gzip");
    if (!validated.ok) {
      out.push(emptyFinding(archive, `rejected by archive safety: ${validated.code}`));
      continue;
    }
    const parsed = parseOlxToPlan(validated.entries);
    if (!parsed.ok) {
      out.push(emptyFinding(archive, `parse failed: ${parsed.code}`));
      continue;
    }

    const plan = parsed.plan;
    // The FULL composite key — the bare `course` attribute is only a course number and
    // would collide across orgs/runs and fail to join to the audited URLs.
    const courseKey = buildCourseKey(plan.courseOrg, plan.courseId, plan.courseRunUrlName);
    out.push({
      archive,
      courseKey,
      courseNumber: plan.courseId,
      courseOrg: plan.courseOrg,
      courseRun: plan.courseRunUrlName,
      courseTitle: plan.courseTitle,
      deterministicSourceId: deterministicSourceId("open_edx_olx", "course", courseKey),
      matchesAuditedLiveCourse: courseKey !== null && AUDITED_COURSE_KEYS.has(courseKey),
      sections: plan.counts.sections,
      subsections: plan.counts.subsections,
      units: plan.counts.units,
      readingUnits: plan.counts.readingUnits,
      videoUnits: plan.counts.videoUnits,
      mcqUnits: plan.counts.mcqUnits,
      unsupportedUnits: plan.counts.unsupportedUnits,
      staticReferences: plan.counts.staticReferences,
      pdfReferences: plan.counts.pdfReferences,
      warnings: plan.counts.warnings,
      parseError: null,
    });
  }
  return out;
}

function emptyFinding(archive: string, parseError: string): OlxCourseFinding {
  return {
    archive,
    courseKey: null,
    courseNumber: null,
    courseOrg: null,
    courseRun: null,
    courseTitle: null,
    deterministicSourceId: null,
    matchesAuditedLiveCourse: false,
    sections: 0,
    subsections: 0,
    units: 0,
    readingUnits: 0,
    videoUnits: 0,
    mcqUnits: 0,
    unsupportedUnits: 0,
    staticReferences: 0,
    pdfReferences: 0,
    warnings: 0,
    parseError,
  };
}

/**
 * Run the dry-run. Performs NO mutation of any kind.
 *
 * `sourceRoot` defaults to MIGRATION_SOURCE_ROOT (or the repo's parent). Injectable so
 * tests can point it at a fixture directory and at a deliberately-empty one.
 */
export function runMigrationDryRun(sourceRoot: string = resolveSourceRoot()): DryRunReport {
  const sourcesInspected: SourceFileStatus[] = [
    inspectSource(sourceRoot, SOURCE_PATHS.olxSamples, "Real OLX course archives (content source)"),
    inspectSource(sourceRoot, SOURCE_PATHS.mongoArchive, "Open edX Mongo dump — modulestore/content only, NOT learner data"),
    inspectSource(sourceRoot, SOURCE_PATHS.analysisIntegrated, "Integrated analysis output"),
    inspectSource(sourceRoot, SOURCE_PATHS.auditSystem, "System/URL audit"),
  ];
  const sourcesMissing = sourcesInspected.filter((s) => !s.present).map((s) => s.path);

  const analysisDataFiles = listAnalysisDataFiles(sourceRoot);
  const analysisProseFiles = listAnalysisProseFiles(sourceRoot);
  const olxCourses = readOlxCourses(sourceRoot);

  // Machine-readable files are only a signal for manual review. Day 9 has no approved
  // LMS/Credentials learner dataset schema or source manifest, so an arbitrary .json/.csv
  // must not turn a blocked learner migration into a possible one.
  const hasPotentialRelationalSource = analysisDataFiles.length > 0;

  const categories: CategoryResult[] = [];

  // --- Learner-side categories: all UNAVAILABLE ---------------------------
  categories.push(
    unavailable(
      "learners",
      hasPotentialRelationalSource
        ? "Machine-readable file(s) were found under analysis_outputs/integrated, but Day 9 has no approved LMS/Credentials learner dataset or source manifest. Keep this category blocked until the files are reviewed and mapped explicitly."
        : "No approved LMS/Credentials learner dataset is available. analysis_outputs/integrated holds prose only " +
            `(${analysisProseFiles.length} .md file(s), 0 data files). The Mongo archive is a content dump.`,
      [],
      [...REQUIRED_RELATIONAL_SOURCES.slice(0, 2)],
    ),
    unavailable(
      "openedx_user_ids",
      "auth_user.id is documented as the primary learner identifier, but zero values are available. " +
        "The only real integer ids in the Mongo dump are modulestore `edited_by` AUTHOR ids, which are not learners.",
      [],
      ["edxapp: auth_user"],
    ),
    unavailable(
      "clerk_identity_mapping",
      "Undesignable: with no learner records and no password-hasher distribution, neither a Clerk import " +
        "strategy nor an Open-edX-id -> Clerk-id mapping can be specified or tested.",
      [CLERK_BLOCKER],
      ["edxapp: auth_user (incl. password hasher distribution)", "An approved Clerk migration decision"],
    ),
    unavailable("enrolments", "No enrolment source exists.", [], ["edxapp: student_courseenrollment"]),
    unavailable("progress_completion", "No progress/completion source exists.", [], ["edxapp: completion / courseware_studentmodule"]),
    unavailable(
      "grades_pass_status",
      "Grading POLICY is available inside the OLX (grading_policy.json), but zero learner scores exist. " +
        "Per-course GRADE_CUTOFFS are unconfirmed.",
      [],
      ["edxapp: grades_persistentcoursegrade"],
    ),
    unavailable("certificates", "No issued-certificate source exists.", [], ["edxapp: certificates_generatedcertificate"]),
    unavailable(
      "certificate_verification_uuids",
      "B3: the URL shape /certificates/<uuid> is CONFIRMED against a real issued certificate, and this platform " +
        "already serves that exact shape — but zero verify_uuid VALUES are available, so preservation cannot be " +
        "proven against real UUIDs. Format is documented: verify_uuid, 32-char lowercase hex. " +
        "Note verify_uuid, download_uuid and the Credentials UserCredential.uuid are three DISTINCT id spaces.",
      ["B3: no certificate UUID dataset — a P0 blocker for URL preservation."],
      ["edxapp: certificates_generatedcertificate.verify_uuid", "credentials: UserCredential.uuid"],
    ),
  );

  // --- Content categories: REAL --------------------------------------------
  const parsedOk = olxCourses.filter((c) => c.parseError === null);
  const parseFailed = olxCourses.filter((c) => c.parseError !== null);
  const mappableCourses = parsedOk.filter((c) => c.deterministicSourceId !== null);

  categories.push({
    category: "course_content_mappings",
    sourceKind: olxCourses.length > 0 ? "real_source" : "unavailable",
    detected: olxCourses.length > 0 ? olxCourses.length : null,
    mappable: olxCourses.length > 0 ? mappableCourses.length : null,
    unmappable: olxCourses.length > 0 ? olxCourses.length - mappableCourses.length : null,
    skipped: olxCourses.length > 0 ? 0 : null,
    unknown: olxCourses.length > 0 ? parseFailed.length : null,
    warnings:
      olxCourses.length > 0
        ? [
            `Only ${olxCourses.length} OLX archive(s) are available. The audit counts 80 live public courses ` +
              `and the Mongo dump reports 86 modulestore active_versions — so this is a SAMPLE, not full coverage (blocker B9).`,
            `${parsedOk.filter((c) => c.matchesAuditedLiveCourse).length} of ${parsedOk.length} parsed archive(s) ` +
              `cross-reference to an audited live course-about URL by full course key.`,
          ]
        : [],
    errors: parseFailed.map((c) => `${c.archive}: ${c.parseError}`),
    blockers:
      olxCourses.length > 0
        ? ["B9: OLX is available for a small sample of courses only; the remaining courses' OLX has not been exported."]
        : ["No OLX archive is available at all."],
    requiredSourceFiles: ["A full OLX export for every course to be migrated"],
    notes:
      olxCourses.length > 0
        ? "REAL: each archive was validated by the Day 8 archive-safety gate and parsed by the Day 8 parser — " +
          "the same code the admin importer runs. Counts below are derived, not quoted."
        : "No OLX archives found under the source root.",
  });

  categories.push(
    unavailable(
      "programme_mappings",
      "Programme membership (which credentials belong to which programme) has no source: " +
        "catalog.Program / ProgramCertificate are named in the schema docs but zero rows are available. " +
        "The 13 programme UUIDs come from the URL audit, not from a data export.",
      [],
      ["credentials/catalog: Program + ProgramCourseRun"],
    ),
  );

  // --- URL categories: REAL (from the audit catalogue) ---------------------
  const nonTestCourses = LEGACY_COURSE_URLS.filter((c) => c.courseKey !== TEST_COURSE_KEY);
  categories.push({
    category: "public_course_urls",
    sourceKind: "real_source",
    detected: LEGACY_COURSE_URLS.length,
    // Mappable requires the course -> credential decision, which does not exist.
    mappable: 0,
    unmappable: nonTestCourses.length,
    skipped: LEGACY_COURSE_URLS.length - nonTestCourses.length,
    unknown: 0,
    warnings: [],
    errors: [],
    blockers: [
      "B4: the legacy-course -> Micro-Credential mapping decision does not exist, so no course URL can be mapped without guessing.",
      "B6: the test/dummy course course-v1:Tesst+T101+1999_T1 needs an employer decision.",
    ],
    requiredSourceFiles: ["An employer/content-team course -> Micro Credential mapping"],
    notes:
      "REAL: 80 live public course about URLs, machine-extracted from the 2026-06-30 audit. " +
      "See docs/ai-findings/day9_redirect_report.md.",
  });

  categories.push({
    category: "programme_uuid_urls",
    sourceKind: "real_source",
    detected: LEGACY_PROGRAMME_URLS.length,
    mappable: null,
    unmappable: null,
    skipped: null,
    unknown: 0,
    warnings: [
      "The real legacy shape is /dashboard/programs/<uuid> (login-protected), NOT a public /programs/<uuid>.",
    ],
    errors: [],
    blockers: [
      "B5: whether these UUID URLs were shared externally is unanswerable — no analytics or Search Console access.",
    ],
    requiredSourceFiles: ["Analytics/Search Console export, or an employer decision"],
    notes:
      "REAL: 13 programme UUID URLs from the audit. Mappability depends on the live database, so it is " +
      "resolved by the redirect importer (which found 1 exact title match), not by this read-only tool.",
  });

  categories.push({
    category: "certificate_urls",
    sourceKind: "analysis_summary",
    detected: null,
    mappable: null,
    unmappable: null,
    skipped: null,
    unknown: null,
    warnings: [],
    errors: [],
    blockers: ["B3: no certificate UUID dataset exists, so the number of URLs to preserve is unknown."],
    requiredSourceFiles: ["edxapp: certificates_generatedcertificate.verify_uuid"],
    notes:
      "The PATTERN is confirmed (public after logout, real certificate) and this platform already serves the " +
      "identical shape, so preservation needs no redirect. The COUNT is unknown — reported as null, not 0.",
  });

  // --- Assets / raw OLX ----------------------------------------------------
  const mongo = sourcesInspected.find((s) => s.path === SOURCE_PATHS.mongoArchive);
  categories.push({
    category: "static_assets_pdfs",
    sourceKind: mongo?.present ? "analysis_summary" : "unavailable",
    detected: null,
    mappable: null,
    unmappable: null,
    skipped: null,
    unknown: null,
    warnings: [
      "GridFS asset FILENAMES are unreviewed and may incidentally contain personal names — they must be " +
        "reviewed before any asset is republished.",
    ],
    errors: [],
    blockers: ["Assets are inside the un-restored Mongo archive; extraction is out of Day 9 scope."],
    requiredSourceFiles: ["Extracted GridFS assets (fs.files / fs.chunks)"],
    notes: mongo?.present
      ? "The Mongo archive is present and was ONLY stat()ed (it is gigabytes). Per-course /static and PDF " +
        "references ARE derived for real from the OLX sample below."
      : "Mongo archive not found under the source root.",
  });

  const totalStatic = parsedOk.reduce((n, c) => n + c.staticReferences, 0);
  const totalPdf = parsedOk.reduce((n, c) => n + c.pdfReferences, 0);
  categories.push({
    category: "raw_olx",
    sourceKind: olxCourses.length > 0 ? "real_source" : "unavailable",
    detected: olxCourses.length > 0 ? olxCourses.length : null,
    mappable: olxCourses.length > 0 ? parsedOk.length : null,
    unmappable: olxCourses.length > 0 ? parseFailed.length : null,
    skipped: olxCourses.length > 0 ? 0 : null,
    unknown: null,
    warnings:
      olxCourses.length > 0
        ? [`Sample references ${totalStatic} /static asset(s), of which ${totalPdf} are PDFs.`]
        : [],
    errors: [],
    blockers: ["B9: raw OLX exists for a small sample only."],
    requiredSourceFiles: ["Full OLX export"],
    notes: "REAL: archives on disk, validated and parsed.",
  });

  const blockers = dedupe(categories.flatMap((c) => c.blockers));
  const requiredSourceFiles = dedupe(categories.flatMap((c) => c.requiredSourceFiles));

  return {
    sourceRoot,
    sourcesInspected,
    sourcesMissing,
    categories,
    olxCourses,
    blockers,
    requiredSourceFiles,
    learnerMigrationPossible: false,
    usLl04Blocked: true,
  };
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)].sort();
}
