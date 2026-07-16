// Day 8 OLX import — archive limits & configuration.
//
// PURE logic with only node builtin value imports (none here), so the node/tsx
// test runner imports it directly as real code (same discipline as
// lib/storage/filePolicy.ts). Every limit is configurable through a safe,
// non-secret environment variable with a conservative default; nothing here reads
// a secret and nothing is derived from a filename or a client claim.
//
// These caps are the import-level safety gate. They are INDEPENDENT of (and
// stricter than) the storage adapter's own `olx_archive` file-class ceiling in
// lib/storage/filePolicy.ts: storage bounds what may be persisted; these bound
// what the synchronous Day 8 runner will decompress and parse.

import {
  DEFAULT_MAX_COMPRESSED_BYTES,
  resolveMaxCompressedBytes,
} from "./uploadBodyLimit.mjs";

const MB = 1024 * 1024;

/** Read a positive-integer byte/count limit from env, falling back to a default. */
function readLimit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw.trim() === "") return fallback;
  const n = Number(raw.trim());
  // A malformed / non-positive override is IGNORED (fail safe to the default) rather
  // than weakening or disabling the limit.
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return fallback;
  return n;
}

export interface OlxArchiveLimits {
  /** Max size of the uploaded .tar.gz on the wire (before decompression). */
  maxCompressedBytes: number;
  /** Max TOTAL bytes after decompression across all entries (zip-bomb ceiling). */
  maxUncompressedBytes: number;
  /** Max size of any SINGLE decompressed entry. */
  maxEntryBytes: number;
  /** Max number of entries (files + directories) the archive may declare. */
  maxEntries: number;
}

export const DEFAULT_OLX_ARCHIVE_LIMITS: OlxArchiveLimits = {
  // Single source of truth shared with next.config.mjs's Server Action body limit.
  maxCompressedBytes: DEFAULT_MAX_COMPRESSED_BYTES,
  maxUncompressedBytes: 500 * MB,
  maxEntryBytes: 25 * MB,
  maxEntries: 10_000,
};

/**
 * Resolve the effective limits from the environment. Called per-import so a limit
 * change takes effect without a rebuild; every value falls back to the safe default.
 */
export function resolveOlxArchiveLimits(
  overrides: Partial<OlxArchiveLimits> = {},
): OlxArchiveLimits {
  return {
    // Shares OLX_MAX_COMPRESSED_BYTES + default with the Server Action body limit, so the
    // framework request cap and the application cap can never silently disagree.
    maxCompressedBytes: overrides.maxCompressedBytes ?? resolveMaxCompressedBytes(),
    maxUncompressedBytes:
      overrides.maxUncompressedBytes ??
      readLimit("OLX_MAX_UNCOMPRESSED_BYTES", DEFAULT_OLX_ARCHIVE_LIMITS.maxUncompressedBytes),
    maxEntryBytes:
      overrides.maxEntryBytes ??
      readLimit("OLX_MAX_ENTRY_BYTES", DEFAULT_OLX_ARCHIVE_LIMITS.maxEntryBytes),
    maxEntries:
      overrides.maxEntries ?? readLimit("OLX_MAX_ENTRIES", DEFAULT_OLX_ARCHIVE_LIMITS.maxEntries),
  };
}

/** Extensions Day 8 accepts. Checked case-insensitively; never the sole gate. */
export const ALLOWED_ARCHIVE_EXTENSIONS = [".tar.gz", ".tgz"] as const;

/**
 * Content types a browser may plausibly attach to a .tar.gz / .tgz upload. Advisory
 * only — the magic bytes (gzip 0x1f 0x8b) and the tar structure are the real check,
 * so a wrong/blank browser type never accepts an unsafe file and never rejects a
 * genuine one on its own.
 */
export const ADVISORY_ARCHIVE_CONTENT_TYPES = [
  "application/gzip",
  "application/x-gzip",
  "application/x-tar",
  "application/x-compressed-tar",
  "application/octet-stream",
  "", // some browsers send no type for .tgz
] as const;

/** True when a filename ends with an accepted archive extension (case-insensitive). */
export function hasAllowedArchiveExtension(filename: string): boolean {
  const lower = String(filename).toLowerCase();
  return ALLOWED_ARCHIVE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
