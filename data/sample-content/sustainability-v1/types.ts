// Sample-content pack: "BoostMySkills Sustainability Catalogue — Version 1".
//
// These are DATA types for the seed manifest, deliberately separate from the
// runtime player types in lib/player/types.ts. The manifest is authored in
// camelCase for readability; scripts/seed-sample-content.mts is the single place
// that translates it into the snake_case jsonb shapes the existing Day 4 parsers
// expect (`unit_type`, `correct_option_ids`, `pass_mark`, `attempt_limit`,
// `static_ref`). Nothing here changes the content model — it only describes it.

/** Marker carried by EVERY node this pack creates, so the pack is queryable and isolated. */
export const SAMPLE_PACK_ID = "boostmyskills-sustainability-v1";
export const SAMPLE_PACK_VERSION = 1;

/** The exact jsonb fragment merged into every sample node's `metadata`. */
export const SAMPLE_PACK_MARKER = {
  samplePackId: SAMPLE_PACK_ID,
  samplePackVersion: SAMPLE_PACK_VERSION,
  sampleContent: true,
} as const;

export const ORGANISATION = "BoostMySkills";
export const AUTHOR = "BoostMySkills Learning Team";
export const PROJECT_CODE = "BMS";

/**
 * Pass mark and attempt limit for every sample assessment.
 *
 * These are the platform's OWN values (DEFAULT_PASS_MARK / DEFAULT_ATTEMPT_LIMIT in
 * lib/player/types.ts) and the ones the Day 4 seed authored. The pack deliberately
 * does not introduce a different scoring or attempt rule — it reuses the existing one.
 * Consequence (documented, not hidden): a learner gets ONE attempt, exactly as in Day 4.
 */
export const SAMPLE_PASS_MARK = 50;
export const SAMPLE_ATTEMPT_LIMIT = 1;

// --- Units ----------------------------------------------------------------

/**
 * A reading unit. `html` must survive lib/player/sanitizeHtml.ts unchanged in
 * meaning: the allow-list has NO `class`, `style`, `div`, `script`, `iframe` or
 * `data:` URL, so bodies use semantic tags only and `blockquote` for callouts.
 */
export interface ReadingUnitDef {
  kind: "reading";
  slug: string;
  title: string;
  /** Heading shown above the body in the player. */
  readingTitle: string;
  html: string;
}

/** A single-answer MCQ question: exactly four options, exactly one correct. */
export interface McqQuestionDef {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
  /** Exactly one id, and it must be one of `options[].id`. Server-side only. */
  correctOptionId: string;
  /** Shown after submission. Explains WHY, so a wrong answer still teaches. */
  explanation: string;
}

export interface McqUnitDef {
  kind: "mcq";
  slug: string;
  title: string;
  questions: McqQuestionDef[];
}

export type UnitDef = ReadingUnitDef | McqUnitDef;

// --- Structure ------------------------------------------------------------

export interface SubsectionDef {
  slug: string;
  title: string;
  units: UnitDef[];
}

export interface SectionDef {
  slug: string;
  title: string;
  subsections: SubsectionDef[];
}

// --- Credentials / programmes / projects ----------------------------------

export interface ProjectDef {
  /** Deterministic uuid: a5000000-…-0000000000NN */
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
}

export interface CredentialDef {
  /** Deterministic uuid: c5000000-…-0000000000NN */
  id: string;
  code: string;
  slug: string;
  title: string;
  subtitle: string;
  /** Slug of the ProjectDef that `contains` this credential. */
  projectSlug: string;
  /** Rendered on the card/detail page; also `content_nodes.position` for ordering. */
  position: number;
  durationMinutes: number;
  durationText: string;
  tags: string[];
  /** Plain text — `content_nodes.summary` is JSX-escaped, so NO html. */
  overview: string;
  targetAudience: string;
  prerequisites: string;
  /** Exactly four. Plain text — written to `learning_objectives` (JSX-escaped). */
  learningOutcomes: string[];
  /** Exactly three, each with >= 1 subsection. */
  sections: SectionDef[];
}

export interface ProgrammeDef {
  /** Deterministic uuid: b5000000-…-0000000000NN */
  id: string;
  code: string;
  slug: string;
  title: string;
  subtitle: string;
  position: number;
  /** Plain text — `content_nodes.summary`. */
  purpose: string;
  /** Exactly four. */
  outcomes: string[];
  /**
   * Credential CODES, in the exact order they must appear on the programme page.
   * Seeded as `includes` links with position = index + 1.
   */
  credentialCodes: string[];
}

export interface SamplePack {
  packId: string;
  packVersion: number;
  projects: ProjectDef[];
  credentials: CredentialDef[];
  programmes: ProgrammeDef[];
}
