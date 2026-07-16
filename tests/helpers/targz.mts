// Day 8 test helper — build tiny .tar.gz archives IN MEMORY, including hostile
// ones (symlinks, hardlinks, traversal, absolute paths, oversized entries).
//
// Pure node builtins (node:zlib), so it runs under the plain node/tsx runner with
// no dependency. This lets the archive-safety tests generate fixtures programmatically
// instead of committing binary blobs (per the Day 8 brief).

import { gzipSync } from "node:zlib";

const BLOCK = 512;
const NUL = 0;

export interface TarEntrySpec {
  /** Entry name written verbatim into the header (may be hostile for tests). */
  name: string;
  /** File body. Ignored for links/dirs/special types. */
  data?: string | Uint8Array;
  /** Single-char tar typeflag. '0' regular (default), '5' dir, '2' symlink, '1' hardlink, '3'/'4'/'6' special. */
  typeflag?: string;
  /** Link target for symlink/hardlink entries. */
  linkname?: string;
  /** Override the octal size field (to forge an oversized/short entry). */
  sizeOverride?: number;
  mode?: number;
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

/** Octal field: value in octal, right-justified in (len-1) chars, NUL-terminated. */
function writeOctal(buf: Uint8Array, value: number, offset: number, len: number): void {
  const s = Math.max(0, Math.floor(value)).toString(8).padStart(len - 1, "0");
  writeAscii(buf, s, offset, len - 1);
  buf[offset + len - 1] = NUL;
}

function buildHeader(spec: TarEntrySpec, size: number): Uint8Array {
  const h = new Uint8Array(BLOCK);
  writeAscii(h, spec.name, 0, 100);
  writeOctal(h, spec.mode ?? 0o644, 100, 8);
  writeOctal(h, 0, 108, 8); // uid
  writeOctal(h, 0, 116, 8); // gid
  writeOctal(h, spec.sizeOverride ?? size, 124, 12);
  writeOctal(h, 0, 136, 12); // mtime
  // checksum field filled with spaces (0x20) for the checksum computation
  for (let i = 148; i < 156; i++) h[i] = 0x20;
  h[156] = (spec.typeflag ?? "0").charCodeAt(0);
  if (spec.linkname) writeAscii(h, spec.linkname, 157, 100);
  writeAscii(h, "ustar", 257, 6);
  h[257 + 5] = NUL;
  writeAscii(h, "00", 263, 2);

  // Compute checksum = sum of all header bytes.
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += h[i];
  const chk = sum.toString(8).padStart(6, "0");
  writeAscii(h, chk, 148, 6);
  h[148 + 6] = NUL;
  h[148 + 7] = 0x20;
  return h;
}

/** Build an uncompressed tar buffer from specs. */
export function buildTar(specs: TarEntrySpec[]): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const spec of specs) {
    const isFile = (spec.typeflag ?? "0") === "0";
    const body = isFile ? toBytes(spec.data) : new Uint8Array(0);
    blocks.push(buildHeader(spec, body.byteLength));
    if (body.byteLength > 0) {
      const padded = new Uint8Array(Math.ceil(body.byteLength / BLOCK) * BLOCK);
      padded.set(body, 0);
      blocks.push(padded);
    }
  }
  // Two zero blocks terminate the archive.
  blocks.push(new Uint8Array(BLOCK));
  blocks.push(new Uint8Array(BLOCK));

  const totalLen = blocks.reduce((n, b) => n + b.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let off = 0;
  for (const b of blocks) {
    out.set(b, off);
    off += b.byteLength;
  }
  return out;
}

/** Build a gzip'd tar (.tar.gz bytes) from specs. */
export function buildTarGz(specs: TarEntrySpec[]): Uint8Array {
  return new Uint8Array(gzipSync(Buffer.from(buildTar(specs))));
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
