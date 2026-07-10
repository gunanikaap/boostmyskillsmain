// OLX parser — SMOKE TEST scope only.
//
// SAFETY DISCIPLINE:
//   * Reads a .tar.gz entirely IN MEMORY (gunzip + a minimal tar reader). It
//     never writes extracted files to disk, so there is no extraction-traversal
//     surface at all; each entry path is ALSO validated to reject absolute paths,
//     `..`, drive/scheme prefixes and NUL, so nothing resolves outside the root.
//   * XML is inspected with bounded regex extraction — content is NEVER executed
//     and no external entity / DTD is processed.
//   * Fails SAFE: a malformed archive / unreadable entry yields ok:false with a
//     message; an unrecognised block becomes an `unsupported` record rather than
//     throwing. It does NOT attempt full Open edX compatibility.
//
// Only node builtin value imports (node:zlib) — importable directly by the node
// test runner.

import { gunzipSync } from "node:zlib";
import { XMLValidator } from "fast-xml-parser";
import { isValidYouTube, extractYouTubeId } from "@/lib/player/youtube";
import type {
  OlxMalformedEntry,
  OlxMappingProposal,
  OlxParseResult,
  OlxProblemSummary,
  OlxTarEntry,
  OlxUnsupportedBlock,
  OlxVideoSummary,
} from "./types";

// Constructs we refuse to even validate: a DTD / DOCTYPE / ENTITY declaration is
// an XXE vector. We never resolve entities and never process a DTD; a document
// carrying one is rejected outright before validation.
const DTD_RE = /<!DOCTYPE|<!ENTITY|<!\[CDATA\[[\s\S]*<!ENTITY/i;

/**
 * Strict XML well-formedness gate. Uses fast-xml-parser's validator (a real
 * parser, not a regex) so malformed XML cannot be misclassified as a valid
 * block. DTD/entity documents are rejected up front (XXE hardening); the
 * validator itself does not fetch or expand external entities.
 */
export function validateXmlWellFormed(
  xml: string,
): { ok: true } | { ok: false; error: string } {
  if (DTD_RE.test(xml)) {
    return { ok: false, error: "DTD/ENTITY declarations are not allowed" };
  }
  const res = XMLValidator.validate(xml, { allowBooleanAttributes: true });
  if (res === true) return { ok: true };
  const msg = res?.err?.msg ?? "malformed XML";
  const lineCol =
    res?.err?.line != null ? ` (line ${res.err.line}, col ${res.err.col ?? 0})` : "";
  return { ok: false, error: `${msg}${lineCol}` };
}

// Block dirs we understand vs. everything else (candidate unsupported blocks).
const KNOWN_DIRS = new Set([
  "course",
  "chapter",
  "sequential",
  "vertical",
  "video",
  "html",
  "problem",
  "static",
  "assets",
  "about",
  "info",
  "policies",
  "drafts",
]);

// XBlock element tags that can appear inside a vertical but we do not map.
const UNSUPPORTED_CHILD_TAGS = new Set([
  "discussion",
  "openassessment",
  "lti",
  "lti_consumer",
  "drag-and-drop-v2",
  "poll",
  "survey",
  "word_cloud",
  "annotatable",
  "google-document",
  "iframe",
]);

/** Reject any tar entry path that could escape the archive root. */
function safeEntryPath(name: string): string | null {
  if (!name || name.includes("\0")) return null;
  const norm = name.replace(/\\/g, "/").replace(/\/+$/g, "");
  if (norm.length === 0) return null;
  if (norm.startsWith("/")) return null;
  if (/^[A-Za-z]:/.test(norm)) return null;
  if (norm.split("/").some((seg) => seg === "..")) return null;
  return norm;
}

function readOctal(bytes: Uint8Array, start: number, len: number): number {
  let s = "";
  for (let i = start; i < start + len; i++) {
    const c = bytes[i];
    if (c === 0 || c === 0x20) continue;
    s += String.fromCharCode(c);
  }
  const n = parseInt(s, 8);
  return Number.isFinite(n) ? n : 0;
}

function readString(bytes: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = start; i < start + len; i++) {
    const c = bytes[i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/** Gunzip + parse a tar into in-memory entries (regular files only). */
export function extractTarGz(gz: Uint8Array): OlxTarEntry[] {
  const tar = new Uint8Array(gunzipSync(Buffer.from(gz)));
  const entries: OlxTarEntry[] = [];
  let offset = 0;
  let longName: string | null = null;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    // Two consecutive zero blocks mark the end.
    if (header.every((b) => b === 0)) break;

    const rawName = readString(header, 0, 100);
    const prefix = readString(header, 345, 155);
    const size = readOctal(header, 124, 12);
    const typeflag = String.fromCharCode(header[156] || 0x30);
    offset += 512;

    const contentLen = size;
    const content = tar.subarray(offset, offset + contentLen);
    offset += Math.ceil(contentLen / 512) * 512;

    if (typeflag === "L") {
      // GNU long name — the content is the real name of the next entry.
      longName = readString(content, 0, content.length).replace(/\0+$/, "");
      continue;
    }
    if (typeflag === "x" || typeflag === "g") {
      // PAX extended headers — skip (already advanced past content).
      continue;
    }
    if (typeflag !== "0" && typeflag !== "\0" && typeflag !== "") {
      // Not a regular file (dir '5', symlink '2', etc.) — ignore.
      longName = null;
      continue;
    }

    const fullName = longName ?? (prefix ? `${prefix}/${rawName}` : rawName);
    longName = null;
    const safe = safeEntryPath(fullName);
    if (!safe) continue; // reject unsafe entry path (fail safe, skip it)
    entries.push({ path: safe, bytes: content.slice() });
  }
  return entries;
}

function text(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("utf8");
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i"));
  return m ? m[1] : null;
}

/** The top-level block directory a path belongs to (course/, problem/, …). */
function blockDir(path: string): string | null {
  const parts = path.split("/");
  // paths look like "<COURSE>/course/<blockdir>/<file>"
  const idx = parts.indexOf("course");
  if (idx >= 0 && parts.length > idx + 2) return parts[idx + 1];
  return null;
}

function parseProblem(name: string, xml: string): OlxProblemSummary {
  const respMatch = xml.match(/<([a-zA-Z]+response)\b/);
  const responseType = respMatch ? respMatch[1] : null;
  const choices = xml.match(/<choice\b[^>]*>/gi) ?? [];
  const correct = choices.filter((c) => /correct\s*=\s*"true"/i.test(c));
  const isMcq = responseType === "multiplechoiceresponse" || responseType === "choiceresponse";
  return {
    urlName: name,
    displayName: attr(xml.match(/<problem\b[^>]*>/i)?.[0] ?? "", "display_name"),
    responseType,
    choiceCount: choices.length,
    correctChoiceCount: correct.length,
    isMcq,
  };
}

function parseVideo(name: string, xml: string): OlxVideoSummary {
  const tag = xml.match(/<video\b[^>]*>/i)?.[0] ?? xml;
  const rawId = attr(tag, "youtube_id_1_0") ?? attr(tag, "youtube") ?? attr(tag, "edx_video_id");
  const id = rawId ? extractYouTubeId(rawId) : null;
  return {
    urlName: name,
    displayName: attr(tag, "display_name"),
    youtubeId: id,
    valid: id != null && isValidYouTube(id),
  };
}

const STATIC_REF_RE = /\/static\/[^\s"'<>)\]]+/gi;

/** Parse an OLX sample (already-extracted in-memory entries) into a smoke summary. */
export function parseOlx(sampleName: string, entries: OlxTarEntry[]): OlxParseResult {
  const result: OlxParseResult = {
    sampleName,
    ok: false,
    error: null,
    courseId: null,
    courseOrg: null,
    courseTitle: null,
    counts: {
      chapters: 0,
      sequentials: 0,
      verticals: 0,
      units: 0,
      videos: 0,
      html: 0,
      problems: 0,
      mcqProblems: 0,
      unsupported: 0,
      malformed: 0,
    },
    videos: [],
    problems: [],
    unsupported: [],
    malformed: [],
    staticPdfRefs: [],
    staticRefs: [],
  };

  // Block directories whose `.xml` entries we classify and therefore must be
  // strictly well-formed. `.html` bodies are NOT XML and are not gated here.
  const CLASSIFIED_DIRS = new Set([
    "chapter",
    "sequential",
    "vertical",
    "video",
    "html",
    "problem",
  ]);

  try {
    const staticRefs = new Set<string>();
    const unsupported: OlxUnsupportedBlock[] = [];
    const unsupportedDirs = new Set<string>();
    const malformed: OlxMalformedEntry[] = [];

    for (const entry of entries) {
      const dir = blockDir(entry.path);
      const isXml = entry.path.endsWith(".xml");
      const isHtml = entry.path.endsWith(".html");
      const base = entry.path.split("/").pop() ?? entry.path;
      const urlName = base.replace(/\.(xml|html)$/i, "");
      const isCourseXml = /(^|\/)course\/course\.xml$/i.test(entry.path);

      // STRICT well-formedness gate (D4-CODEX-002): any classified `.xml` block
      // entry (or course.xml) that is malformed is recorded and SKIPPED — it is
      // never counted as a valid chapter/vertical/video/html/problem/MCQ.
      if (isXml && (isCourseXml || (dir !== null && CLASSIFIED_DIRS.has(dir)))) {
        const wf = validateXmlWellFormed(text(entry.bytes));
        if (!wf.ok) {
          malformed.push({ path: entry.path, error: wf.error });
          continue; // do not classify malformed XML
        }
      }

      // Root course.xml -> course id / org.
      if (isCourseXml) {
        const tag = text(entry.bytes).match(/<course\b[^>]*>/i)?.[0] ?? "";
        result.courseId = attr(tag, "course") ?? result.courseId;
        result.courseOrg = attr(tag, "org") ?? result.courseOrg;
      }

      // Collect /static references from any textual body.
      if (isXml || isHtml) {
        const body = text(entry.bytes);
        for (const m of body.match(STATIC_REF_RE) ?? []) staticRefs.add(m);
      }

      switch (dir) {
        case "chapter":
          if (isXml) {
            result.counts.chapters++;
            if (!result.courseTitle) {
              // A course display name is not always present; leave null if absent.
            }
          }
          break;
        case "sequential":
          if (isXml) result.counts.sequentials++;
          break;
        case "vertical":
          if (isXml) {
            result.counts.verticals++;
            // Detect unsupported child block references inside the vertical.
            const body = text(entry.bytes);
            const childTags = body.match(/<([a-zA-Z_][\w-]*)\b/g) ?? [];
            for (const raw of childTags) {
              const t = raw.slice(1).toLowerCase();
              if (UNSUPPORTED_CHILD_TAGS.has(t)) {
                unsupported.push({ type: t, ref: entry.path });
              }
            }
          }
          break;
        case "video":
          if (isXml) {
            result.counts.videos++;
            result.videos.push(parseVideo(urlName, text(entry.bytes)));
          }
          break;
        case "html":
          if (isXml) result.counts.html++;
          break;
        case "problem":
          if (isXml) {
            result.counts.problems++;
            const p = parseProblem(urlName, text(entry.bytes));
            result.problems.push(p);
            if (p.isMcq) result.counts.mcqProblems++;
          }
          break;
        default:
          // A block directory we do not recognise -> unsupported bucket (once).
          if (dir && !KNOWN_DIRS.has(dir) && !unsupportedDirs.has(dir)) {
            unsupportedDirs.add(dir);
            unsupported.push({ type: dir, ref: `course/${dir}/` });
          }
          break;
      }
    }

    result.counts.units = result.counts.verticals;
    result.unsupported = unsupported;
    result.counts.unsupported = unsupported.length;
    result.malformed = malformed;
    result.counts.malformed = malformed.length;
    result.staticRefs = [...staticRefs].sort();
    result.staticPdfRefs = result.staticRefs.filter((r) => /\.pdf(\?|#|$)/i.test(r));

    // Malformed XML makes the whole sample fail (D4-CODEX-002): the smoke runner
    // treats ok:false as a failure and exits non-zero. Well-formed but
    // unsupported content is NOT malformed and does not fail the sample.
    if (malformed.length > 0) {
      result.ok = false;
      const first = malformed[0];
      result.error =
        `${malformed.length} malformed XML entr${malformed.length === 1 ? "y" : "ies"}` +
        ` (e.g. ${first.path}: ${first.error})`;
    } else {
      result.ok = true;
    }
  } catch (err) {
    result.ok = false;
    result.error = err instanceof Error ? err.message : "parse_failed";
  }

  return result;
}

/** Propose how a parsed sample would map onto the native content model. */
export function proposeMapping(parsed: OlxParseResult): OlxMappingProposal {
  return {
    credential: {
      code: parsed.courseId,
      title: parsed.courseTitle ?? parsed.courseId,
      sourceCourseId: parsed.courseId,
    },
    sectionsFromChapters: parsed.counts.chapters,
    subsectionsFromSequentials: parsed.counts.sequentials,
    unitsFromVerticals: parsed.counts.verticals,
    unitBreakdown: {
      video: parsed.counts.videos,
      reading: parsed.counts.html,
      mcq: parsed.counts.mcqProblems,
      unsupported: parsed.counts.unsupported,
    },
    unsupportedStrategy:
      "Preserve each unsupported block as a placeholder unit carrying a raw source " +
      "reference + diagnostic metadata (type + archive path); no execution, no import.",
  };
}
