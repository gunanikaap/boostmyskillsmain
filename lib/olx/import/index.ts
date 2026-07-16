// Day 8 OLX import — public surface.

export { validateArchiveBytes, findCourseRootBase, assertSafeArchivePath } from "./archiveSafety";
export { parseOlxToPlan } from "./courseParser";
export { extractToTempDir } from "./tempExtract";
export {
  runOlxImport,
  validateOlxArchive,
  storeRawOlxArchive,
  mapOlxCourseToDraftCredential,
  getOlxImportReview,
} from "./importService";
export {
  createOlxImportJob,
  getOlxImportJob,
  listOlxImportJobs,
  OLX_IMPORT_JOB_TYPE,
} from "./jobs";
export {
  resolveOlxArchiveLimits,
  DEFAULT_OLX_ARCHIVE_LIMITS,
  ALLOWED_ARCHIVE_EXTENSIONS,
  hasAllowedArchiveExtension,
} from "./limits";
export { OlxValidationError } from "./errors";

export type {
  OlxImportPlan,
  OlxImportSummary,
  OlxImportStatus,
  ImportCounts,
  PlannedSection,
  PlannedSubsection,
  PlannedUnit,
  SafeArchiveEntry,
  ArchiveValidationResult,
} from "./types";
export type { OlxImportJobView } from "./jobs";
export type { RunImportInput, RunImportResult, OlxImportReview } from "./importService";
export type { OlxArchiveLimits } from "./limits";
