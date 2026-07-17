// Day 5 — Micro Credential certificate ELIGIBILITY. The single, authoritative home
// of the rule (documented in docs/ai-findings/day5_certificate_rule.md).
//
// INTEGRITY:
//   * The evaluator takes ONLY (userId, credentialId). There is no parameter through
//     which a client could supply a score, percentage, `passed`, `result`,
//     `completion` or `eligible` value — such a field has nowhere to enter.
//   * `userId` is always server-derived by the caller (auth adapter / server action).
//   * Day 5 NEVER re-grades. The score is read from the `assessment_attempts` rows
//     that Day 4's server-side grader (lib/player/grade.ts) already wrote from the
//     server-held answer key.
//   * Enrolment and visibility reuse the existing Day 3 services — they are not
//     reimplemented here, so Day 5 can never disagree with the catalogue or player.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { isNodeEffectivelyVisible, getEligibleUnitIdsUnder } from "@/lib/content/visibility";
import {
  inspectCredentialHierarchyIntegrity,
  unitHasExactPathInCredential,
} from "@/lib/content/hierarchyIntegrity";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { readMcqContent, readUnitType } from "@/lib/player/unitContent";
import { DEFAULT_PASS_MARK } from "@/lib/player/types";
import type { EligibilityResult, PassMarkSource, UnitScore } from "./types";

/** The rule version frozen onto every issued row's `rule_snapshot`. */
export const CERTIFICATE_RULE_VERSION = "day5.v1";

type Json = Record<string, unknown>;

function asObject(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
}

/**
 * A configured pass mark is honoured only when it is a finite number in 0..100.
 * Mirrors exactly how `readMcqContent` validates a unit's pass_mark, so the codebase
 * has ONE validation idiom rather than two.
 */
function readConfiguredPassMark(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n);
}

/**
 * The credential's pass mark, resolved SERVER-SIDE from its own content metadata:
 *   1. metadata.certificate.pass_mark
 *   2. metadata.pass_mark
 *   3. DEFAULT_PASS_MARK (50) — reused from lib/player/types.ts, not redefined.
 */
export function resolveCredentialPassMark(credentialMetadata: unknown): {
  passMark: number;
  passMarkSource: PassMarkSource;
} {
  const meta = asObject(credentialMetadata);

  const fromCertificate = readConfiguredPassMark(asObject(meta?.certificate)?.pass_mark);
  if (fromCertificate !== null) {
    return { passMark: fromCertificate, passMarkSource: "credential_certificate_metadata" };
  }

  const fromCredential = readConfiguredPassMark(meta?.pass_mark);
  if (fromCredential !== null) {
    return { passMark: fromCredential, passMarkSource: "credential_metadata" };
  }

  return { passMark: DEFAULT_PASS_MARK, passMarkSource: "default" };
}

/** Mean of the best percentages, rounded to 2dp. Deterministic. */
export function averagePercentage(unitScores: UnitScore[]): number {
  if (unitScores.length === 0) return 0;
  const mean = unitScores.reduce((sum, u) => sum + u.percentage, 0) / unitScores.length;
  return Math.round(mean * 100) / 100;
}

interface CredentialRow {
  id: string;
  node_type: string;
  metadata: unknown;
}

/**
 * The credential's REQUIRED MCQ units: effectively-visible `contains`-descendant units
 * whose metadata is unit_type='mcq' with at least one parsable question, AND which the
 * author has not marked practice-only. Hidden/draft/ancestor-hidden units are excluded by
 * the shared visibility authority, so they can never be "required".
 *
 * PRACTICE-ONLY QUIZZES (`mcq.counts_toward_certificate === false`) are excluded from the
 * required set, so they are neither required to have an attempt nor averaged into the
 * percentage compared against the pass mark. The flag defaults to TRUE
 * (see readMcqContent), so every credential authored before it existed keeps exactly the
 * eligibility it already had. Excluding EVERY quiz leaves the required set empty, which
 * the caller already treats as `no_assessment_data` — i.e. it fails CLOSED and cannot be
 * used to hand out a certificate for nothing.
 *
 * IMPORTANT (D7-RR3-001): this returns the COMPLETE candidate required set and does NOT filter
 * out malformed/ambiguous MCQs. Silently dropping a malformed required MCQ turned an invalid
 * requirement into no requirement, which let a learner earn a certificate after passing fewer
 * MCQs than the credential authored. Instead, the caller gates on
 * `inspectCredentialHierarchyIntegrity` FIRST (fail closed on any malformed active descendant)
 * and additionally asserts each returned MCQ is on the exact authored path — never removing one
 * from the denominator.
 */
async function getRequiredMcqUnitIds(credentialId: string, db: Queryable): Promise<string[]> {
  const visibleUnitIds = await getEligibleUnitIdsUnder(credentialId, db);
  if (visibleUnitIds.length === 0) return [];

  const rows = await db.query<{ id: string; metadata: unknown }>(
    `SELECT id, metadata FROM content_nodes
      WHERE id = ANY($1::uuid[]) AND node_type = 'unit'`,
    [visibleUnitIds],
  );

  return rows
    .filter((r) => readUnitType(r.metadata) === "mcq")
    .filter((r) => {
      const mcq = readMcqContent(r.metadata);
      if (!mcq || mcq.questions.length === 0) return false;
      // Author-selected: a practice-only quiz is not part of the certificate decision.
      return mcq.countsTowardCertificate;
    })
    .map((r) => r.id)
    .sort(); // stable order -> deterministic rule snapshot
}

/**
 * The learner's BEST server-graded attempt per required unit, SCOPED TO ONE CREDENTIAL.
 *
 * Best = highest `percentage`; ties broken by highest `attempt_number`. With Day 4's
 * one-attempt default there is exactly one attempt, so this reduces to "the attempt";
 * the rule stays deterministic if the attempt limit is ever raised.
 *
 * D5-CX-001 — the credential predicate is load-bearing, not decorative. `content_links`
 * only enforces UNIQUE (parent_id, child_id, relation), so ONE unit can legitimately sit
 * beneath SEVERAL credentials. Matching on (user_id, node_id) alone therefore let a pass
 * recorded under credential A satisfy a certificate for credential B. An attempt may
 * contribute only when its learner, credential AND unit all match the evaluation target.
 *
 * `credential_id` is written by Day 4 on every attempt (lib/player/mcq.ts). `= $2` is an
 * exact match, so a NULL or foreign `credential_id` never matches — there is deliberately
 * NO fallback to unit-only matching, and missing correctly-scoped data fails closed as
 * `no_assessment_data`.
 */
async function getBestAttemptsPerUnit(
  userId: string,
  credentialId: string,
  unitIds: string[],
  db: Queryable,
): Promise<UnitScore[]> {
  if (unitIds.length === 0) return [];

  const rows = await db.query<{
    node_id: string;
    percentage: string | number | null;
    attempt_number: number;
  }>(
    `SELECT DISTINCT ON (node_id) node_id, percentage, attempt_number
       FROM assessment_attempts
      WHERE user_id = $1
        AND credential_id = $2
        AND node_id = ANY($3::uuid[])
        AND percentage IS NOT NULL
      ORDER BY node_id, percentage DESC, attempt_number DESC`,
    [userId, credentialId, unitIds],
  );

  return rows
    .map((r) => ({
      unitId: r.node_id,
      percentage: Number(r.percentage),
      attemptNumber: r.attempt_number,
    }))
    .sort((a, b) => a.unitId.localeCompare(b.unitId)); // stable snapshot order
}

/**
 * Evaluate the Day 5 rule for one (learner, Micro Credential).
 *
 * Conditions 1-7 of docs/ai-findings/day5_certificate_rule.md. Condition 8 ("no active
 * certificate already exists") is enforced by the ISSUER + the DB partial unique index,
 * not here — so this function stays a pure, re-runnable read.
 *
 * Fails CLOSED: a credential with no required MCQ unit, or any required unit lacking a
 * graded attempt, is `no_assessment_data`.
 */
export async function evaluateCredentialCertificateEligibility(
  userId: string,
  credentialId: string,
  db: Queryable = { query },
): Promise<EligibilityResult> {
  // The target must actually be a credential.
  const credRows = await db.query<CredentialRow>(
    `SELECT id, node_type, metadata FROM content_nodes WHERE id = $1 LIMIT 1`,
    [credentialId],
  );
  const credential = credRows[0];
  if (!credential || credential.node_type !== "credential") {
    return { eligible: false, credentialId, reason: "not_a_credential" };
  }

  // Conditions 2 + 3: published AND every required ancestor learner-visible.
  if (!(await isNodeEffectivelyVisible(credentialId, db))) {
    return { eligible: false, credentialId, reason: "not_visible" };
  }

  // Condition 1: valid (active) enrolment.
  if (!(await isUserEnrolledInCredential(userId, credentialId, db))) {
    return { eligible: false, credentialId, reason: "not_enrolled" };
  }

  // D7-RR3-001 — FAIL CLOSED on a malformed active hierarchy, BEFORE building the requirement
  // set. The whole-credential integrity walk enumerates every ACTIVE `contains` descendant
  // regardless of kind and rejects any rogue shortcut (e.g. Credential->Unit / Section->Unit),
  // wrong-kind intermediate, orphan, multiply-parented / ambiguous / two-full-path node, or
  // cycle. A malformed required MCQ is therefore NEVER dropped from the denominator to make
  // certification easier: its presence invalidates NEW eligibility until the active graph is
  // valid. Same `db` client, so the issuer's transaction sees a consistent snapshot.
  const integrity = await inspectCredentialHierarchyIntegrity(credentialId, db);
  if (!integrity.ok) {
    return { eligible: false, credentialId, reason: "invalid_hierarchy" };
  }

  // Condition 4: authoritative assessment data must exist for EVERY required MCQ unit.
  const requiredUnitIds = await getRequiredMcqUnitIds(credentialId, db);
  if (requiredUnitIds.length === 0) {
    return { eligible: false, credentialId, reason: "no_assessment_data" };
  }

  // Defence in depth (D7-RR3-001): the integrity gate above already guarantees a valid active
  // graph, so every required MCQ must be on the exact authored path. Assert it and FAIL CLOSED
  // on any disagreement — never silently drop a unit from the requirement set.
  for (const unitId of requiredUnitIds) {
    if (!(await unitHasExactPathInCredential(credentialId, unitId, db))) {
      return { eligible: false, credentialId, reason: "invalid_hierarchy" };
    }
  }

  // Attempts are scoped to THIS credential (D5-CX-001): a pass recorded under another
  // credential that happens to share the same unit must not count here. Same `db` client,
  // so the transaction-aware issuer still sees the attempt Day 4 just persisted in the
  // open transaction.
  const unitScores = await getBestAttemptsPerUnit(userId, credentialId, requiredUnitIds, db);
  if (unitScores.length !== requiredUnitIds.length) {
    return { eligible: false, credentialId, reason: "no_assessment_data" };
  }

  // Conditions 5 + 6: the ONE scoring decision — mean of the server-graded best
  // percentages vs. the credential pass mark (default 50).
  const { passMark, passMarkSource } = resolveCredentialPassMark(credential.metadata);
  const credentialPercentage = averagePercentage(unitScores);

  if (credentialPercentage < passMark) {
    return {
      eligible: false,
      credentialId,
      reason: "below_pass_mark",
      credentialPercentage,
      passMark,
      passMarkSource,
      unitScores,
    };
  }

  return {
    eligible: true,
    credentialId,
    credentialPercentage,
    passMark,
    passMarkSource,
    unitScores,
  };
}
