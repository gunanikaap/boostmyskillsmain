// Day 7 native builder — server-side validation.
//
// Everything an admin form can post is validated HERE, on the server, before it
// reaches the database. Nothing a client sends is trusted: not the node kind, not
// the parent type, not the answer key, not a score, not a pass status.
//
// This module is the ONE place that translates the builder's camelCase form input
// into the snake_case content_nodes.metadata shape the Day 4 player already parses
// (lib/player/unitContent.ts). There is deliberately no second unit-content schema.
//
// TRUST BOUNDARY FOR READING HTML — read this before changing it:
//
//   The player sanitises Reading HTML at RENDER time (renderableReadingHtml ->
//   sanitizeReadingHtml, the only input to dangerouslySetInnerHTML). That is the
//   established boundary and it stays exactly where it is.
//
//   The builder therefore stores the authored HTML RAW, as the Day 1-6 seeds do,
//   and REJECTS dangerous content at write time instead of rewriting it. It does
//   not sanitise on write, because sanitizeReadingHtml is NOT idempotent over
//   attribute values: escapeAttr turns `&` into `&amp;`, so a second pass over its
//   own output would re-escape it to `&amp;amp;` and corrupt every URL containing
//   a query string. Rejecting-on-write + sanitising-on-render gives defence in
//   depth with no double-encoding bug: unsafe content never lands in the database,
//   and anything that somehow did would still be neutralised before it renders.

import { validateHierarchyEdge, isUnitType, type Relation, type UnitType } from "@/lib/content/validators";
import type { NodeType } from "@/lib/db/content";
import { extractYouTubeId } from "@/lib/player/youtube";
import { isSafeUrl, sanitizeReadingHtml } from "@/lib/player/sanitizeHtml";
import { DEFAULT_ATTEMPT_LIMIT, DEFAULT_PASS_MARK } from "@/lib/player/types";
import type {
  CertificationRule,
  CertificationRuleInput,
  McqQuestionInput,
  SectionInput,
  StructureNodeType,
  SubsectionInput,
  UnitInput,
} from "./types";

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 2000;
const HTML_MAX = 100_000;
const PROMPT_MAX = 2000;
const OPTION_TEXT_MAX = 500;
const MAX_QUESTIONS = 50;
const MAX_OPTIONS = 10;

export const STRUCTURE_NODE_TYPES: readonly StructureNodeType[] = ["section", "subsection", "unit"];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export interface ValidationResult {
  ok: boolean;
  error?: string;
}

/** A validated unit payload, ready to be merged into content_nodes.metadata. */
export interface UnitMetadata {
  unit_type: UnitType;
  video?: {
    provider: "youtube";
    youtube_id: string;
    title: string | null;
    /** Optional plain-text note shown above the player. Null when not authored. */
    description: string | null;
  };
  reading?: { title: string | null; html: string; assets: never[] };
  /**
   * PDF unit. Only the `files` row id is stored — never a URL and never a storage key,
   * so the bytes can only be reached through the enrolment-checked serving route
   * (app/learn/[credentialSlug]/[unitId]/pdf). The filename is display text only.
   */
  pdf?: {
    file_id: string;
    filename: string | null;
    byte_size: number | null;
    /** Optional plain-text note shown above the document. Null when not authored. */
    description: string | null;
  };
  mcq?: {
    pass_mark: number;
    attempt_limit: number;
    /**
     * Whether this quiz counts toward the credential's certificate.
     *
     * DEFAULT TRUE — the Day 5 rule already treats every visible MCQ as required, so
     * defaulting to true keeps every existing credential's eligibility EXACTLY as it was.
     * Setting it false makes the quiz practice-only: it is excluded from the required set
     * and from the average that is compared against the pass mark.
     */
    counts_toward_certificate: boolean;
    questions: Array<{
      id: string;
      prompt: string;
      options: Array<{ id: string; text: string }>;
      correct_option_ids: string[];
    }>;
  };
}

// ---------------------------------------------------------------------------
// Kind + hierarchy
// ---------------------------------------------------------------------------

/** True for the three structure kinds the builder may author. */
export function validateContentNodeKind(value: unknown): value is StructureNodeType {
  return typeof value === "string" && (STRUCTURE_NODE_TYPES as readonly string[]).includes(value);
}

/**
 * The authored parent -> child pair. This delegates to the Day 3 hierarchy authority
 * (lib/content/validators.ts) rather than restating the rules, so there is exactly
 * ONE definition of a legal edge in the codebase.
 *
 * Legal here: credential->section, section->subsection, subsection->unit.
 * Everything else is rejected, including project->unit, programme->section,
 * programme->subsection, programme->unit, section->section, subsection->credential
 * and unit->anything.
 */
export function validateParentChildPair(
  parentType: unknown,
  childType: unknown,
  relation: Relation = "contains",
): ValidationResult {
  const edge = validateHierarchyEdge(parentType, childType, relation);
  if (edge.ok) return { ok: true };
  return { ok: false, error: "That parent cannot contain that kind of content." };
}

// ---------------------------------------------------------------------------
// Section / Subsection
// ---------------------------------------------------------------------------

function validateTitle(title: unknown): ValidationResult {
  const t = text(title);
  if (t.length === 0) return { ok: false, error: "A title is required." };
  if (t.length > TITLE_MAX) return { ok: false, error: `A title must be ${TITLE_MAX} characters or fewer.` };
  return { ok: true };
}

export function validateSectionInput(input: SectionInput): ValidationResult {
  return validateTitle(input.title);
}

export function validateSubsectionInput(input: SubsectionInput): ValidationResult {
  return validateTitle(input.title);
}

// ---------------------------------------------------------------------------
// Unit payloads
// ---------------------------------------------------------------------------

/**
 * VIDEO. Only a recognised YouTube URL form or a bare video ID is accepted, and the
 * value is NORMALISED to the bare 11-char id via the existing Day 4 helper. Arbitrary
 * iframe/embed HTML, javascript:/data: URLs and non-YouTube hosts all fail here, so
 * executable embed markup supplied by an admin can never reach the database — the
 * renderer builds the embed URL itself from the stored id.
 */
export function validateVideoUnitPayload(
  input: Pick<UnitInput, "youtubeRef" | "title">,
): { ok: true; youtubeId: string } | { ok: false; error: string } {
  const raw = text(input.youtubeRef);
  if (raw.length === 0) {
    return { ok: false, error: "A YouTube video URL or ID is required." };
  }
  const id = extractYouTubeId(raw);
  if (!id) {
    return {
      ok: false,
      error: "Enter a YouTube video ID or a supported YouTube URL. Embed code and other hosts are not accepted.",
    };
  }
  return { ok: true, youtubeId: id };
}

/** Constructs that must never be authored, even though the renderer would also strip them. */
const DANGEROUS_HTML = [
  /<\s*script\b/i,
  /<\s*\/?\s*(iframe|object|embed|applet|frame|frameset|form|input|button|select|textarea|svg|math|link|meta|base|style|noscript|template)\b/i,
  /\son[a-z]+\s*=/i, // event handlers: onerror=, onclick=, ...
];

/** Every href/src value in the authored HTML, so each can be checked against isSafeUrl. */
function extractUrlAttributes(html: string): string[] {
  const out: string[] = [];
  const re = /\b(?:href|src)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    out.push(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

/**
 * READING. Stored raw (see the trust-boundary note at the top of this file) but only
 * after it is proven safe: scripts, iframes/embeds, event handlers and unsafe URL
 * protocols are REJECTED rather than silently stripped, so the admin is told what is
 * wrong instead of quietly losing content.
 *
 * The body must also survive the sanitiser with something left to show — content that
 * would render empty is rejected as invalid rather than shipped as a blank unit.
 */
export function validateReadingUnitPayload(
  input: Pick<UnitInput, "html">,
): { ok: true; html: string } | { ok: false; error: string } {
  const html = typeof input.html === "string" ? input.html.trim() : "";
  if (html.length === 0) return { ok: false, error: "Reading content is required." };
  if (html.length > HTML_MAX) {
    return { ok: false, error: `Reading content must be ${HTML_MAX} characters or fewer.` };
  }

  for (const pattern of DANGEROUS_HTML) {
    if (pattern.test(html)) {
      return {
        ok: false,
        error:
          "Reading content may not contain scripts, iframes, embedded objects, forms or event handlers.",
      };
    }
  }

  for (const url of extractUrlAttributes(html)) {
    if (!isSafeUrl(url)) {
      return { ok: false, error: "Reading content contains a link or image with an unsafe URL." };
    }
  }

  // Must still render as something once the player's sanitiser has run.
  if (sanitizeReadingHtml(html).replace(/<[^>]*>/g, "").trim().length === 0) {
    return { ok: false, error: "Reading content is empty once unsupported markup is removed." };
  }

  return { ok: true, html };
}

/**
 * The pass mark for an MCQ unit or a credential certification rule: a whole number
 * 0..100. Mirrors the validation idiom in readMcqContent / readConfiguredPassMark so
 * the codebase has one rule, not three.
 */
export function isValidPassMark(value: unknown): boolean {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100;
}

export function isValidAttemptLimit(value: unknown): boolean {
  const n = Number(value);
  return Number.isFinite(n) && Number.isInteger(n) && n >= 1;
}

/**
 * MCQ. The shape here is the one the EXISTING Day 4 grader consumes — no second
 * assessment schema, no question bank, no randomisation.
 *
 * SINGLE-SELECT IS LOAD-BEARING, not a style choice. lib/player/grade.ts marks a
 * question correct only when `correctOptionIds.length === 1` and that id equals the
 * learner's pick. A question authored with zero or two-plus correct options would be
 * graded WRONG FOR EVERY LEARNER, forever, and no one would notice until certificates
 * silently stopped being earned. So exactly one correct option is required, and it
 * must name a real option on that question.
 *
 * readMcqContent additionally DROPS questions with an empty id or no valid options, so
 * those are rejected here too — a silently-vanishing question is worse than an error.
 */
export function validateMcqUnitPayload(
  input: Pick<UnitInput, "mcqQuestions" | "passMark" | "attemptLimit">,
):
  | { ok: true; questions: McqQuestionInput[]; passMark: number; attemptLimit: number }
  | { ok: false; error: string } {
  const questions = Array.isArray(input.mcqQuestions) ? input.mcqQuestions : [];
  if (questions.length === 0) {
    return { ok: false, error: "At least one question is required." };
  }
  if (questions.length > MAX_QUESTIONS) {
    return { ok: false, error: `A unit may have at most ${MAX_QUESTIONS} questions.` };
  }

  const seenQuestionIds = new Set<string>();
  for (const [i, q] of questions.entries()) {
    const n = i + 1;
    const qId = text(q?.id);
    if (qId.length === 0) return { ok: false, error: `Question ${n} is missing an id.` };
    if (seenQuestionIds.has(qId)) return { ok: false, error: `Question ${n} has a duplicate id.` };
    seenQuestionIds.add(qId);

    const prompt = text(q?.prompt);
    if (prompt.length === 0) return { ok: false, error: `Question ${n} needs a prompt.` };
    if (prompt.length > PROMPT_MAX) {
      return { ok: false, error: `Question ${n} prompt must be ${PROMPT_MAX} characters or fewer.` };
    }

    const options = Array.isArray(q?.options) ? q.options : [];
    if (options.length < 2) {
      return { ok: false, error: `Question ${n} needs at least two options.` };
    }
    if (options.length > MAX_OPTIONS) {
      return { ok: false, error: `Question ${n} may have at most ${MAX_OPTIONS} options.` };
    }

    const seenOptionIds = new Set<string>();
    for (const o of options) {
      const oId = text(o?.id);
      if (oId.length === 0) return { ok: false, error: `Question ${n} has an option with no id.` };
      if (seenOptionIds.has(oId)) {
        return { ok: false, error: `Question ${n} has duplicate option ids.` };
      }
      seenOptionIds.add(oId);
      const oText = text(o?.text);
      if (oText.length === 0) return { ok: false, error: `Question ${n} has an option with no text.` };
      if (oText.length > OPTION_TEXT_MAX) {
        return { ok: false, error: `Question ${n} has an option longer than ${OPTION_TEXT_MAX} characters.` };
      }
    }

    const correct = Array.isArray(q?.correctOptionIds)
      ? q.correctOptionIds.filter((c): c is string => typeof c === "string").map((c) => c.trim())
      : [];
    if (correct.length !== 1) {
      return { ok: false, error: `Question ${n} must have exactly one correct answer.` };
    }
    if (!seenOptionIds.has(correct[0])) {
      return { ok: false, error: `Question ${n}'s correct answer does not match any of its options.` };
    }
  }

  const passMark = input.passMark ?? DEFAULT_PASS_MARK;
  if (!isValidPassMark(passMark)) {
    return { ok: false, error: "The pass mark must be a number between 0 and 100." };
  }
  const attemptLimit = input.attemptLimit ?? DEFAULT_ATTEMPT_LIMIT;
  if (!isValidAttemptLimit(attemptLimit)) {
    return { ok: false, error: "The attempt limit must be a whole number of 1 or more." };
  }

  return {
    ok: true,
    questions,
    passMark: Math.round(Number(passMark)),
    attemptLimit: Math.floor(Number(attemptLimit)),
  };
}

/**
 * Optional plain-text description for a video / PDF unit.
 *
 * Returns null for "not authored" so an empty box never stores an empty string, and the
 * player has one thing to check. Deliberately NOT HTML: React escapes a text node, so
 * this field carries no XSS surface. Rich content belongs in a Reading unit, which has a
 * sanitiser for exactly that.
 */
export function validateUnitDescription(
  value: unknown,
): { ok: true; description: string | null } | { ok: false; error: string } {
  const description = text(value);
  if (description.length === 0) return { ok: true, description: null };
  if (description.length > DESCRIPTION_MAX) {
    return { ok: false, error: `The description must be ${DESCRIPTION_MAX} characters or fewer.` };
  }
  return { ok: true, description };
}

/**
 * PDF. The unit stores a `files` row id, NOT a URL or a storage key: the bytes are private
 * and may only be reached through the enrolment-checked serving route. Accepting a URL
 * here would let an admin point a learner at an arbitrary host, and accepting a storage
 * key would leak the private object layout into content metadata.
 */
export function validatePdfUnitPayload(
  input: Pick<UnitInput, "pdfFileId" | "pdfFilename" | "pdfByteSize">,
): { ok: true; fileId: string; filename: string | null; byteSize: number | null } | { ok: false; error: string } {
  const fileId = text(input.pdfFileId);
  if (fileId.length === 0) {
    return { ok: false, error: "Upload a PDF for this unit." };
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId)) {
    return { ok: false, error: "That PDF reference is not valid." };
  }
  const filename = text(input.pdfFilename);
  const size = Number(input.pdfByteSize);
  return {
    ok: true,
    fileId,
    filename: filename.length > 0 ? filename.slice(0, TITLE_MAX) : null,
    byteSize: Number.isFinite(size) && size > 0 ? Math.floor(size) : null,
  };
}

/**
 * Validate a unit and BUILD its metadata payload in one pass, so a valid unit and the
 * exact bytes written to the database can never disagree.
 */
export function validateUnitPayload(
  input: UnitInput,
): { ok: true; metadata: UnitMetadata } | { ok: false; error: string } {
  const title = validateTitle(input.title);
  if (!title.ok) return { ok: false, error: title.error! };

  if (!isUnitType(input.unitType)) {
    return { ok: false, error: "Choose a unit type: Video, Reading, PDF or MCQ." };
  }
  const unitTitle = text(input.title);

  // Shared by the video and pdf branches below.
  const describe = validateUnitDescription(input.description);
  if (!describe.ok) return describe;

  if (input.unitType === "pdf") {
    const pdf = validatePdfUnitPayload(input);
    if (!pdf.ok) return pdf;
    return {
      ok: true,
      metadata: {
        unit_type: "pdf",
        pdf: {
          file_id: pdf.fileId,
          filename: pdf.filename,
          byte_size: pdf.byteSize,
          description: describe.description,
        },
      },
    };
  }

  if (input.unitType === "video") {
    const video = validateVideoUnitPayload(input);
    if (!video.ok) return video;
    return {
      ok: true,
      metadata: {
        unit_type: "video",
        video: {
          provider: "youtube",
          youtube_id: video.youtubeId,
          title: unitTitle,
          description: describe.description,
        },
      },
    };
  }

  if (input.unitType === "reading") {
    const reading = validateReadingUnitPayload(input);
    if (!reading.ok) return reading;
    return {
      ok: true,
      metadata: {
        unit_type: "reading",
        // `assets` stays empty: the builder does not author OLX /static references,
        // and an admin must never be able to point a learner at a private storage path.
        reading: { title: unitTitle, html: reading.html, assets: [] },
      },
    };
  }

  const mcq = validateMcqUnitPayload(input);
  if (!mcq.ok) return mcq;
  return {
    ok: true,
    metadata: {
      unit_type: "mcq",
      mcq: {
        pass_mark: mcq.passMark,
        attempt_limit: mcq.attemptLimit,
        // Defaults to TRUE when the author says nothing, so every credential written
        // before this flag existed keeps the exact eligibility it already had.
        counts_toward_certificate: input.countsTowardCertificate !== false,
        questions: mcq.questions.map((q) => ({
          id: text(q.id),
          prompt: text(q.prompt),
          options: q.options.map((o) => ({ id: text(o.id), text: text(o.text) })),
          // The answer key. Server-side only: toLearnerSafeMcq() whitelists the fields
          // that reach the client and this is not one of them.
          correct_option_ids: [q.correctOptionIds[0].trim()],
        })),
      },
    },
  };
}

/**
 * Re-validate a unit as it currently stands in the DATABASE. Used by publish readiness
 * so a unit that was written before a rule tightened, or edited by an older code path,
 * still cannot sneak into a published credential.
 */
export function validateStoredUnitMetadata(metadata: unknown): ValidationResult {
  const meta = (metadata && typeof metadata === "object" ? metadata : {}) as Record<string, unknown>;
  const unitType = meta.unit_type;
  if (!isUnitType(unitType)) {
    return { ok: false, error: "This unit has no valid type (Video, Reading, PDF or MCQ)." };
  }

  if (unitType === "video") {
    const video = (meta.video ?? {}) as Record<string, unknown>;
    const ref = video.youtube_id ?? video.youtube;
    if (!extractYouTubeId(ref)) {
      return { ok: false, error: "This video unit has no valid YouTube reference." };
    }
    return { ok: true };
  }

  if (unitType === "reading") {
    const reading = (meta.reading ?? {}) as Record<string, unknown>;
    return validateReadingUnitPayload({ html: typeof reading.html === "string" ? reading.html : "" });
  }

  if (unitType === "pdf") {
    const pdf = (meta.pdf ?? {}) as Record<string, unknown>;
    const check = validatePdfUnitPayload({
      pdfFileId: typeof pdf.file_id === "string" ? pdf.file_id : "",
    });
    return check.ok ? { ok: true } : { ok: false, error: check.error };
  }

  const mcq = (meta.mcq ?? {}) as Record<string, unknown>;
  const rawQuestions = Array.isArray(mcq.questions) ? mcq.questions : [];
  const questions: McqQuestionInput[] = rawQuestions.map((q) => {
    const qq = (q ?? {}) as Record<string, unknown>;
    const rawOptions = Array.isArray(qq.options) ? qq.options : [];
    return {
      id: typeof qq.id === "string" ? qq.id : "",
      prompt: typeof qq.prompt === "string" ? qq.prompt : "",
      options: rawOptions.map((o) => {
        const oo = (o ?? {}) as Record<string, unknown>;
        return {
          id: typeof oo.id === "string" ? oo.id : "",
          text: typeof oo.text === "string" ? oo.text : "",
        };
      }),
      correctOptionIds: Array.isArray(qq.correct_option_ids)
        ? qq.correct_option_ids.filter((c): c is string => typeof c === "string")
        : [],
    };
  });

  const result = validateMcqUnitPayload({
    mcqQuestions: questions,
    passMark: mcq.pass_mark as number | undefined,
    attemptLimit: mcq.attempt_limit as number | undefined,
  });
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

// ---------------------------------------------------------------------------
// Certification rule
// ---------------------------------------------------------------------------

/**
 * The MVP rule: a pass-score threshold on the Credential. The stored shape is the one
 * lib/certificates/eligibility.ts ALREADY reads — metadata.certificate.pass_mark — so
 * configuring it here changes the real rule with no adapter and no second engine.
 */
export function validateCertificationRule(
  input: CertificationRuleInput,
): { ok: true; rule: { rule_type: "pass_score"; pass_mark: number } } | { ok: false; error: string } {
  if (input.ruleType !== "pass_score") {
    return { ok: false, error: "The only supported rule type is a pass score." };
  }
  if (!isValidPassMark(input.passMark)) {
    return { ok: false, error: "The pass threshold must be a number between 0 and 100." };
  }
  return { ok: true, rule: { rule_type: "pass_score", pass_mark: Math.round(Number(input.passMark)) } };
}

/**
 * Read the effective rule for a credential. Mirrors resolveCredentialPassMark's
 * precedence exactly (certificate.pass_mark -> pass_mark -> default 50), so the admin
 * UI always displays the threshold the certificate service would actually apply.
 */
export function readCertificationRule(metadata: unknown): CertificationRule {
  const meta = (metadata && typeof metadata === "object" ? metadata : {}) as Record<string, unknown>;
  const certificate = (meta.certificate ?? {}) as Record<string, unknown>;

  if (isValidPassMark(certificate.pass_mark)) {
    return {
      ruleType: "pass_score",
      passMark: Math.round(Number(certificate.pass_mark)),
      configured: true,
    };
  }
  if (isValidPassMark(meta.pass_mark)) {
    return { ruleType: "pass_score", passMark: Math.round(Number(meta.pass_mark)), configured: true };
  }
  return { ruleType: "pass_score", passMark: DEFAULT_PASS_MARK, configured: false };
}

/** Node types that may be authored as children in the builder, for form validation. */
export function isStructureNodeType(value: unknown): value is StructureNodeType {
  return validateContentNodeKind(value);
}

// ---------------------------------------------------------------------------
// MCQ form parsing
// ---------------------------------------------------------------------------

/** How many question/option slots the MCQ form renders (and therefore how many we parse). */
export const MCQ_MAX_QUESTIONS = 10;
export const MCQ_MAX_OPTIONS = 6;

function field(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Parse the MCQ grid out of FormData. Lives here, with the validators, because it is pure
 * — no database, no framework — which keeps the whole MCQ path unit-testable.
 *
 * Ids are STABLE: the form round-trips the existing `q<i>_id` / `q<i>_opt<j>_id` hidden
 * fields when editing, so re-saving a unit does not renumber its questions or options
 * underneath the answers already recorded in assessment_attempts. New rows get a
 * deterministic id derived from their slot.
 *
 * Nothing here decides correctness — it only collects what was posted, and it reads ONLY
 * the `q*` fields. A client that also posts `score`, `passed`, `percentage` or
 * `correct_option_ids` is simply not listened to. The answer key is then validated
 * (exactly one, must match a real option) by validateMcqUnitPayload.
 */
export function parseMcqQuestions(formData: FormData): McqQuestionInput[] {
  const questions: McqQuestionInput[] = [];

  for (let i = 1; i <= MCQ_MAX_QUESTIONS; i++) {
    const prompt = field(formData, `q${i}_prompt`);
    if (prompt.length === 0) continue; // an empty slot is simply not a question

    const questionId = field(formData, `q${i}_id`) || `q${i}`;
    const options: { id: string; text: string }[] = [];
    for (let j = 1; j <= MCQ_MAX_OPTIONS; j++) {
      const optionText = field(formData, `q${i}_opt${j}`);
      if (optionText.length === 0) continue;
      options.push({ id: field(formData, `q${i}_opt${j}_id`) || `o${j}`, text: optionText });
    }

    const correct = field(formData, `q${i}_correct`);
    questions.push({
      id: questionId,
      prompt,
      options,
      correctOptionIds: correct.length > 0 ? [correct] : [],
    });
  }

  return questions;
}

/** The parent node type each structure kind must hang under. */
export const PARENT_OF: Readonly<Record<StructureNodeType, NodeType>> = {
  section: "credential",
  subsection: "section",
  unit: "subsection",
};
