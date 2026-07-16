// Day 8 OLX import — typed, safe-to-surface validation errors.
//
// Every rejection an admin can see is one of these codes with a fixed, curated
// message. Messages NEVER contain a filesystem path, a stack trace, or any host
// detail — only the archive-internal (relative) entry path is ever quoted, and
// only when it helps the admin understand the rejection. This mirrors the
// discipline of lib/storage/types.ts `StorageError`.

export type OlxValidationCode =
  // File-level
  | "invalid_extension"
  | "empty_file"
  | "content_type_not_allowed"
  | "compressed_too_large"
  | "not_gzip"
  | "gunzip_failed"
  | "uncompressed_too_large"
  | "malformed_tar"
  // Entry-level (any one rejects the WHOLE archive)
  | "too_many_entries"
  | "entry_too_large"
  | "unsafe_path"
  | "unsafe_entry_type"
  // OLX structure
  | "no_course_root"
  | "malformed_course_xml"
  | "empty_archive";

const MESSAGES: Readonly<Record<OlxValidationCode, string>> = {
  invalid_extension: "The upload must be a .tar.gz or .tgz Open edX OLX archive.",
  empty_file: "The uploaded file is empty.",
  content_type_not_allowed: "The upload does not look like a gzip archive.",
  compressed_too_large: "The archive is larger than the allowed upload size.",
  not_gzip: "The file is not a valid gzip archive (bad magic bytes).",
  gunzip_failed: "The archive could not be decompressed; it is corrupt or not a real gzip file.",
  uncompressed_too_large: "The archive expands to more data than the import limit allows.",
  malformed_tar: "The archive is not a well-formed tar file.",
  too_many_entries: "The archive contains more files than the import limit allows.",
  entry_too_large: "The archive contains a file larger than the per-file import limit.",
  unsafe_path: "The archive contains an unsafe file path and was rejected before extraction.",
  unsafe_entry_type:
    "The archive contains a symlink, hardlink or other special entry and was rejected.",
  no_course_root: "No Open edX course root (course/course.xml) was found in the archive.",
  malformed_course_xml: "The course definition XML is malformed and could not be read.",
  empty_archive: "The archive contains no usable files.",
};

/** A validation failure carrying a safe code + message and an optional safe detail. */
export class OlxValidationError extends Error {
  readonly code: OlxValidationCode;
  /** Optional archive-internal (relative) path or short reason — never a host path. */
  readonly detail: string | null;

  constructor(code: OlxValidationCode, detail?: string | null) {
    super(MESSAGES[code]);
    this.name = "OlxValidationError";
    this.code = code;
    this.detail = detail ?? null;
  }

  /** A single safe line for the admin_jobs error/summary. */
  get safeMessage(): string {
    return this.detail ? `${MESSAGES[this.code]} (${this.detail})` : MESSAGES[this.code];
  }
}

export function messageForCode(code: OlxValidationCode): string {
  return MESSAGES[code];
}

/** Coerce any thrown value into a safe reason string with no host/stack leakage. */
export function toSafeReason(err: unknown): { code: OlxValidationCode | "internal_error"; message: string } {
  if (err instanceof OlxValidationError) {
    return { code: err.code, message: err.safeMessage };
  }
  // Anything else is an internal fault: record a generic message, never the raw error.
  return { code: "internal_error", message: "The import failed due to an internal error." };
}
