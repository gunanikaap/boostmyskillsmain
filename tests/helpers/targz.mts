// Day 8 test helper — build tiny .tar.gz archives IN MEMORY, including hostile and
// MALFORMED ones (symlinks, traversal, bad checksums, non-octal fields, truncated
// bodies, trailing data, PAX/GNU metadata, ADS/reserved/colliding paths).
//
// Pure node builtins (node:zlib), so it runs under the plain node/tsx runner with no
// dependency, and it NEVER imports the production validator — malformed conditions are
// constructed by direct byte assembly, so the tests exercise the real gate honestly.

import { gzipSync } from "node:zlib";

const BLOCK = 512;
const NUL = 0;

export interface TarEntrySpec {
  /** Entry name written verbatim into the header (may be hostile for tests). */
  name: string;
  /** Body bytes. Carried for regular files and for x/g/L/K metadata entries. */
  data?: string | Uint8Array;
  /** Single-char tar typeflag. '0' regular (default), '5' dir, '2' symlink, '1' hardlink, '3'/'4'/'6' special, 'x'/'g' PAX, 'L'/'K' GNU. */
  typeflag?: string;
  /** Link target for symlink/hardlink entries. */
  linkname?: string;
  /** Override the octal size field with a chosen NUMBER (still octal-encoded). */
  sizeOverride?: number;
  /** Write these 12 raw bytes verbatim into the size field (for non-octal/overflow tests). */
  rawSizeField?: Uint8Array;
  mode?: number;
  /** Mutate the finished 512-byte header AFTER the checksum is written (e.g. corrupt it). */
  mutateHeader?: (header: Uint8Array) => void;
  /** USTAR prefix field (bytes 345..500). */
  prefix?: string;
}

export interface AssembleOptions {
  /** Append the two zero blocks that mark end-of-archive (default true). */
  eof?: boolean;
  /** Extra raw bytes appended AFTER everything (e.g. trailing data or a second payload). */
  trailing?: Uint8Array;
  /** Remove this many bytes from the tail (to forge a truncated header/body). */
  truncateTail?: number;
}

function toBytes(data: string | Uint8Array | undefined): Uint8Array {
  if (data == null) return new Uint8Array(0);
  return typeof data === "string" ? new TextEncoder().encode(data) : data;
}

function writeAscii(buf: Uint8Array, str: string, offset: number, len: number): void {
  for (let i = 0; i < len; i++) {
    buf[offset + i] = i < str.length ? str.charCodeAt(i) & 0xff : NUL;
  }
}

function writeOctal(buf: Uint8Array, value: number, offset: number, len: number): void {
  const s = Math.max(0, Math.floor(value)).toString(8).padStart(len - 1, "0");
  writeAscii(buf, s, offset, len - 1);
  buf[offset + len - 1] = NUL;
}

const BODY_TYPEFLAGS = new Set(["0", "", "x", "g", "L", "K"]);

function hasBody(spec: TarEntrySpec): boolean {
  return spec.data != null && BODY_TYPEFLAGS.has(spec.typeflag ?? "0");
}

function buildHeader(spec: TarEntrySpec, size: number): Uint8Array {
  const h = new Uint8Array(BLOCK);
  writeAscii(h, spec.name, 0, 100);
  writeOctal(h, spec.mode ?? 0o644, 100, 8);
  writeOctal(h, 0, 108, 8); // uid
  writeOctal(h, 0, 116, 8); // gid
  if (spec.rawSizeField) {
    for (let i = 0; i < 12; i++) h[124 + i] = spec.rawSizeField[i] ?? 0;
  } else {
    writeOctal(h, spec.sizeOverride ?? size, 124, 12);
  }
  writeOctal(h, 0, 136, 12); // mtime
  for (let i = 148; i < 156; i++) h[i] = 0x20; // checksum field = spaces for the sum
  h[156] = (spec.typeflag ?? "0").charCodeAt(0);
  if (spec.linkname) writeAscii(h, spec.linkname, 157, 100);
  writeAscii(h, "ustar", 257, 6);
  h[257 + 5] = NUL;
  writeAscii(h, "00", 263, 2);
  if (spec.prefix) writeAscii(h, spec.prefix, 345, 155);

  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += h[i];
  const chk = sum.toString(8).padStart(6, "0");
  writeAscii(h, chk, 148, 6);
  h[148 + 6] = NUL;
  h[148 + 7] = 0x20;

  if (spec.mutateHeader) spec.mutateHeader(h);
  return h;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

/** Build an uncompressed tar buffer from specs (with assembly controls). */
export function buildTar(specs: TarEntrySpec[], opts: AssembleOptions = {}): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const spec of specs) {
    const body = hasBody(spec) ? toBytes(spec.data) : new Uint8Array(0);
    blocks.push(buildHeader(spec, body.byteLength));
    if (body.byteLength > 0) {
      const padded = new Uint8Array(Math.ceil(body.byteLength / BLOCK) * BLOCK);
      padded.set(body, 0);
      blocks.push(padded);
    }
  }
  if (opts.eof !== false) {
    blocks.push(new Uint8Array(BLOCK));
    blocks.push(new Uint8Array(BLOCK));
  }
  if (opts.trailing) blocks.push(opts.trailing);
  let out = concat(blocks);
  if (opts.truncateTail && opts.truncateTail > 0) {
    out = out.subarray(0, Math.max(0, out.byteLength - opts.truncateTail));
  }
  return out;
}

/** Build a gzip'd tar (.tar.gz bytes) from specs. */
export function buildTarGz(specs: TarEntrySpec[], opts: AssembleOptions = {}): Uint8Array {
  return new Uint8Array(gzipSync(Buffer.from(buildTar(specs, opts))));
}

/** Gzip arbitrary bytes (for hand-built/mutated tar buffers). */
export function gzipBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(gzipSync(Buffer.from(bytes)));
}

/** Concatenate several gzip members into one stream (gunzip decodes them all). */
export function concatGzipMembers(...members: Uint8Array[]): Uint8Array {
  return concat(members);
}

/** A PAX extended-header entry spec carrying the given record text as its body. */
export function paxEntry(records: string, name = "PaxHeaders/0"): TarEntrySpec {
  return { name, typeflag: "x", data: records };
}

/** Build one PAX record line "<len> key=value\n" with a correct length prefix. */
export function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  // length includes the decimal length digits themselves — iterate to a fixed point.
  let len = body.length + 1;
  for (;;) {
    const candidate = `${len}${body}`;
    if (candidate.length === len) return candidate;
    len = candidate.length;
  }
}

/** A GNU long-name ('L') entry spec whose body is the long path (NUL-terminated). */
export function gnuLongName(longName: string, name = "././@LongLink"): TarEntrySpec {
  return { name, typeflag: "L", data: longName };
}

// ---------------------------------------------------------------------------
// A minimal, VALID split-OLX course as entry specs (course + 1 chapter + 1
// sequential + 1 vertical + a reading, a video and an MCQ), plus one inline
// unsupported <discussion>. Mirrors the real sample layout the Day 8 parser reads.
// ---------------------------------------------------------------------------

export function minimalOlxSpecs(base = "course"): TarEntrySpec[] {
  const f = (p: string, xml: string): TarEntrySpec => ({ name: `${base}/${p}`, data: xml });
  return [
    f("course.xml", `<course url_name="2026_T1" org="TESTORG" course="MCTEST01"/>`),
    f(
      "course/2026_T1.xml",
      `<course display_name="Test Micro Credential"><chapter url_name="ch1"/></course>`,
    ),
    f("chapter/ch1.xml", `<chapter display_name="Chapter One"><sequential url_name="seq1"/></chapter>`),
    f(
      "sequential/seq1.xml",
      `<sequential display_name="Subsection One"><vertical url_name="v1"/><vertical url_name="v2"/></sequential>`,
    ),
    f(
      "vertical/v1.xml",
      `<vertical display_name="Intro Unit"><html url_name="h1"/><video url_name="vid1"/><discussion url_name="disc1" display_name="Class discussion"/></vertical>`,
    ),
    f("vertical/v2.xml", `<vertical display_name="Quiz Unit"><problem url_name="p1"/></vertical>`),
    f("html/h1.xml", `<html filename="h1" display_name="Welcome reading"/>`),
    {
      name: `${base}/html/h1.html`,
      data: `<h2>Welcome</h2><p>Cities are central to the energy transition. See <a href="https://example.org">more</a>.</p><p>Reference: <a href="/static/handbook.pdf">handbook.pdf</a></p>`,
    },
    f(
      "video/vid1.xml",
      `<video youtube="1.00:80oaiSnybPc" youtube_id_1_0="80oaiSnybPc" display_name="Welcome video" edx_video_id=""/>`,
    ),
    f(
      "problem/p1.xml",
      `<problem display_name="Knowledge check"><multiplechoiceresponse><label>Which gas drives anthropogenic warming?</label><choicegroup type="MultipleChoice"><choice correct="false">Nitrogen</choice><choice correct="true">Carbon dioxide</choice></choicegroup></multiplechoiceresponse></problem>`,
    ),
  ];
}
