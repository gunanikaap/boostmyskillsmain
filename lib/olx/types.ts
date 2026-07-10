// OLX (Open Learning XML) smoke-test types.
//
// This is a PARSER + MAPPING SMOKE TEST only — it never imports OLX into
// PostgreSQL, never executes embedded content, and never resolves paths outside
// the sample archive. The types below describe what the parser reports and how a
// sample would map onto the native content model (credential/section/subsection/
// unit) for a LATER import day.

export type OlxBlockType =
  | "chapter"
  | "sequential"
  | "vertical"
  | "video"
  | "html"
  | "problem"
  | "unknown";

export interface OlxTarEntry {
  /** Archive-relative path (validated to stay inside the archive root). */
  path: string;
  bytes: Uint8Array;
}

export interface OlxProblemSummary {
  urlName: string;
  displayName: string | null;
  /** e.g. "multiplechoiceresponse". */
  responseType: string | null;
  choiceCount: number;
  correctChoiceCount: number;
  isMcq: boolean;
}

export interface OlxVideoSummary {
  urlName: string;
  displayName: string | null;
  youtubeId: string | null;
  valid: boolean;
}

export interface OlxUnsupportedBlock {
  /** The XBlock/element tag we could not map (e.g. "discussion", "openassessment"). */
  type: string;
  /** Where it was referenced/defined. */
  ref: string;
}

export interface OlxMalformedEntry {
  /** Archive-relative path of the malformed XML entry. */
  path: string;
  /** Safe, human-readable well-formedness error (no local secrets). */
  error: string;
}

export interface OlxParseResult {
  sampleName: string;
  ok: boolean;
  error: string | null;

  courseId: string | null;
  courseOrg: string | null;
  courseTitle: string | null;

  counts: {
    chapters: number;
    sequentials: number;
    verticals: number;
    units: number;
    videos: number;
    html: number;
    problems: number;
    mcqProblems: number;
    unsupported: number;
    /** Count of `.xml` block entries that failed strict well-formedness. */
    malformed: number;
  };

  videos: OlxVideoSummary[];
  problems: OlxProblemSummary[];
  unsupported: OlxUnsupportedBlock[];
  /** Malformed XML entries (never classified as a valid block). */
  malformed: OlxMalformedEntry[];

  /** `/static/*.pdf` (and other /static/*) references found in html/problem bodies. */
  staticPdfRefs: string[];
  staticRefs: string[];
}

/** Proposed mapping of an OLX sample onto the native content model. */
export interface OlxMappingProposal {
  credential: { code: string | null; title: string | null; sourceCourseId: string | null };
  sectionsFromChapters: number;
  subsectionsFromSequentials: number;
  unitsFromVerticals: number;
  unitBreakdown: { video: number; reading: number; mcq: number; unsupported: number };
  unsupportedStrategy: string;
}
