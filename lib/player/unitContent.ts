// Unit content parsing + LEARNER-SAFE serialization.
//
// content_nodes.metadata holds each unit's typed payload (unit_type + a reading/
// video/mcq object). This module parses that jsonb into the domain types and —
// crucially — produces the LEARNER-SAFE views that strip anything the client must
// never see (the MCQ answer key). It also validates submitted answers against the
// authoritative question/option ids, ignoring unexpected client fields.
//
// PURE logic aside from the sanitizer import: no DB access here.

import { sanitizeReadingHtml } from "./sanitizeHtml";
import {
  DEFAULT_ATTEMPT_LIMIT,
  DEFAULT_PASS_MARK,
  type McqContent,
  type McqContentSafe,
  type McqOption,
  type McqQuestion,
  type PdfContent,
  type PlayerUnitType,
  type ReadingAsset,
  type ReadingContent,
  type VideoContent,
} from "./types";

type Json = Record<string, unknown>;

function asObject(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
}
function asString(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

export function readUnitType(metadata: unknown): PlayerUnitType {
  const meta = asObject(metadata);
  const t = asString(meta?.unit_type);
  if (t === "reading" || t === "video" || t === "mcq" || t === "pdf") return t;
  return "unknown";
}

// --- PDF -----------------------------------------------------------------
/**
 * A PDF unit's stored reference. Deliberately returns only the `files` row id and
 * display text — never a URL or a storage key, because the bytes are private and must be
 * fetched through the enrolment-checked route rather than linked directly.
 */
export function readPdfContent(metadata: unknown): PdfContent | null {
  const meta = asObject(metadata);
  const p = asObject(meta?.pdf);
  if (!p) return null;
  const fileId = asString(p.file_id);
  if (!fileId) return null;
  const size = Number(p.byte_size);
  return {
    fileId,
    filename: asString(p.filename),
    byteSize: Number.isFinite(size) && size > 0 ? Math.floor(size) : null,
    description: asString(p.description),
  };
}

// --- Reading -------------------------------------------------------------
export function readReadingContent(metadata: unknown): ReadingContent | null {
  const meta = asObject(metadata);
  const r = asObject(meta?.reading);
  if (!r) return null;
  const assetsRaw = Array.isArray(r.assets) ? r.assets : [];
  const assets: ReadingAsset[] = assetsRaw
    .map((a) => asObject(a))
    .filter((a): a is Json => a !== null)
    .map((a) => ({ label: asString(a.label) ?? "Attachment", staticRef: asString(a.static_ref) ?? "" }))
    .filter((a) => a.staticRef.length > 0);
  return {
    title: asString(r.title),
    html: asString(r.html) ?? "",
    assets,
  };
}

/** The safe HTML string for rendering (sanitizer output only). */
export function renderableReadingHtml(content: ReadingContent): string {
  return sanitizeReadingHtml(content.html);
}

// --- Video ---------------------------------------------------------------
export function readVideoContent(metadata: unknown): VideoContent | null {
  const meta = asObject(metadata);
  const v = asObject(meta?.video);
  if (!v) return null;
  return {
    provider: "youtube",
    youtubeRef: asString(v.youtube_id) ?? asString(v.youtube) ?? "",
    title: asString(v.title),
    description: asString(v.description),
  };
}

// --- MCQ -----------------------------------------------------------------
function parseOptions(raw: unknown): McqOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((o) => asObject(o))
    .filter((o): o is Json => o !== null)
    .map((o) => ({ id: asString(o.id) ?? "", text: asString(o.text) ?? "" }))
    .filter((o) => o.id.length > 0);
}

/** SERVER-ONLY: full MCQ payload including the answer key. Never serialize this. */
export function readMcqContent(metadata: unknown): McqContent | null {
  const meta = asObject(metadata);
  const m = asObject(meta?.mcq);
  if (!m) return null;

  const questionsRaw = Array.isArray(m.questions) ? m.questions : [];
  const questions: McqQuestion[] = questionsRaw
    .map((q) => asObject(q))
    .filter((q): q is Json => q !== null)
    .map((q) => {
      const options = parseOptions(q.options);
      const optionIds = new Set(options.map((o) => o.id));
      const correct = Array.isArray(q.correct_option_ids) ? q.correct_option_ids : [];
      const correctOptionIds = correct
        .filter((c): c is string => typeof c === "string")
        .filter((c) => optionIds.has(c)); // ignore keys that don't match an option
      return {
        id: asString(q.id) ?? "",
        prompt: asString(q.prompt) ?? "",
        options,
        correctOptionIds,
      };
    })
    .filter((q) => q.id.length > 0 && q.options.length > 0);

  const passMarkRaw = Number(m.pass_mark);
  const attemptLimitRaw = Number(m.attempt_limit);
  const passMark =
    Number.isFinite(passMarkRaw) && passMarkRaw >= 0 && passMarkRaw <= 100
      ? Math.round(passMarkRaw)
      : DEFAULT_PASS_MARK;
  const attemptLimit =
    Number.isFinite(attemptLimitRaw) && attemptLimitRaw >= 1
      ? Math.floor(attemptLimitRaw)
      : DEFAULT_ATTEMPT_LIMIT;

  // Defaults to TRUE: only an explicit `false` makes a quiz practice-only, so every
  // credential authored before this flag existed keeps its current eligibility.
  const countsTowardCertificate = m.counts_toward_certificate !== false;

  return { passMark, attemptLimit, countsTowardCertificate, questions };
}

/** Strip the answer key -> the ONLY MCQ shape allowed to reach the client. */
export function toLearnerSafeMcq(mcq: McqContent): McqContentSafe {
  return {
    passMark: mcq.passMark,
    attemptLimit: mcq.attemptLimit,
    questions: mcq.questions.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      options: q.options.map((o) => ({ id: o.id, text: o.text })),
    })),
  };
}

/**
 * Normalise raw client-submitted answers into `{ [questionId]: selectedOptionId }`,
 * keeping ONLY question ids and option ids that exist in the authoritative payload.
 * Unexpected fields, unknown questions, and unknown option ids are dropped. This is
 * how the server "ignores unexpected client fields" (score/passed/answer-key never
 * come from the client).
 */
export function normaliseSubmittedAnswers(
  mcq: McqContent,
  submitted: unknown,
): Record<string, string> {
  const answers = asObject(submitted) ?? {};
  const out: Record<string, string> = {};
  for (const q of mcq.questions) {
    const picked = answers[q.id];
    if (typeof picked !== "string") continue;
    if (q.options.some((o) => o.id === picked)) out[q.id] = picked;
  }
  return out;
}
