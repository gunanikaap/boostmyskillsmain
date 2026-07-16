// Day 9 — a STRICT, safe-only tar writer for OLX export.
//
// WHY NOT REUSE tests/helpers/targz.mts: that helper exists to build HOSTILE archives
// (symlinks, traversal, bad checksums, truncation) so the Day 8 gate can be tested against
// them. It is a test fixture and is deliberately capable of producing unsafe output.
// Production export must be capable of producing ONLY safe output, so it gets its own
// writer whose unsafe cases are impossible rather than merely unused.
//
// WHY .tar.gz AND NOT .zip: the Day 8 importer accepts `.tar.gz`/`.tgz` only. Exporting a
// zip would make the Phase 5 export -> re-import verification impossible. The brief's
// "safe normalized ZIP paths" rule is honoured as the equivalent tar-entry path rules.
//
// SAFETY — every one of these is enforced at write time, so an unsafe archive cannot be
// produced even by a caller that wants one:
//   * regular files and directories ONLY — no symlink, hardlink, device or FIFO entry;
//   * relative paths only — a leading "/" or a drive letter is rejected;
//   * no ".." segment, no "." segment, no empty segment, no backslash;
//   * no NUL/control characters, no leading/trailing space or dot on any segment;
//   * no Windows reserved name (CON, NUL, COM1...), no NTFS ADS ":";
//   * no duplicate path (case-insensitively), so extraction cannot be order-dependent;
//   * length caps that keep every field inside the USTAR header.
//
// DETERMINISM: mtime/uid/gid/uname/gname are FIXED constants and entries are written in
// the order given. The same content therefore produces byte-identical tar output — no
// clock, no randomness. (Node's zlib does not stamp a time into the gzip header either.)
//
// No new dependency: node:zlib only.

import { gzipSync } from "node:zlib";

const BLOCK = 512;
const NAME_MAX = 100;
const PATH_MAX = 200;

/** Fixed so the output is byte-stable across runs. */
const FIXED_MTIME = 0;
const FIXED_MODE_FILE = 0o644;
const FIXED_MODE_DIR = 0o755;

export interface TarFile {
  /** Relative POSIX path inside the archive, e.g. "course/course.xml". */
  path: string;
  /** File body. */
  data: Uint8Array;
}

export class TarWriteError extends Error {
  constructor(
    readonly code: "unsafe_path" | "duplicate_path" | "too_long" | "too_large",
    message: string,
  ) {
    super(message);
    this.name = "TarWriteError";
  }
}

const WINDOWS_RESERVED = new Set([
  "con", "prn", "aux", "nul",
  "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
  "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
]);

/**
 * Reject anything that is not a plain, relative, single-rooted POSIX path.
 * Mirrors the rules the Day 8 extractor enforces on the way IN, so we can never emit an
 * archive our own importer would (rightly) refuse.
 */
export function assertSafeArchivePath(path: string): void {
  const fail = (why: string): never => {
    throw new TarWriteError("unsafe_path", `Unsafe archive path ${JSON.stringify(path)}: ${why}.`);
  };

  if (typeof path !== "string" || path.length === 0) fail("empty");
  if (path.length > PATH_MAX) {
    throw new TarWriteError("too_long", `Archive path exceeds ${PATH_MAX} characters.`);
  }
  if (path.includes("\\")) fail("contains a backslash");
  if (path.startsWith("/")) fail("is absolute");
  if (/^[A-Za-z]:/.test(path)) fail("has a drive letter");
  if (path.includes(":")) fail("contains a colon (NTFS alternate data stream)");
  // Control characters are checked by CODEPOINT, never by a literal range in a regex —
  // a literal control byte in source is exactly the kind of thing that silently rots.
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) fail("contains a control character");
  }

  const segments = path.split("/");
  for (const seg of segments) {
    if (seg === "") fail("has an empty segment");
    if (seg === "." || seg === "..") fail("has a relative segment");
    if (seg !== seg.trim()) fail("has a segment with leading/trailing whitespace");
    if (seg.endsWith(".")) fail("has a segment ending in a dot");
    if (seg.length > NAME_MAX) {
      throw new TarWriteError("too_long", `Archive path segment exceeds ${NAME_MAX} characters.`);
    }
    const stem = seg.split(".")[0]?.toLowerCase() ?? "";
    if (WINDOWS_RESERVED.has(stem)) fail(`uses the Windows reserved name "${stem}"`);
  }
}

function writeAscii(buf: Uint8Array, str: string, offset: number, len: number): void {
  const bytes = new TextEncoder().encode(str);
  if (bytes.length > len) {
    throw new TarWriteError("too_long", `Field does not fit in ${len} bytes.`);
  }
  for (let i = 0; i < len; i++) buf[offset + i] = i < bytes.length ? bytes[i] : 0;
}

/** Octal, NUL-terminated — the classic tar numeric field. */
function writeOctal(buf: Uint8Array, value: number, offset: number, len: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new TarWriteError("too_large", `Numeric field must be a non-negative integer.`);
  }
  const s = value.toString(8);
  if (s.length > len - 1) {
    throw new TarWriteError("too_large", `Value ${value} does not fit an octal field of ${len}.`);
  }
  writeAscii(buf, s.padStart(len - 1, "0"), offset, len - 1);
  buf[offset + len - 1] = 0;
}

/** Build one 512-byte USTAR header with a correct checksum. */
function buildHeader(path: string, size: number, isDir: boolean): Uint8Array {
  const h = new Uint8Array(BLOCK);

  // USTAR splits a long path into prefix(155) + name(100). Keep it simple and correct:
  // only split when required, and only on a "/" boundary.
  let name = path;
  let prefix = "";
  if (new TextEncoder().encode(name).length > NAME_MAX) {
    const cut = path.lastIndexOf("/", NAME_MAX);
    if (cut <= 0) {
      throw new TarWriteError("too_long", `Path ${JSON.stringify(path)} cannot be split into USTAR prefix/name.`);
    }
    prefix = path.slice(0, cut);
    name = path.slice(cut + 1);
    if (new TextEncoder().encode(name).length > NAME_MAX || new TextEncoder().encode(prefix).length > 155) {
      throw new TarWriteError("too_long", `Path ${JSON.stringify(path)} is too long for USTAR.`);
    }
  }

  writeAscii(h, name, 0, NAME_MAX);
  writeOctal(h, isDir ? FIXED_MODE_DIR : FIXED_MODE_FILE, 100, 8);
  writeOctal(h, 0, 108, 8); // uid  — fixed for determinism
  writeOctal(h, 0, 116, 8); // gid  — fixed for determinism
  writeOctal(h, size, 124, 12);
  writeOctal(h, FIXED_MTIME, 136, 12); // fixed for determinism
  writeAscii(h, "        ", 148, 8); // checksum placeholder: 8 spaces
  h[156] = isDir ? 0x35 /* '5' */ : 0x30 /* '0' */; // typeflag: dir or regular file ONLY
  writeAscii(h, "", 157, 100); // linkname — always empty: no links are ever emitted
  writeAscii(h, "ustar", 257, 6);
  writeAscii(h, "00", 263, 2);
  writeAscii(h, "", 265, 32); // uname — fixed empty for determinism
  writeAscii(h, "", 297, 32); // gname — fixed empty for determinism
  writeOctal(h, 0, 329, 8); // devmajor
  writeOctal(h, 0, 337, 8); // devminor
  writeAscii(h, prefix, 345, 155);

  // Checksum = unsigned sum of every header byte, with the checksum field read as spaces.
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += h[i];
  const octal = sum.toString(8).padStart(6, "0");
  writeAscii(h, octal, 148, 6);
  h[154] = 0; // NUL
  h[155] = 0x20; // space
  return h;
}

/** Directory entries implied by the given file paths, sorted for determinism. */
function impliedDirectories(paths: string[]): string[] {
  const dirs = new Set<string>();
  for (const p of paths) {
    const segs = p.split("/");
    for (let i = 1; i < segs.length; i++) dirs.add(segs.slice(0, i).join("/"));
  }
  return [...dirs].sort();
}

/**
 * Build an uncompressed tar. Entries are validated, de-duplicated and emitted in a
 * deterministic order (directories first, then files sorted by path).
 */
export function buildTar(files: TarFile[]): Uint8Array {
  const seen = new Set<string>();
  for (const f of files) {
    assertSafeArchivePath(f.path);
    // Case-insensitive duplicate check: a case-only collision would be ambiguous when
    // extracted on Windows/macOS.
    const key = f.path.toLowerCase();
    if (seen.has(key)) {
      throw new TarWriteError("duplicate_path", `Duplicate archive path ${JSON.stringify(f.path)}.`);
    }
    seen.add(key);
  }

  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const dirs = impliedDirectories(sorted.map((f) => f.path));
  for (const d of dirs) assertSafeArchivePath(d);

  const chunks: Uint8Array[] = [];
  for (const dir of dirs) chunks.push(buildHeader(`${dir}/`, 0, true));
  for (const f of sorted) {
    chunks.push(buildHeader(f.path, f.data.byteLength, false));
    chunks.push(f.data);
    const pad = (BLOCK - (f.data.byteLength % BLOCK)) % BLOCK;
    if (pad > 0) chunks.push(new Uint8Array(pad));
  }
  // Two zero blocks mark end-of-archive.
  chunks.push(new Uint8Array(BLOCK * 2));

  return concat(chunks);
}

/** Build a gzipped tar. Deterministic: identical input yields identical bytes. */
export function buildTarGz(files: TarFile[]): Uint8Array {
  // level 9 for a stable, reproducible stream; Node's zlib writes no timestamp into the
  // gzip header, so the output depends only on the input bytes.
  return new Uint8Array(gzipSync(Buffer.from(buildTar(files)), { level: 9 }));
}

function concat(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}
