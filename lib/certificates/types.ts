// Certificate domain types (Day 5).
//
// PRIVACY CONTRACT — read this before adding a field:
//   * `CertificateRecord` is the SERVER-ONLY shape. It may hold internal ids.
//   * `PublicCertificateView` is the ONLY shape allowed to reach an unauthenticated
//     page. It is built by an explicit ALLOWLIST in publicView.ts — a raw DB row is
//     never spread into it. It must never carry: email, username, auth/Clerk ids,
//     internal DB ids (user_id, node_id, certificate id, file id), private storage
//     paths/URLs, the rule snapshot, or the revocation reason (an admin note).
//   * `LearnerCertificateListItem` is for the AUTHENTICATED owner's own list only.

/** Day 5 uses exactly the two status values the Day 1 schema implies. */
export type CertificateStatus = "issued" | "revoked";

/** Why a learner is NOT eligible (never thrown — always returned). */
export type CertificateIneligibleReason =
  | "not_a_credential"
  | "not_visible"
  | "not_enrolled"
  | "no_assessment_data"
  | "below_pass_mark"
  // D7-RR3-001: the credential's ACTIVE authored hierarchy is malformed/ambiguous (e.g. a rogue
  // direct Credential->Unit, a shortcut, or a multiply-parented/shared MCQ). NEW eligibility fails
  // CLOSED rather than silently dropping the offending unit from the requirement set.
  | "invalid_hierarchy";

/** Where the applied pass mark came from. */
export type PassMarkSource = "credential_certificate_metadata" | "credential_metadata" | "default";

/** The best server-graded attempt on one required MCQ unit. */
export interface UnitScore {
  unitId: string;
  percentage: number;
  attemptNumber: number;
}

/** The outcome of evaluating the Day 5 rule. Pure data — no DB rows leak through. */
export type EligibilityResult =
  | {
      eligible: true;
      credentialId: string;
      /** Mean of the best server-graded percentages, 2dp. */
      credentialPercentage: number;
      passMark: number;
      passMarkSource: PassMarkSource;
      unitScores: UnitScore[];
    }
  | {
      eligible: false;
      credentialId: string;
      reason: CertificateIneligibleReason;
      /** Present once assessment data exists, so a near-miss can be explained. */
      credentialPercentage?: number;
      passMark?: number;
      passMarkSource?: PassMarkSource;
      unitScores?: UnitScore[];
    };

/** The rule AS APPLIED, frozen onto the row at issuance. Server-only. */
export interface CertificateRuleSnapshot {
  ruleVersion: string;
  passMark: number;
  passMarkSource: PassMarkSource;
  credentialPercentage: number;
  requiredMcqUnitCount: number;
  unitScores: UnitScore[];
  evaluatedAt: string;
}

/**
 * The frozen presentation fields a PDF would print. Day 5 ships PDF Option C (no
 * renderer — see day5_pdf_decision.md), so nothing renders this yet; it exists so a
 * future PDF is regenerable from the SNAPSHOT ALONE, with no live-data join.
 * Snapshot-safe fields only — no email, no ids.
 */
export interface CertificateTemplateSnapshot {
  templateVersion: string;
  learnerName: string;
  credentialTitle: string;
  credentialCode: string | null;
  issuerName: string | null;
  projectName: string | null;
  issuedAt: string;
  verificationUuid: string;
  verificationUrl: string;
}

/** SERVER-ONLY full record. Never serialize this to a client. */
export interface CertificateRecord {
  id: string;
  userId: string;
  credentialId: string;
  projectId: string | null;
  verificationUuid: string;
  status: CertificateStatus;
  recipientName: string | null;
  credentialTitle: string | null;
  credentialCode: string | null;
  projectName: string | null;
  issuerName: string | null;
  gradeFraction: number | null;
  percentage: number | null;
  passMark: number | null;
  issuedAt: string;
  revokedAt: string | null;
  externalBadgeUrl: string | null;
  sourceSystem: string | null;
  sourceId: string | null;
  pdfFileId: string | null;
}

/** Result of an issuance attempt. Idempotent: a repeat call returns the same row. */
export type IssueResult =
  | { issued: true; certificate: CertificateRecord }
  | { issued: false; alreadyIssued: true; certificate: CertificateRecord }
  | { issued: false; alreadyIssued: false; reason: CertificateIneligibleReason };

/**
 * PUBLIC view model — the ONLY certificate shape an unauthenticated page may render.
 * Allowlisted snapshot fields only (see publicView.ts).
 */
export interface PublicCertificateView {
  verificationUuid: string;
  valid: boolean;
  status: CertificateStatus;
  learnerName: string;
  credentialTitle: string;
  credentialCode: string | null;
  issuerName: string | null;
  projectName: string | null;
  issuedAt: string;
  revokedAt: string | null;
  /** Only when explicitly present AND an http(s) URL. */
  externalBadgeUrl: string | null;
}

/** One row of the AUTHENTICATED owner's own certificate list. */
export interface LearnerCertificateListItem {
  verificationUuid: string;
  credentialTitle: string;
  credentialCode: string | null;
  issuerName: string | null;
  status: CertificateStatus;
  valid: boolean;
  issuedAt: string;
  percentage: number | null;
  /**
   * Day 5 = PDF Option C: ALWAYS false. The UI must render no download affordance
   * while this is false — never a dead link or a disabled-looking button.
   */
  pdfAvailable: boolean;
}
