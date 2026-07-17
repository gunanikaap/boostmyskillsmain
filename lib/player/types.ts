// Learner course-player domain types.
//
// The critical distinction here is SERVER vs LEARNER-SAFE. `McqQuestion` carries
// the authoritative `correctOptionIds` and is NEVER serialized to the client;
// `McqQuestionSafe` (no answer key) is the only MCQ shape that reaches React
// props / HTML / browser JS. The grader consumes the server type; the player UI
// consumes the safe type. See lib/player/unitContent.ts.

export type PlayerUnitType = "reading" | "video" | "mcq" | "pdf" | "unknown";

// --- PDF -----------------------------------------------------------------
/**
 * A PDF unit as the player reads it. Carries the `files` row id, NOT a URL or storage
 * key: the object is private, so the player links to the enrolment-checked serving route
 * and never to storage directly.
 */
export interface PdfContent {
  fileId: string;
  filename: string | null;
  byteSize: number | null;
  /** Optional plain-text note shown above the document. Rendered as TEXT, never as HTML. */
  description: string | null;
}

// --- Reading -------------------------------------------------------------
export interface ReadingAsset {
  label: string;
  /** Original OLX-style `/static/*` reference (mapped to a safe storage key for display). */
  staticRef: string;
}
export interface ReadingContent {
  title: string | null;
  /** RAW authored HTML from the DB — must be passed through sanitizeReadingHtml before render. */
  html: string;
  assets: ReadingAsset[];
}

// --- Video ---------------------------------------------------------------
export interface VideoContent {
  provider: "youtube";
  /** Raw stored value (bare id or URL); validated by lib/player/youtube.ts. */
  youtubeRef: string;
  title: string | null;
  /** Optional plain-text note shown above the player. Rendered as TEXT, never as HTML. */
  description: string | null;
}

// --- MCQ -----------------------------------------------------------------
export interface McqOption {
  id: string;
  text: string;
}
/** SERVER-ONLY question (carries the answer key). Never serialized to the client. */
export interface McqQuestion {
  id: string;
  prompt: string;
  options: McqOption[];
  correctOptionIds: string[];
}
/** LEARNER-SAFE question (no answer key). The only MCQ question shape sent to the client. */
export interface McqQuestionSafe {
  id: string;
  prompt: string;
  options: McqOption[];
}
/** SERVER-ONLY MCQ payload (with answer keys). */
export interface McqContent {
  passMark: number;
  attemptLimit: number;
  /**
   * Whether this quiz counts toward the credential's certificate (Day 5 eligibility).
   * TRUE unless the author explicitly turned it off, so content written before the flag
   * existed keeps the eligibility it already had.
   */
  countsTowardCertificate: boolean;
  questions: McqQuestion[];
}
/** LEARNER-SAFE MCQ payload (no answer keys). */
export interface McqContentSafe {
  passMark: number;
  attemptLimit: number;
  questions: McqQuestionSafe[];
}

// --- Grading result ------------------------------------------------------
export interface GradedQuestion {
  questionId: string;
  correct: boolean;
}
export interface GradeResult {
  /** Number of fully-correct questions. */
  score: number;
  maxScore: number;
  /** 0..100, computed on the server only. */
  percentage: number;
  passMark: number;
  passed: boolean;
  attemptNumber: number;
  perQuestion: GradedQuestion[];
}

// Defaults (used when a unit does not configure them).
export const DEFAULT_PASS_MARK = 50;
export const DEFAULT_ATTEMPT_LIMIT = 1;
