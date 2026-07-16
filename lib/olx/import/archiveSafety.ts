// Day 8 OLX import — ARCHIVE SAFETY GATE (the security-critical core).
//
// This runs BEFORE any parsing and BEFORE any extraction to a usable directory.
// It only imports node builtins (node:zlib) + the pure limits/errors modules, so
// the node/tsx test runner exercises it as real code with no framework or DB.
//
// DESIGN — validate entirely in memory, reject the WHOLE archive on any hostile
// signal (never silently skip). The Day 4 smoke parser (lib/olx/parser.ts) reads
// a tar in memory and *skips* bad entries; that is fine for a read-only smoke, but
// an IMPORT that writes content must be stricter: any malformed header, ambiguous
// Windows destination, colliding path, or special entry rejects the archive
// outright, before a single byte is written anywhere.
//
// Layers:
//   1. File-level: extension, non-empty, compressed-size cap, gzip magic bytes,
//      advisory content-type.
//   2. Decompression: gunzip with `maxOutputLength` = the uncompressed cap, so a
//      zip-bomb throws instead of exhausting memory.
//   3. Tar structure (Day 8 remediation D8-CX-002 — strict):
//        * every header's checksum is verified (checksum field treated as spaces);
//        * numeric fields are parsed as STRICT octal (no partial parse, no overflow);
//          GNU base-256 numerics are rejected as unsupported;
//        * bodies + padding must fit exactly inside the buffer (no truncation);
//        * a proper zero-block EOF is required and ALL bytes after it must be zero
//          (rejects trailing data and a hidden second tar payload from a concatenated
//          gzip member);
//        * PAX/GNU metadata headers are checksum-validated; only `path` overrides are
//          honoured, `size`/`linkpath` overrides are rejected as unsupported;
//        * paths reject absolute/traversal/drive/UNC/backslash/NUL/control/scheme,
//          plus (new) any colon (NTFS ADS), Windows reserved device names, and
//          trailing dot/space segments;
//        * a canonical destination registry rejects duplicate, case-folded-duplicate
//          and file/directory-colliding destinations;
//        * only regular files and directories pass; symlink/hardlink/device/fifo/etc
//          are rejected.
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

// Windows reserved device names (case-insensitive), matched on a segment's base name
// (the part before the first dot) so `NUL`, `NUL.xml`, `COM1.anything` are all rejected.
const WINDOWS_RESERVED = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "CLOCK$",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
]);

/** Reject a single path segment that is unsafe on Windows or ambiguous cross-platform. */
function assertSafeSegment(seg: string): void {
  if (seg.length === 0) {
    throw new OlxValidationError("unsafe_path", "empty path segment");
  }
  // Trailing dot or space: Windows silently strips these, so `a ` and `a` collide.
  const last = seg.charCodeAt(seg.length - 1);
  if (last === 0x2e /* . */ || last === 0x20 /* space */) {
    throw new OlxValidationError("unsafe_path", "segment ends with a dot or space");
  }
  // Windows reserved device name (base name before the first dot, case-insensitive).
  const base = seg.split(".")[0].toUpperCase();
  if (WINDOWS_RESERVED.has(base)) {
    throw new OlxValidationError("unsafe_path", `Windows reserved name "${seg}"`);
  }
}

/**
 * Reduce and VALIDATE one archive-declared entry path. Throws `unsafe_path` for
 * anything that could escape an extraction root or be ambiguous on Windows; returns a
 * normalised, contained forward-slash relative path otherwise.
 *
 * Rejects: absolute POSIX paths, `..` traversal, Windows drive paths (`C:\`),
 * drive-relative/UNC paths, backslash traversal, NUL/control characters, scheme-like
 * prefixes, ANY colon (NTFS alternate-data-stream `file:stream`, `name::$DATA`),
 * Windows reserved device names, and trailing dot/space segments.
 */
export function assertSafeArchivePath(rawName: string): string {
  if (typeof rawName !== "string" || rawName.length === 0) {
    throw new OlxValidationError("unsafe_path", "empty entry name");
  }
  if (hasControlChar(rawName)) {
    throw new OlxValidationError("unsafe_path", "control character in path");
  }
  if (rawName.includes("\\")) {
    throw new OlxValidationError("unsafe_path", "backslash in path");
  }
  // Any colon is rejected: NTFS alternate data streams (`file.txt:payload`,
  // `name::$DATA`), Windows drive letters (`C:`) and scheme-like prefixes all use it,
  // and a colon is never valid in an OLX archive path.
  if (rawName.includes(":")) {
    throw new OlxValidationError("unsafe_path", "colon in path (drive/ADS/scheme)");
  }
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
    if (seg === "." || seg.length === 0) continue; // dropped below
    assertSafeSegment(seg);
  }
  const cleaned = segments.filter((s) => s !== "." && s.length > 0).join("/");
  if (cleaned.length === 0) {
    throw new OlxValidationError("unsafe_path", "path normalises to nothing");
  }
  return cleaned;
}

// ---------------------------------------------------------------------------
// Destination-collision registry
// ---------------------------------------------------------------------------

/** Canonical key for collision detection: Unicode-normalised + case-folded. */
function canonicalKey(path: string): string {
  return path.normalize("NFC").toLowerCase();
}

/**
 * Tracks every planned extraction destination and rejects ambiguous/colliding ones:
 * exact duplicates, case-fold duplicates, Unicode-normalised duplicates, file/file,
 * file/directory, directory/file, and a file used as the parent of another path.
 */
class DestinationRegistry {
  private files = new Map<string, string>(); // canonical -> original
  private dirs = new Set<string>();

  private ancestors(canon: string): string[] {
    const parts = canon.split("/");
    const out: string[] = [];
    let acc = "";
    for (let i = 0; i < parts.length - 1; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i];
      out.push(acc);
    }
    return out;
  }

  addFile(path: string): void {
    const canon = canonicalKey(path);
    if (this.files.has(canon)) {
      throw new OlxValidationError("unsafe_path", `duplicate destination "${path}"`);
    }
    if (this.dirs.has(canon)) {
      throw new OlxValidationError("unsafe_path", `file collides with a directory "${path}"`);
    }
    for (const anc of this.ancestors(canon)) {
      if (this.files.has(anc)) {
        throw new OlxValidationError("unsafe_path", `a parent path is a file for "${path}"`);
      }
      this.dirs.add(anc);
    }
    this.files.set(canon, path);
  }

  addDir(path: string): void {
    const canon = canonicalKey(path);
    if (this.files.has(canon)) {
      throw new OlxValidationError("unsafe_path", `directory collides with a file "${path}"`);
    }
    for (const anc of this.ancestors(canon)) {
      if (this.files.has(anc)) {
        throw new OlxValidationError("unsafe_path", `a parent path is a file for "${path}"`);
      }
      this.dirs.add(anc);
    }
    this.dirs.add(canon);
  }
}

// ---------------------------------------------------------------------------
// Tar header helpers (strict)
// ---------------------------------------------------------------------------

function readCString(bytes: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = start; i < start + len && i < bytes.length; i++) {
    const c = bytes[i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/**
 * STRICT octal field parse. Rejects non-octal characters, trailing garbage, overflow
 * and unsupported GNU base-256 encoding (high bit of the first byte). Empty (all
 * NUL/space) parses as 0.
 */
function parseOctalStrict(bytes: Uint8Array, start: number, len: number, field: string): number {
  const end = start + len;
  // GNU base-256 numeric (high bit set) is not supported — reject rather than misread.
  if ((bytes[start] & 0x80) !== 0) {
    throw new OlxValidationError("malformed_tar", `${field}: unsupported base-256 numeric`);
  }
  let i = start;
  while (i < end && bytes[i] === 0x20) i++; // leading spaces
  let digits = "";
  while (i < end && bytes[i] !== 0 && bytes[i] !== 0x20) {
    const c = bytes[i];
    if (c < 0x30 || c > 0x37) {
      throw new OlxValidationError("malformed_tar", `${field}: non-octal character`);
    }
    digits += String.fromCharCode(c);
    i++;
  }
  // Everything after the value must be NUL or space padding.
  while (i < end) {
    if (bytes[i] !== 0 && bytes[i] !== 0x20) {
      throw new OlxValidationError("malformed_tar", `${field}: trailing garbage`);
    }
    i++;
  }
  if (digits.length === 0) return 0;
  const n = parseInt(digits, 8);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new OlxValidationError("malformed_tar", `${field}: value overflow`);
  }
  return n;
}

const CHKSUM_START = 148;
const CHKSUM_END = 156;

/** Verify the tar header checksum (checksum field treated as ASCII spaces). */
function verifyChecksum(header: Uint8Array): void {
  const stored = parseOctalStrict(header, CHKSUM_START, 8, "checksum");
  let unsigned = 0;
  let signed = 0;
  for (let i = 0; i < 512; i++) {
    const b = i >= CHKSUM_START && i < CHKSUM_END ? 0x20 : header[i];
    unsigned += b;
    // Signed variant (older tars): interpret bytes as signed 8-bit.
    signed += (b << 24) >> 24;
  }
  if (stored !== unsigned && stored !== signed) {
    throw new OlxValidationError("malformed_tar", "bad header checksum");
  }
}

interface PaxResult {
  path?: string;
}

/**
 * Parse a PAX extended-header record block STRICTLY (length-prefixed records).
 * Honours only `path`; rejects security-sensitive `size`/`linkpath` overrides as
 * unsupported; ignores informational keys (mtime/atime/uid/gid/uname/gname/comment/…).
 */
function parsePaxRecords(content: Uint8Array): PaxResult {
  const buf = Buffer.from(content);
  const result: PaxResult = {};
  let pos = 0;
  while (pos < buf.length) {
    // Trailing NUL padding (some writers pad) ends the records.
    if (buf[pos] === 0) break;
    let sp = pos;
    while (sp < buf.length && buf[sp] !== 0x20) {
      if (buf[sp] < 0x30 || buf[sp] > 0x39) {
        throw new OlxValidationError("malformed_tar", "PAX record length not numeric");
      }
      sp++;
    }
    if (sp >= buf.length) {
      throw new OlxValidationError("malformed_tar", "PAX record missing length separator");
    }
    const len = parseInt(buf.toString("ascii", pos, sp), 10);
    if (!Number.isSafeInteger(len) || len <= 0 || pos + len > buf.length) {
      throw new OlxValidationError("malformed_tar", "PAX record length out of range");
    }
    if (buf[pos + len - 1] !== 0x0a) {
      throw new OlxValidationError("malformed_tar", "PAX record not newline-terminated");
    }
    const record = buf.toString("utf8", sp + 1, pos + len - 1); // between space and trailing \n
    const eq = record.indexOf("=");
    if (eq < 0) {
      throw new OlxValidationError("malformed_tar", "PAX record has no key=value");
    }
    const key = record.slice(0, eq);
    const value = record.slice(eq + 1);
    if (key === "path") {
      result.path = value;
    } else if (key === "size" || key === "linkpath") {
      throw new OlxValidationError("malformed_tar", `unsupported PAX override "${key}"`);
    }
    // other keys are informational and ignored.
    pos += len;
  }
  return result;
}

// tar header typeflag byte values (ASCII): '0'=0x30, ' '=0x20, NUL=0, '5'=0x35.
const TF_NUL = 0;
const TF_SPACE = 0x20;
const TF_ZERO = 0x30; // '0'
const TF_DIR = 0x35; // '5'

function isRegularTypeflag(tf: number): boolean {
  return tf === TF_NUL || tf === TF_SPACE || tf === TF_ZERO;
}

function isZeroBlock(header: Uint8Array): boolean {
  for (let i = 0; i < header.length; i++) if (header[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Strict tar walk
// ---------------------------------------------------------------------------

function validateTar(tar: Uint8Array, limits: OlxArchiveLimits): SafeArchiveEntry[] {
  const entries: SafeArchiveEntry[] = [];
  const registry = new DestinationRegistry();
  let total = 0;
  let count = 0;
  let offset = 0;
  let pendingLongName: string | null = null;
  let pendingPaxPath: string | null = null;
  let sawEof = false;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);

    if (isZeroBlock(header)) {
      // EOF marker. Everything from here to the end must be zero padding — this is
      // what rejects non-zero trailing data and a hidden second tar payload smuggled
      // via a concatenated gzip member (gunzip concatenates members).
      for (let p = offset; p < tar.length; p++) {
        if (tar[p] !== 0) {
          throw new OlxValidationError("malformed_tar", "non-zero data after end-of-archive");
        }
      }
      sawEof = true;
      offset = tar.length;
      break;
    }

    // Strict header validation BEFORE trusting any field.
    verifyChecksum(header);
    const size = parseOctalStrict(header, 124, 12, "size");
    const tfByte = header[156];
    const rawName = readCString(header, 0, 100);
    const prefix = readCString(header, 345, 155);
    offset += 512;

    // Body + padding must fit exactly — no truncated bodies, no missing padding.
    const padded = Math.ceil(size / 512) * 512;
    if (offset + padded > tar.length) {
      throw new OlxValidationError("malformed_tar", "truncated entry body or padding");
    }
    const content = tar.subarray(offset, offset + size);
    offset += padded;

    const tfChar = tfByte === TF_NUL ? "0" : String.fromCharCode(tfByte);

    // GNU long name / long link — content is the name/linkname of the NEXT entry.
    if (tfChar === "L") {
      pendingLongName = readCString(content, 0, content.length);
      continue;
    }
    if (tfChar === "K") {
      // long link target only precedes a link entry, which we reject anyway.
      continue;
    }
    // PAX extended/global headers — may override the next entry's path (only).
    if (tfChar === "x" || tfChar === "g") {
      const pax = parsePaxRecords(content);
      if (pax.path !== undefined) pendingPaxPath = pax.path;
      continue;
    }

    // Only regular files and directories may pass.
    const isDir = tfByte === TF_DIR;
    if (!isRegularTypeflag(tfByte) && !isDir) {
      pendingLongName = null;
      pendingPaxPath = null;
      throw new OlxValidationError(
        "unsafe_entry_type",
        `tar type '${tfChar}' at ${rawName || "(unnamed)"}`,
      );
    }

    // Effective name: PAX path override > GNU long name > USTAR prefix+name.
    const effectiveRaw = pendingPaxPath ?? pendingLongName ?? (prefix ? `${prefix}/${rawName}` : rawName);
    pendingLongName = null;
    pendingPaxPath = null;

    const safePath = assertSafeArchivePath(effectiveRaw);

    if (isDir) {
      registry.addDir(safePath);
      continue;
    }
    registry.addFile(safePath);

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

  // A well-formed tar ends with a zero-block marker. If the loop exited without one
  // (ran off the end, or a sub-512 partial trailer remains), the archive is malformed.
  if (!sawEof) {
    throw new OlxValidationError("malformed_tar", "missing end-of-archive marker or trailing partial header");
  }
  if (entries.length === 0) {
    throw new OlxValidationError("empty_archive");
  }
  return entries;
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

    // --- Tar structure (strict, reject-before-extract) --------------------
    const entries = validateTar(tar, limits);

    return {
      ok: true,
      entries,
      totalUncompressedBytes: entries.reduce((n, e) => n + e.bytes.byteLength, 0),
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
