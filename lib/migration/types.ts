// Day 9 — migration dry-run types.
//
// Types only (no runtime values), so this module is erasable and safe to import from the
// pure layers — the same discipline as lib/admin/builder/types.ts.
//
// THE CENTRAL RULE OF THIS MODULE
//
// `detected`, `mappable` and `unmappable` are `number | null`, and null means
// "UNAVAILABLE — no source". They are NEVER 0 for a missing source. A `0` would be read
// as "we looked and there are none", which is a factual claim we cannot make about, say,
// enrolments when no relational dump exists at all. The distinction between "verified
// zero" and "no data" is the whole point of this report.

/** Where a category's numbers came from — never blurred. */
export type SourceKind =
  /** Parsed from a real production artifact present on disk (e.g. an OLX archive). */
  | "real_source"
  /** A count quoted from an analysis document, not re-derived from data. */
  | "analysis_summary"
  /** Made-up data used only to exercise the mechanism. */
  | "synthetic_fixture"
  /** No source of any kind. Counts are null. */
  | "unavailable";

export type MigrationCategory =
  | "learners"
  | "openedx_user_ids"
  | "clerk_identity_mapping"
  | "enrolments"
  | "progress_completion"
  | "grades_pass_status"
  | "certificates"
  | "certificate_verification_uuids"
  | "course_content_mappings"
  | "programme_mappings"
  | "public_course_urls"
  | "programme_uuid_urls"
  | "certificate_urls"
  | "static_assets_pdfs"
  | "raw_olx";

/** One migration category's finding. */
export interface CategoryResult {
  category: MigrationCategory;
  sourceKind: SourceKind;
  /** Records found in the source. NULL = unavailable, never 0. */
  detected: number | null;
  /** Of `detected`, how many map deterministically onto this platform's model. */
  mappable: number | null;
  /** Of `detected`, how many cannot be mapped. */
  unmappable: number | null;
  /** Records skipped by an explicit rule (e.g. a flagged test course). */
  skipped: number | null;
  /** Records whose shape was not recognised. */
  unknown: number | null;
  warnings: string[];
  errors: string[];
  blockers: string[];
  /** Files that must be supplied before this category can be migrated for real. */
  requiredSourceFiles: string[];
  notes: string;
}

/** A source file/directory the dry-run looked for. */
export interface SourceFileStatus {
  path: string;
  present: boolean;
  kind: "directory" | "file" | "missing";
  /** Bytes — only stat'ed, never read into memory for large artifacts. */
  byteSize: number | null;
  description: string;
}

/** Per-course detail derived from a REAL OLX archive. */
export interface OlxCourseFinding {
  archive: string;
  /** The FULL composite key, e.g. course-v1:UNIGE+SC-MC03+2026-T2. Null if incomplete. */
  courseKey: string | null;
  /** The bare `course` attribute (a course NUMBER, not unique on its own). */
  courseNumber: string | null;
  courseOrg: string | null;
  courseRun: string | null;
  courseTitle: string | null;
  /** The deterministic id this course would carry after migration. */
  deterministicSourceId: string | null;
  /** True when this course key appears among the audited live course-about URLs. */
  matchesAuditedLiveCourse: boolean;
  sections: number;
  subsections: number;
  units: number;
  readingUnits: number;
  videoUnits: number;
  mcqUnits: number;
  unsupportedUnits: number;
  staticReferences: number;
  pdfReferences: number;
  warnings: number;
  parseError: string | null;
}

export interface DryRunReport {
  /** Deterministic — derived from inputs only, never from a clock or a random value. */
  sourceRoot: string;
  sourcesInspected: SourceFileStatus[];
  sourcesMissing: string[];
  categories: CategoryResult[];
  olxCourses: OlxCourseFinding[];
  blockers: string[];
  requiredSourceFiles: string[];
  /** True only when every learner-side category has a real source. */
  learnerMigrationPossible: boolean;
  usLl04Blocked: boolean;
}
