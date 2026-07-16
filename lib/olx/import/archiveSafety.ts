// Day 8 OLX import — ARCHIVE SAFETY GATE (the security-critical core).
//
// This runs BEFORE any parsing and BEFORE any extraction to a usable directory.
// It only imports node builtins (node:zlib) + the pure limits/errors modules, so
// the node/tsx test runner exercises it as real code with no framework or DB.
//
// DESIGN — validate entirely in memory, reject the WHOLE archive on any hostile
// signal (never silently skip). The Day 4 smoke parser (lib/olx/parser.ts) reads
// a tar in memory and *skips* bad entries; that is fine for a read-only smoke, but
// an IMPORT that writes content must be stricter: a symlink/hardlink/traversal
// entry rejects the archive outright, before a single byte is written anywhere.
//
// Layers:
//   1. File-level: extension, non-empty, compressed-size cap, gzip magic bytes,
//      advisory content-type.
//   2. Decompression: gunzip with `maxOutputLength` = the uncompressed cap, so a
//      zip-bomb throws instead of exhausting memory.
//   3. Tar entries: every header inspected — count / per-entry-size / total-size
//      caps; absolute / traversal / drive / UNC / backslash / NUL / control-char
//      paths rejected; symlink / hardlink / device / fifo / any non-regular,
//      non-directory type rejected; PAX `path` overrides re-validated.
//
// Both forward-slash and backslash path semantics are treated as hostile input.
// Archive-provided links are never followed; nested archives are never recursed.

import { gunzipSync } from "node:zlib";
import {
  ADVISORY_ARCHIVE_CONTENT_TYPES,
  hasAllowedArchiveExtension,
  resolveOlxArchiveLimits,
  type OlxArchiveLimits,
} from "./limits";
import { OlxValidationError } from "./errors";
import type { ArchiveValidationResult, SafeArchiveEntry } from "./types";

// ---------------------------------------------------------------------------
// Path safety
// ---------------------------------------------------------------------------

/** True when the string contains any C0 control character (codepoint < 0x20). */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) < 0x20) return true;
  }
  return false;
}

/**
 * Reduce and VALIDATE one archive-declared entry path. Throws `unsafe_path` for
 * anything that could escape an extraction root; returns a normalised, contained
 * forward-slash relative path otherwise. A trailing slash (directory) is kept off.
 *
 * Every hostile class the brief enumerates is rejected here: absolute POSIX paths,
 * `..` traversal, Windows drive paths (`C:\`), drive-relative and UNC paths,
 * backslash traversal, NUL bytes and control characters.
 */
export function assertSafeArchivePath(rawName: string): string {
  if (typeof rawName !== "string" || rawName.length === 0) {
    throw new OlxValidationError("unsafe_path", "empty entry name");
  }
  // NUL and other C0 control characters are never legitimate in a path.
  if (hasControlChar(rawName)) {
    throw new OlxValidationError("unsafe_path", "control character in path");
  }
  // Backslashes are treated as hostile (Windows traversal), not normalised away.
  if (rawName.includes("\\")) {
    throw new OlxValidationError("unsafe_path", "backslash in path");
  }
  // Windows drive path (C:\ or C:/) or drive-relative (C:foo).
  if (/^[A-Za-z]:/.test(rawName)) {
    throw new OlxValidationError("unsafe_path", "drive-letter path");
  }
  // Any explicit scheme-like prefix ("file:", "http:") is not a valid archive path.
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(rawName)) {
    throw new OlxValidationError("unsafe_path", "scheme-like path");
  }
  // Absolute POSIX path or UNC (leading // ).
  if (rawName.startsWith("/")) {
    throw new OlxValidationError("unsafe_path", "absolute path");
  }

  const norm = rawName.replace(/\/+$/g, ""); // drop trailing slash(es)
  if (norm.length === 0) {
    throw new OlxValidationError("unsafe_path", "root-only path");
  }
  const segments = norm.split("/");
  for (const seg of segments) {
    if (seg === "..") {
      throw new OlxValidationError("unsafe_path", "parent-directory traversal");
    }
    // "." segments are harmless and dropped below.
  }
  const cleaned = segments.filter((s) => s !== "." && s.length > 0).join("/");
  if (cleaned.length === 0) {
    throw new OlxValidationError("unsafe_path", "path normalises to nothing");
  }
  return cleaned;
}

// ---------------------------------------------------------------------------
// Tar header helpers
// ---------------------------------------------------------------------------

function readString(bytes: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = start; i < start + len && i < bytes.length; i++) {
    const c = bytes[i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

function readOctal(bytes: Uint8Array, start: number, len: number): number {
  let s = "";
  for (let i = start; i < start + len && i < bytes.length; i++) {
    const c = bytes[i];
    if (c === 0 || c === 0x20) continue;
    s += String.fromCharCode(c);
  }
  if (s.length === 0) return 0;
  const n = parseInt(s, 8);
  return Number.isFinite(n) ? n : NaN;
}

const NEWLINE = String.fromCharCode(10);

/** Extract a `path=` override from a PAX extended-header record block, if present. */
function paxPathOverride(content: Uint8Array): string | null {
  // PAX records are "<len> <key>=<value>\n". We only care about `path`.
  const text = Buffer.from(content).toString("utf8");
  for (const line of text.split(NEWLINE)) {
    const m = line.match(/^\d+ path=(.*)$/);
    if (m) return m[1];
  }
  return null;
}

// tar header typeflag byte values (ASCII): '0'=0x30, ' '=0x20, NUL=0, '5'=0x35.
const TF_NUL = 0;
const TF_SPACE = 0x20;
const TF_ZERO = 0x30; // '0'
const TF_DIR = 0x35; // '5'

function isRegularTypeflag(tf: number): boolean {
  return tf === TF_NUL || tf === TF_SPACE || tf === TF_ZERO;
}

// ---------------------------------------------------------------------------
// Core validation
// ---------------------------------------------------------------------------

/**
 * Validate raw upload bytes and return the safe in-memory entries, or a typed
 * failure. Never throws for a *validation* problem (those become `{ ok: false }`);
 * only a genuinely unexpected internal fault would propagate — and it is caught
 * and converted to a safe `malformed_tar` result.
 */
export function validateArchiveBytes(
  bytes: Uint8Array,
  filename: string,
  contentType: string,
  overrides: Partial<OlxArchiveLimits> = {},
): ArchiveValidationResult {
  const limits = resolveOlxArchiveLimits(overrides);
  try {
    // --- File-level -------------------------------------------------------
    if (!hasAllowedArchiveExtension(filename)) {
      throw new OlxValidationError("invalid_extension");
    }
    if (!bytes || bytes.byteLength === 0) {
      throw new OlxValidationError("empty_file");
    }
    if (bytes.byteLength > limits.maxCompressedBytes) {
      throw new OlxValidationError("compressed_too_large");
    }
    // Advisory browser content type: reject only a clearly-wrong non-empty type.
    const ct = (contentType ?? "").trim().toLowerCase();
    if (ct.length > 0 && !(ADVISORY_ARCHIVE_CONTENT_TYPES as readonly string[]).includes(ct)) {
      throw new OlxValidationError("content_type_not_allowed", ct);
    }
    // gzip magic bytes 0x1f 0x8b — do not trust the extension or the browser type.
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
      throw new OlxValidationError("not_gzip");
    }

    // --- Decompression (zip-bomb capped) ----------------------------------
    let tar: Uint8Array;
    try {
      // +1 so an archive exactly at the cap is allowed but anything larger throws.
      tar = new Uint8Array(
        gunzipSync(Buffer.from(bytes), { maxOutputLength: limits.maxUncompressedBytes + 1 }),
      );
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ERR_BUFFER_TOO_LARGE") {
        throw new OlxValidationError("uncompressed_too_large");
      }
      throw new OlxValidationError("gunzip_failed");
    }
    if (tar.byteLength > limits.maxUncompressedBytes) {
      throw new OlxValidationError("uncompressed_too_large");
    }

    // --- Tar entries ------------------------------------------------------
    const entries: SafeArchiveEntry[] = [];
    let total = 0;
    let count = 0;
    let offset = 0;
    let longName: string | null = null;
    let paxName: string | null = null;

    while (offset + 512 <= tar.length) {
      const header = tar.subarray(offset, offset + 512);
      // A zero block marks end-of-archive.
      if (header.every((b) => b === 0)) break;

      const rawName = readString(header, 0, 100);
      const prefix = readString(header, 345, 155);
      const size = readOctal(header, 124, 12);
      const tfByte = header[156];
      offset += 512;

      if (!Number.isFinite(size) || size < 0) {
        throw new OlxValidationError("malformed_tar", "bad size field");
      }
      // The declared body must fit inside the decompressed buffer.
      if (offset + size > tar.length + 511) {
        throw new OlxValidationError("malformed_tar", "entry body overruns archive");
      }

      const content = tar.subarray(offset, offset + size);
      offset += Math.ceil(size / 512) * 512;

      const tfChar = tfByte === TF_NUL ? "0" : String.fromCharCode(tfByte);

      // GNU long name / long link: content is the name/linkname of the NEXT entry.
      if (tfChar === "L") {
        // readString stops at the first NUL, so no trailing padding survives.
        longName = readString(content, 0, content.length);
        continue;
      }
      if (tfChar === "K") {
        // long link target — only precedes a link entry, which we reject anyway.
        continue;
      }
      // PAX extended headers: may override the next entry's path.
      if (tfChar === "x" || tfChar === "g") {
        paxName = paxPathOverride(content);
        continue;
      }

      // Any non-regular, non-directory entry is hostile for an import: symlink '2',
      // hardlink '1', char '3', block '4', fifo '6', contiguous '7', etc.
      const isDir = tfByte === TF_DIR;
      if (!isRegularTypeflag(tfByte) && !isDir) {
        longName = null;
        paxName = null;
        throw new OlxValidationError(
          "unsafe_entry_type",
          `tar type '${tfChar}' at ${rawName || "(unnamed)"}`,
        );
      }

      // Resolve the effective name (PAX override > GNU longname > prefix+name) and
      // validate it. A hostile name rejects the whole archive.
      const effectiveRaw = paxName ?? longName ?? (prefix ? `${prefix}/${rawName}` : rawName);
      longName = null;
      paxName = null;

      const safePath = assertSafeArchivePath(effectiveRaw);

      // Directories carry no bytes and are not stored; the path check above still ran.
      if (isDir) continue;

      // Per-entry + count + total caps (belt-and-braces with the gunzip cap).
      if (size > limits.maxEntryBytes) {
        throw new OlxValidationError("entry_too_large", safePath);
      }
      count += 1;
      if (count > limits.maxEntries) {
        throw new OlxValidationError("too_many_entries");
      }
      total += size;
      if (total > limits.maxUncompressedBytes) {
        throw new OlxValidationError("uncompressed_too_large");
      }

      entries.push({ path: safePath, bytes: content.slice() });
    }

    if (entries.length === 0) {
      throw new OlxValidationError("empty_archive");
    }

    return {
      ok: true,
      entries,
      totalUncompressedBytes: total,
      entryCount: entries.length,
    };
  } catch (err) {
    if (err instanceof OlxValidationError) {
      return { ok: false, code: err.code, message: err.safeMessage, detail: err.detail };
    }
    // An unexpected fault must still fail safe as a malformed archive, never leak.
    return {
      ok: false,
      code: "malformed_tar",
      message: "The archive could not be read.",
      detail: null,
    };
  }
}

// ---------------------------------------------------------------------------
// OLX root discovery
// ---------------------------------------------------------------------------

/**
 * Find the OLX course root among safe entries: the shallowest entry whose path ends
 * with `course/course.xml`. Returns the base directory that contains the block
 * subfolders (chapter/, sequential/, …), e.g. `course` or `MC10/course`.
 */
export function findCourseRootBase(entries: SafeArchiveEntry[]): string | null {
  let best: string | null = null;
  let bestDepth = Infinity;
  for (const e of entries) {
    if (e.path === "course/course.xml" || e.path.endsWith("/course/course.xml")) {
      const base = e.path.slice(0, e.path.length - "/course.xml".length);
      const depth = base.split("/").length;
      if (depth < bestDepth) {
        best = base;
        bestDepth = depth;
      }
    }
  }
  return best;
}
