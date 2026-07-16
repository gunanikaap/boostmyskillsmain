// Day 9 — OLX export types.
//
// Types only (no runtime values) — erasable, like lib/admin/builder/types.ts.

export type OlxExportStatus = "running" | "succeeded" | "failed";

/** A unit that could not be exported faithfully. Never silently dropped. */
export interface ExportWarning {
  /** Stable identity — the SLUG, never the internal uuid. */
  unitSlug: string;
  unitTitle: string;
  kind:
    | "unknown_unit_type"
    | "invalid_payload"
    | "mcq_multi_question_truncated"
    | "mcq_no_correct_answer"
    | "empty_reading"
    | "video_missing_ref";
  message: string;
}

export interface ExportCounts {
  sections: number;
  subsections: number;
  units: number;
  readingUnits: number;
  videoUnits: number;
  mcqUnits: number;
  placeholderUnits: number;
  warnings: number;
  files: number;
}

/** One file destined for the archive, before it is written. */
export interface OlxFile {
  path: string;
  content: string;
}

/** The complete, in-memory plan of an export. PURE — produced without any I/O. */
export interface OlxExportPlan {
  courseKey: string;
  courseOrg: string;
  courseNumber: string;
  courseRun: string;
  courseTitle: string;
  files: OlxFile[];
  counts: ExportCounts;
  warnings: ExportWarning[];
}

export interface OlxExportSummary {
  credentialId: string;
  credentialSlug: string;
  credentialTitle: string;
  credentialCode: string | null;
  /** draft credentials may be exported (admin/UAT readiness) but the archive stays private. */
  publicationStatus: string;
  visibility: string;
  courseKey: string | null;
  archiveFileId: string | null;
  archiveFilename: string | null;
  archiveBytes: number | null;
  archiveSha256: string | null;
  counts: ExportCounts | null;
  warnings: ExportWarning[];
  /** Re-validated through the Day 8 import gate before the archive is stored. */
  selfCheck: { archiveAccepted: boolean; parseAccepted: boolean; message: string | null } | null;
  failureReason: string | null;
}

export interface RunExportResult {
  jobId: string;
  status: OlxExportStatus;
  summary: OlxExportSummary;
}
