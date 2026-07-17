// Day 7 native builder — shared types.
//
// Types only (no runtime values), so this module is erasable and safe to import
// from the pure validator layer, exactly like lib/admin/content/types.ts.
//
// Day 7 adds NO tables and NO columns. Sections, Subsections and Units are all
// content_nodes rows (node_type 'section' | 'subsection' | 'unit'); the tree and
// its ordering are content_links('contains') rows with a `position`; typed unit
// content lives in content_nodes.metadata exactly as the Day 4 player reads it.

import type { UnitType } from "@/lib/content/validators";
import type { AdminFieldErrors, PublicationStatus, Visibility } from "@/lib/admin/content/types";

/** The three authored structure levels Day 7 introduces to the admin console. */
export type StructureNodeType = "section" | "subsection" | "unit";

export type { UnitType };

/** A node as the builder tree renders it (admin sees state; the learner never does). */
export interface BuilderNode {
  id: string;
  title: string;
  slug: string;
  publication_status: PublicationStatus;
  visibility: Visibility;
  /** content_links.position among its siblings (normalised 1..N by the reorder service). */
  position: number;
}

export interface BuilderUnit extends BuilderNode {
  unitType: UnitType | "unknown";
  /** Server-side payload validity — drives the readiness report and the builder's warnings. */
  payloadOk: boolean;
  payloadError: string | null;
  /** True when a learner has progress or a graded attempt against this unit (blocks deletion). */
  hasLearnerHistory: boolean;
}

export interface BuilderSubsection extends BuilderNode {
  units: BuilderUnit[];
}

export interface BuilderSection extends BuilderNode {
  subsections: BuilderSubsection[];
}

/** The whole ordered tree for one credential, in the SAME order the learner player uses. */
export interface CredentialStructure {
  credentialId: string;
  credentialTitle: string;
  credentialSlug: string;
  code: string | null;
  publication_status: PublicationStatus;
  visibility: Visibility;
  projectId: string | null;
  projectTitle: string | null;
  sections: BuilderSection[];
}

// --- Inputs ---------------------------------------------------------------

export interface SectionInput {
  title: string;
}

export interface SubsectionInput {
  title: string;
}

/**
 * A unit as the ADMIN FORM supplies it (camelCase). The service translates this
 * into the snake_case content_nodes.metadata shape the Day 4 player parses — the
 * translation lives in exactly one place (lib/admin/builder/validators.ts).
 */
export interface UnitInput {
  title: string;
  unitType: UnitType;
  /**
   * video / pdf — optional prose shown above the player or the document.
   *
   * PLAIN TEXT, not HTML. A Reading unit is the place for rich content (it has a
   * sanitiser); a description is a short note, and keeping it plain means React escapes it
   * on render and there is no XSS surface here at all.
   */
  description?: string;
  /** video */
  youtubeRef?: string;
  /** reading */
  html?: string;
  /** pdf — the `files` row id of an already-uploaded private PDF, never a URL or key. */
  pdfFileId?: string;
  /** pdf — display-only original filename. */
  pdfFilename?: string;
  /** pdf — display-only size. */
  pdfByteSize?: number;
  /** mcq — raw form text, parsed and validated server-side. */
  mcqQuestions?: McqQuestionInput[];
  passMark?: number;
  attemptLimit?: number;
  /**
   * mcq — whether this quiz counts toward the credential's certificate.
   * Undefined means TRUE (see UnitMetadata.mcq.counts_toward_certificate): every
   * credential authored before the flag existed keeps its current eligibility.
   */
  countsTowardCertificate?: boolean;
}

export interface McqOptionInput {
  id: string;
  text: string;
}

export interface McqQuestionInput {
  id: string;
  prompt: string;
  options: McqOptionInput[];
  /** Single-select: EXACTLY one id, and it must name one of `options`. */
  correctOptionIds: string[];
}

// --- Certification rule ---------------------------------------------------

/** MVP: one rule type only. Stored at content_nodes.metadata.certificate. */
export type CertificationRuleType = "pass_score";

export interface CertificationRule {
  ruleType: CertificationRuleType;
  /** 0..100. Written to metadata.certificate.pass_mark — the field Day 5 already reads. */
  passMark: number;
  /** True when the value came from stored metadata rather than the Day 5 default. */
  configured: boolean;
}

export interface CertificationRuleInput {
  ruleType: string;
  passMark: number;
}

// --- Publish readiness ----------------------------------------------------

/** A structured readiness report: machine-checkable for tests, renderable for the UI. */
export interface PublishReadinessReport {
  ok: boolean;
  /** Catalogue-level blockers (the Day 6 checks) keyed by field. */
  errors: AdminFieldErrors;
  /** Structure/payload blockers, each pointing at the node that must be fixed. */
  structureErrors: StructureReadinessError[];
}

export interface StructureReadinessError {
  nodeId: string | null;
  nodeType: StructureNodeType | "credential";
  title: string;
  message: string;
}

// --- Reorder --------------------------------------------------------------

export type MoveDirection = "up" | "down";
