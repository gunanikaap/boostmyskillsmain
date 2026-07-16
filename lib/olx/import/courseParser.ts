// Day 8 OLX import — narrow course parser + mapper (PURE, no DB, no framework).
//
// Walks the supported split-OLX subset (course → chapter → sequential → vertical →
// html/video/problem) and produces a validated `OlxImportPlan`: sections,
// subsections and ordered units, each either a valid builder `UnitInput`
// (reading/video/mcq) or a preserved placeholder for an unsupported block.
//
// SAFETY:
//   * XML is gated for well-formedness with the existing Day 4 validator (which also
//     rejects DTD/ENTITY → XXE) before any bounded regex extraction. Content is never
//     executed and no external entity is resolved.
//   * A block is mapped to a typed unit ONLY if it passes the SAME builder validator
//     the native author flow uses (`validateUnitPayload`). Anything that fails is
//     DOWNGRADED to a placeholder with the reason — never silently dropped, never
//     written as invalid content.
//   * Imported HTML is reduced to the safe reading subset via `sanitizeReadingHtml`
//     before it is ever stored, so nothing executable survives the import.
//
// This is a NEW module; the Day 4 smoke parser (lib/olx/parser.ts) is left untouched.

import { validateXmlWellFormed } from "@/lib/olx/parser";
import { sanitizeReadingHtml } from "@/lib/player/sanitizeHtml";
import { extractYouTubeId } from "@/lib/player/youtube";
import { validateUnitPayload } from "@/lib/admin/builder/validators";
import type { UnitInput } from "@/lib/admin/builder/types";
import { findCourseRootBase } from "./archiveSafety";
import type {
  ImportCounts,
  OlxImportPlan,
  PlannedSection,
  PlannedSubsection,
  PlannedUnit,
  SafeArchiveEntry,
  UnsupportedBlockInfo,
} from "./types";

const decoder = new TextDecoder("utf-8", { fatal: false });
const STATIC_REF_RE = /\/static\/[^\s"'<>)\]]+/gi;
const SNIPPET_MAX = 600;

/** Block child tags that are inline unsupported XBlocks (no leaf file). */
const UNSUPPORTED_INLINE_TAGS = new Set([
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
  "library_content",
  "split_test",
]);

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Decode one XML-entity pass for user-visible text and attributes. */
function decodeXmlEntities(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos|nbsp));/gi, (entity, dec, hex, named) => {
    if (named) {
      switch (named.toLowerCase()) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        case "nbsp":
          return " ";
      }
    }
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    if (!Number.isFinite(code) || code < 0) return entity;
    const legalXmlChar =
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff);
    if (!legalXmlChar) return entity;
    try {
      return String.fromCodePoint(code);
    } catch {
      return entity;
    }
  });
}

/** First attribute value on a raw open-tag string. */
function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"));
  return m ? decodeXmlEntities(m[1]) : null;
}

/** Strip all tags and collapse whitespace to plain text. */
function stripTags(html: string): string {
  return decodeXmlEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value: string, max = SNIPPET_MAX): string {
  return value.length > max ? value.slice(0, max) + "…" : value;
}

interface EntryMap {
  get(path: string): string | null;
  has(path: string): boolean;
}

function buildEntryMap(entries: SafeArchiveEntry[]): EntryMap {
  const map = new Map<string, Uint8Array>();
  for (const e of entries) map.set(e.path, e.bytes);
  return {
    has: (p) => map.has(p),
    get: (p) => {
      const b = map.get(p);
      return b ? decoder.decode(b) : null;
    },
  };
}

/** Read + well-formedness-gate one block XML. Returns null if missing or malformed. */
function readXml(map: EntryMap, path: string): string | null {
  const text = map.get(path);
  if (text == null) return null;
  return validateXmlWellFormed(text).ok ? text : null;
}

/** Ordered `url_name` references to a given child tag inside a container XML. */
function childRefs(xml: string, childTag: string): string[] {
  const re = new RegExp(`<${childTag}\\b[^>]*\\burl_name\\s*=\\s*"([^"]*)"[^>]*/?>`, "gi");
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) out.push(decodeXmlEntities(m[1]));
  return out;
}

interface BlockRef {
  tag: string;
  urlName: string | null;
  rawTag: string;
}

/** Ordered child blocks of a vertical (any element carrying a url_name, plus inline blocks). */
function verticalChildBlocks(verticalXml: string): BlockRef[] {
  const out: BlockRef[] = [];
  const re = /<([a-zA-Z_][\w:-]*)\b([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(verticalXml)) !== null) {
    const tag = m[1].toLowerCase();
    if (tag === "vertical") continue; // the container itself
    const rawAttrs = m[2] ?? "";
    const urlName = attr(`<x ${rawAttrs}>`, "url_name");
    // Keep any element that either names a leaf block or is a known inline XBlock.
    if (urlName || UNSUPPORTED_INLINE_TAGS.has(tag)) {
      out.push({ tag, urlName, rawTag: `<${m[1]}${rawAttrs}>` });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reading / Video / MCQ mapping
// ---------------------------------------------------------------------------

function collectStaticRefs(body: string, into: Set<string>): string[] {
  const refs = body.match(STATIC_REF_RE) ?? [];
  const local: string[] = [];
  for (const r of refs) {
    into.add(r);
    local.push(r);
  }
  return local;
}

/**
 * Build a SAFE reading body from imported OLX HTML. The body is sanitised to the
 * reading allow-list; if nothing visible survives (e.g. an OLX reading that is only
 * a `/static/*.pdf` iframe), an inert placeholder is produced instead. Referenced
 * `/static` assets are appended as an inert note and returned as warnings — a private
 * imported asset is NEVER exposed to a learner by this import.
 */
function buildReadingHtml(
  rawBody: string,
  displayName: string | null,
  staticInto: Set<string>,
): { html: string; warnings: string[]; staticRefs: string[] } {
  const staticRefs = collectStaticRefs(rawBody, staticInto);
  const warnings: string[] = [];
  const safe = sanitizeReadingHtml(rawBody);
  const visible = stripTags(safe);

  let note = "";
  if (staticRefs.length > 0) {
    const list = staticRefs.map((r) => escapeText(r)).join(", ");
    note = `<hr /><p><em>Imported reference materials (not included in this import): ${list}</em></p>`;
    warnings.push(
      `Reading references ${staticRefs.length} /static asset(s) that were not imported: ${staticRefs.join(", ")}`,
    );
  }

  let html: string;
  if (visible.length === 0) {
    // Nothing renderable survived sanitisation — preserve an honest placeholder.
    const label = escapeText(displayName || "Imported reading");
    html =
      `<p>${label}</p>` +
      (note ||
        `<p><em>This reading had no importable text content (its original content was not supported by this import).</em></p>`);
    if (!note) warnings.push("Reading had no importable text content after sanitisation.");
  } else {
    html = safe + note;
  }
  return { html, warnings, staticRefs };
}

/** The correct/label/options of an OLX single-select multiple-choice problem. */
function parseMcqProblem(
  problemXml: string,
): { prompt: string; options: { id: string; text: string }[]; correctId: string | null; supported: boolean } {
  // Only single-select multiplechoiceresponse is supported; checkbox/other → unsupported.
  if (!/<multiplechoiceresponse\b/i.test(problemXml) || /<choiceresponse\b/i.test(problemXml)) {
    return { prompt: "", options: [], correctId: null, supported: false };
  }
  const labelText = problemXml.match(/<label\b[^>]*>([\s\S]*?)<\/label>/i)?.[1];
  const pText = problemXml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1];
  const displayName = attr(problemXml.match(/<problem\b[^>]*>/i)?.[0] ?? "", "display_name");
  const prompt = stripTags(labelText ?? pText ?? displayName ?? "");

  const options: { id: string; text: string }[] = [];
  let correctId: string | null = null;
  const choiceRe = /<choice\b([^>]*)>([\s\S]*?)<\/choice>/gi;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = choiceRe.exec(problemXml)) !== null) {
    i += 1;
    const id = `o${i}`;
    // Drop any <choicehint> before extracting the visible option text.
    const inner = m[2].replace(/<choicehint\b[\s\S]*?<\/choicehint>/gi, "");
    const text = stripTags(inner);
    options.push({ id, text });
    if (/\bcorrect\s*=\s*"true"/i.test(m[1])) {
      // More than one correct → not single-select; leave correctId but flag via count.
      correctId = correctId === null ? id : correctId + ",multi";
    }
  }
  const single = correctId !== null && !correctId.includes("multi");
  return { prompt, options, correctId: single ? correctId : null, supported: single };
}

// ---------------------------------------------------------------------------
// Unit planning
// ---------------------------------------------------------------------------

function placeholderUnit(
  info: UnsupportedBlockInfo,
  warnings: string[],
): PlannedUnit {
  const title = info.displayName?.trim() || `Unsupported: ${info.blockType}`;
  const html =
    `<p><strong>Unsupported content:</strong> ${escapeText(info.blockType)}</p>` +
    `<p><em>${escapeText(info.reason)}</em></p>` +
    `<p>This block was preserved as a placeholder during OLX import. The original archive is retained privately as the recovery source.</p>`;
  const input: UnitInput = { title: truncate(title, 200), unitType: "reading", html };
  return {
    kind: "unsupported",
    title: input.title,
    unitInput: input,
    unsupported: info,
    warnings,
    sourcePath: info.sourcePath,
    sourceUrlName: info.sourceUrlName,
  };
}

function planBlock(
  map: EntryMap,
  base: string,
  block: BlockRef,
  parentContext: string,
  staticInto: Set<string>,
): PlannedUnit {
  const { tag, urlName } = block;
  const mkUnsupported = (reason: string, displayName: string | null, sourcePath: string, rawSnippet: string) =>
    placeholderUnit(
      {
        blockType: tag,
        displayName,
        sourcePath,
        sourceUrlName: urlName,
        parentContext,
        reason,
        rawSnippet: truncate(escapeText(rawSnippet)),
      },
      [],
    );

  // -- Reading (html) ------------------------------------------------------
  if (tag === "html" && urlName) {
    const xmlPath = `${base}/html/${urlName}.xml`;
    const wrapperXml = readXml(map, xmlPath) ?? "";
    const displayName = attr(wrapperXml.match(/<html\b[^>]*>/i)?.[0] ?? "", "display_name");
    const filename = attr(wrapperXml.match(/<html\b[^>]*>/i)?.[0] ?? "", "filename") ?? urlName;
    const body =
      map.get(`${base}/html/${filename}.html`) ??
      map.get(`${base}/html/${urlName}.html`) ??
      // Older inline-html blocks keep the body inside the .xml element.
      (wrapperXml ? stripTags(wrapperXml).length > 0 ? wrapperXml : "" : "");
    const reading = buildReadingHtml(body, displayName, staticInto);
    const input: UnitInput = {
      title: truncate(displayName?.trim() || "Reading", 200),
      unitType: "reading",
      html: reading.html,
    };
    const valid = validateUnitPayload(input);
    if (!valid.ok) {
      return mkUnsupported(`Reading could not be imported: ${valid.error}`, displayName, xmlPath, body);
    }
    return {
      kind: "reading",
      title: input.title,
      unitInput: input,
      unsupported: null,
      warnings: reading.warnings,
      sourcePath: xmlPath,
      sourceUrlName: urlName,
    };
  }

  // -- Video ---------------------------------------------------------------
  if (tag === "video" && urlName) {
    const xmlPath = `${base}/video/${urlName}.xml`;
    const videoXml = readXml(map, xmlPath) ?? "";
    const tagStr = videoXml.match(/<video\b[^>]*>/i)?.[0] ?? videoXml;
    const displayName = attr(tagStr, "display_name");
    const rawRef =
      attr(tagStr, "youtube_id_1_0") ?? attr(tagStr, "youtube") ?? attr(tagStr, "edx_video_id");
    const id = rawRef ? extractYouTubeId(rawRef) : null;
    if (!id) {
      return mkUnsupported(
        "Video has no supported YouTube reference (only non-YouTube or edX-hosted sources).",
        displayName,
        xmlPath,
        tagStr,
      );
    }
    const input: UnitInput = {
      title: truncate(displayName?.trim() || "Video", 200),
      unitType: "video",
      youtubeRef: id,
    };
    const valid = validateUnitPayload(input);
    if (!valid.ok) return mkUnsupported(`Video could not be imported: ${valid.error}`, displayName, xmlPath, tagStr);
    return {
      kind: "video",
      title: input.title,
      unitInput: input,
      unsupported: null,
      warnings: [],
      sourcePath: xmlPath,
      sourceUrlName: urlName,
    };
  }

  // -- Problem (single-select MCQ only) ------------------------------------
  if (tag === "problem" && urlName) {
    const xmlPath = `${base}/problem/${urlName}.xml`;
    const problemXml = readXml(map, xmlPath) ?? "";
    const displayName = attr(problemXml.match(/<problem\b[^>]*>/i)?.[0] ?? "", "display_name");
    const parsed = parseMcqProblem(problemXml);
    if (!parsed.supported || !parsed.correctId) {
      return mkUnsupported(
        "Problem is not a single-select multiple-choice question (unsupported problem type).",
        displayName,
        xmlPath,
        problemXml,
      );
    }
    const input: UnitInput = {
      title: truncate(displayName?.trim() || "Knowledge check", 200),
      unitType: "mcq",
      mcqQuestions: [
        {
          id: "q1",
          prompt: parsed.prompt || displayName || "Question",
          options: parsed.options,
          correctOptionIds: [parsed.correctId],
        },
      ],
    };
    const valid = validateUnitPayload(input);
    if (!valid.ok) {
      return mkUnsupported(`MCQ could not be imported: ${valid.error}`, displayName, xmlPath, problemXml);
    }
    return {
      kind: "mcq",
      title: input.title,
      unitInput: input,
      unsupported: null,
      warnings: [],
      sourcePath: xmlPath,
      sourceUrlName: urlName,
    };
  }

  // -- Everything else: preserved placeholder ------------------------------
  const displayName = attr(block.rawTag, "display_name");
  return mkUnsupported(
    `Block type "${tag}" is not supported by this import and was preserved as a placeholder.`,
    displayName,
    // Inline blocks (e.g. discussion) live in the parent vertical; record the tag as source.
    `${base}/vertical/ (${tag})`,
    block.rawTag,
  );
}

// ---------------------------------------------------------------------------
// Course walk
// ---------------------------------------------------------------------------

export type ParseResult =
  | { ok: true; plan: OlxImportPlan }
  | { ok: false; code: "no_course_root" | "malformed_course_xml"; message: string };

export function parseOlxToPlan(entries: SafeArchiveEntry[]): ParseResult {
  const base = findCourseRootBase(entries);
  if (!base) {
    return { ok: false, code: "no_course_root", message: "No course/course.xml was found in the archive." };
  }
  const map = buildEntryMap(entries);

  const rootXml = readXml(map, `${base}/course.xml`);
  if (!rootXml) {
    return { ok: false, code: "malformed_course_xml", message: "course/course.xml is missing or malformed." };
  }
  const rootTag = rootXml.match(/<course\b[^>]*>/i)?.[0] ?? "";
  const courseId = attr(rootTag, "course");
  const courseOrg = attr(rootTag, "org");
  const run = attr(rootTag, "url_name");

  const staticInto = new Set<string>();
  const warnings: string[] = [];

  // Course structure file lists chapters + carries the course display name.
  let courseTitle: string | null = null;
  let chapterRefs: string[] = [];
  const structureXml = run ? readXml(map, `${base}/course/${run}.xml`) : null;
  if (structureXml) {
    courseTitle = attr(structureXml.match(/<course\b[^>]*>/i)?.[0] ?? "", "display_name");
    chapterRefs = childRefs(structureXml, "chapter");
  } else {
    warnings.push("Course structure file was missing or malformed; chapters were discovered by scanning.");
    // Fall back: every chapter/*.xml, ordered by path for determinism.
    chapterRefs = entries
      .filter((e) => e.path.startsWith(`${base}/chapter/`) && e.path.endsWith(".xml"))
      .map((e) => e.path.slice(`${base}/chapter/`.length, -".xml".length))
      .sort();
  }

  const sections: PlannedSection[] = [];
  for (const chRef of chapterRefs) {
    const chapterXml = readXml(map, `${base}/chapter/${chRef}.xml`);
    if (!chapterXml) {
      warnings.push(`Chapter "${chRef}" was missing or malformed and was skipped.`);
      continue;
    }
    const chapterTitle = attr(chapterXml.match(/<chapter\b[^>]*>/i)?.[0] ?? "", "display_name");
    const subsections: PlannedSubsection[] = [];

    for (const seqRef of childRefs(chapterXml, "sequential")) {
      const sequentialXml = readXml(map, `${base}/sequential/${seqRef}.xml`);
      if (!sequentialXml) {
        warnings.push(`Subsection "${seqRef}" was missing or malformed and was skipped.`);
        continue;
      }
      const seqTitle = attr(sequentialXml.match(/<sequential\b[^>]*>/i)?.[0] ?? "", "display_name");
      const units: PlannedUnit[] = [];

      for (const vertRef of childRefs(sequentialXml, "vertical")) {
        const verticalXml = readXml(map, `${base}/vertical/${vertRef}.xml`);
        if (!verticalXml) {
          warnings.push(`Unit "${vertRef}" was missing or malformed and was skipped.`);
          continue;
        }
        const parentContext = `${chapterTitle ?? chRef} › ${seqTitle ?? seqRef}`;
        for (const block of verticalChildBlocks(verticalXml)) {
          units.push(planBlock(map, base, block, parentContext, staticInto));
        }
      }

      subsections.push({ title: seqTitle?.trim() || seqRef, sourceUrlName: seqRef, units });
    }

    sections.push({ title: chapterTitle?.trim() || chRef, sourceUrlName: chRef, subsections });
  }

  // Fold per-unit warnings into the course-level list too, for the job summary.
  for (const s of sections)
    for (const ss of s.subsections)
      for (const u of ss.units) for (const w of u.warnings) warnings.push(w);

  const staticReferences = [...staticInto].sort();
  const pdfReferences = staticReferences.filter((r) => /\.pdf(\?|#|$)/i.test(r));

  const plan: OlxImportPlan = {
    courseId,
    courseOrg,
    courseRunUrlName: run,
    courseTitle,
    sections,
    staticReferences,
    pdfReferences,
    warnings,
    counts: countPlan(sections, staticReferences, pdfReferences, warnings),
  };
  return { ok: true, plan };
}

function countPlan(
  sections: PlannedSection[],
  staticRefs: string[],
  pdfRefs: string[],
  warnings: string[],
): ImportCounts {
  let subsections = 0;
  let units = 0;
  let reading = 0;
  let video = 0;
  let mcq = 0;
  let unsupported = 0;
  for (const s of sections) {
    subsections += s.subsections.length;
    for (const ss of s.subsections) {
      for (const u of ss.units) {
        units += 1;
        if (u.kind === "reading") reading += 1;
        else if (u.kind === "video") video += 1;
        else if (u.kind === "mcq") mcq += 1;
        else unsupported += 1;
      }
    }
  }
  return {
    sections: sections.length,
    subsections,
    units,
    readingUnits: reading,
    videoUnits: video,
    mcqUnits: mcq,
    unsupportedUnits: unsupported,
    staticReferences: staticRefs.length,
    pdfReferences: pdfRefs.length,
    warnings: warnings.length,
  };
}
