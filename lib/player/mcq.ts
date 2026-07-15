// MCQ assessment services — server-side grading, attempt storage, attempt limits.
//
// SECURITY / INTEGRITY:
//   * `userId` is server-derived; never read from client input.
//   * The authoritative answer key is loaded from content_nodes.metadata on the
//     server; the client's submission is normalised to KNOWN question/option ids
//     only (unexpected fields, client score/passed/answer-key are ignored).
//   * Grading happens in gradeMcqAttemptOnServer — never in the browser.
//   * Attempt-limit + duplicate-submission safety is TRANSACTIONAL: a per
//     (user,unit) advisory xact lock serialises concurrent submissions, the
//     attempt count is read inside the tx, and the UNIQUE(user_id,node_id,
//     attempt_number) constraint is the backstop.
//   * The learner-facing result and any logs never include the answer key.

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { isNodeEffectivelyVisible } from "@/lib/content/visibility";
import { assertExactUnitPathInCredential } from "@/lib/content/hierarchyIntegrity";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { markUnitProgress } from "@/lib/progress/progress";
import { issueCertificateIfEligible } from "@/lib/certificates/issue";
import { resolveVisibleCredentialIdBySlug } from "./getUnitForLearner";
import { gradeMcqAttemptOnServer } from "./grade";
import { normaliseSubmittedAnswers, readMcqContent, readUnitType } from "./unitContent";
import type { GradeResult, McqContent } from "./types";

export type McqSubmitError =
  | "not_found"
  | "wrong_node_type"
  | "not_visible"
  | "no_credential"
  | "credential_mismatch"
  | "not_enrolled"
  | "no_questions"
  | "attempt_limit_reached";

/**
 * Day 5: a small, OPTIONAL summary of the certificate outcome of this submission.
 * Purely informational for the UI — the Day 4 response contract is otherwise unchanged,
 * and nothing about grading or progress depends on it.
 */
export interface McqCertificateOutcome {
  /** true only when THIS submission created the certificate. */
  issued: boolean;
  /** true when an active certificate exists (created now or already held). */
  hasCertificate: boolean;
  /** The public verification uuid — safe to show; it is the public anchor. */
  verificationUuid: string | null;
}

export type McqSubmitResult =
  | { ok: true; result: GradeResult; certificate?: McqCertificateOutcome }
  | { ok: false; code: McqSubmitError };

/** A stored attempt as shown back to the learner (NO answer key). */
export interface StoredAttempt {
  attemptNumber: number;
  score: number;
  maxScore: number;
  percentage: number;
  passMark: number;
  passed: boolean;
  status: string;
  gradedAt: string | null;
}

export interface RemainingAttempts {
  attemptLimit: number;
  used: number;
  remaining: number;
}

interface UnitMetaRow {
  metadata: unknown;
}

async function loadMcq(unitId: string, db: Queryable): Promise<McqContent | null> {
  const rows = await db.query<UnitMetaRow>(
    `SELECT metadata FROM content_nodes
      WHERE id = $1 AND node_type = 'unit' LIMIT 1`,
    [unitId],
  );
  const row = rows[0];
  if (!row) return null;
  if (readUnitType(row.metadata) !== "mcq") return null;
  return readMcqContent(row.metadata);
}

/** The learner's stored attempts on a unit, newest first (answer key never included). */
export async function getAssessmentAttempts(
  userId: string,
  unitId: string,
  db: Queryable = { query },
): Promise<StoredAttempt[]> {
  const rows = await db.query<{
    attempt_number: number;
    score: string | number | null;
    max_score: string | number | null;
    percentage: string | number | null;
    pass_mark: number | null;
    passed: boolean | null;
    status: string;
    graded_at: string | null;
  }>(
    `SELECT attempt_number, score, max_score, percentage, pass_mark, passed, status, graded_at
       FROM assessment_attempts
      WHERE user_id = $1 AND node_id = $2
      ORDER BY attempt_number DESC`,
    [userId, unitId],
  );
  return rows.map((r) => ({
    attemptNumber: r.attempt_number,
    score: r.score == null ? 0 : Math.round(Number(r.score) * (Number(r.max_score) || 0)),
    maxScore: r.max_score == null ? 0 : Number(r.max_score),
    percentage: r.percentage == null ? 0 : Number(r.percentage),
    passMark: r.pass_mark ?? 0,
    passed: r.passed === true,
    status: r.status,
    gradedAt: r.graded_at,
  }));
}

/** How many attempts remain for this learner on this unit. */
export async function getRemainingAttempts(
  userId: string,
  unitId: string,
  db: Queryable = { query },
): Promise<RemainingAttempts> {
  const mcq = await loadMcq(unitId, db);
  const attemptLimit = mcq?.attemptLimit ?? 1;
  const rows = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
    [userId, unitId],
  );
  const used = rows[0]?.n ?? 0;
  return { attemptLimit, used, remaining: Math.max(0, attemptLimit - used) };
}

/**
 * Grade + store one MCQ attempt, then update progress — all in one transaction.
 * Passing the unit marks its progress `completed`; a failing attempt marks it
 * `in_progress` (attempted). Returns a learner-safe graded result.
 */
export async function submitMcqAttempt(
  userId: string,
  credentialSlug: string,
  unitId: string,
  rawAnswers: unknown,
): Promise<McqSubmitResult> {
  return withTransaction(async (tx) => {
    // 1-6: authorize (all inside the tx for a consistent snapshot).
    const metaRows = await tx.query<UnitMetaRow>(
      `SELECT metadata FROM content_nodes WHERE id = $1 AND node_type = 'unit' LIMIT 1`,
      [unitId],
    );
    const metaRow = metaRows[0];
    if (!metaRow) return { ok: false, code: "wrong_node_type" as const };
    if (readUnitType(metaRow.metadata) !== "mcq") return { ok: false, code: "wrong_node_type" as const };

    if (!(await isNodeEffectivelyVisible(unitId, tx))) return { ok: false, code: "not_visible" as const };

    // The route credential is authoritative (resolved from the slug). The unit must sit on the
    // EXACT authored path under it (D7-RR2-001) — not merely be reachable via some `contains`
    // edge. This replaces the old nearest-ancestor resolution and rejects a direct
    // `Credential -> Unit` shortcut or a two-full-path unit BEFORE any attempt/progress write.
    const requestedCredentialId = await resolveVisibleCredentialIdBySlug(credentialSlug, tx);
    if (!requestedCredentialId) return { ok: false, code: "credential_mismatch" as const };
    const path = await assertExactUnitPathInCredential(requestedCredentialId, unitId, tx);
    if (!path.ok) return { ok: false, code: "credential_mismatch" as const };
    const credentialId = requestedCredentialId;

    if (!(await isUserEnrolledInCredential(userId, credentialId, tx))) {
      return { ok: false, code: "not_enrolled" as const };
    }

    const mcq = readMcqContent(metaRow.metadata);
    if (!mcq || mcq.questions.length === 0) return { ok: false, code: "no_questions" as const };

    // 7-8: authoritative key + normalise client input (drop unexpected fields).
    const answers = normaliseSubmittedAnswers(mcq, rawAnswers);

    // Serialise concurrent submissions for THIS (user, unit) so the attempt
    // count is consistent and duplicate submissions can't both slip through.
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [userId, unitId]);

    // 9-11: attempt number + limit enforcement (inside the lock).
    const countRows = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
      [userId, unitId],
    );
    const used = countRows[0]?.n ?? 0;
    if (used >= mcq.attemptLimit) return { ok: false, code: "attempt_limit_reached" as const };
    const attemptNumber = used + 1;

    // 12-14: grade on the server.
    const result = gradeMcqAttemptOnServer(mcq, answers, attemptNumber);
    const scoreFraction = result.maxScore > 0 ? result.score / result.maxScore : 0;
    const status = result.passed ? "passed" : "failed";

    // 15: store the attempt (submitted answers only — never the answer key).
    await tx.query(
      `INSERT INTO assessment_attempts
         (user_id, node_id, credential_id, attempt_number, status, score, max_score,
          percentage, pass_mark, passed, answers, submitted_at, graded_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb, now(), now())`,
      [
        userId,
        unitId,
        credentialId,
        attemptNumber,
        status,
        scoreFraction,
        result.maxScore,
        result.percentage,
        result.passMark,
        result.passed,
        JSON.stringify(answers),
      ],
    );

    // 16: update progress in the same tx. Passed -> completed (via the Day 3
    // service, which re-checks enrolment/visibility). Failed -> in_progress, but
    // NEVER downgrade a unit that was already completed by an earlier passing
    // attempt (guarded upsert).
    if (result.passed) {
      await markUnitProgress(userId, unitId, "completed", tx);
    } else {
      await tx.query(
        `INSERT INTO progress_records (user_id, node_id, status, completion)
         VALUES ($1, $2, 'in_progress', 0.5)
         ON CONFLICT (user_id, node_id) DO UPDATE
           SET status = CASE WHEN progress_records.status = 'completed'
                             THEN 'completed' ELSE 'in_progress' END,
               completion = CASE WHEN progress_records.status = 'completed'
                                 THEN progress_records.completion ELSE 0.5 END`,
        [userId, unitId],
      );
    }

    // 17 (Day 5): certificate issuance — the smallest authoritative server-side point.
    // We are past enrolment/visibility/binding checks, the attempt has been graded ON
    // THE SERVER and persisted, and progress has been updated. The issuer re-evaluates
    // eligibility from those authoritative rows ALONE (it takes only userId +
    // credentialId, so no client-supplied score/passed/eligibility value can reach it),
    // and it runs on the SAME `tx` — so a certificate can never reference an assessment
    // that rolled back, and vice versa.
    //
    // It performs no external I/O (no PDF, no storage, no network — Day 5 is PDF Option
    // C), so it cannot corrupt or stall the authoritative Day 4 records. Ineligibility
    // and an already-held certificate are returned as DATA, not thrown, so a failing or
    // not-yet-passing learner simply gets no certificate and the Day 4 flow is unaffected.
    //
    // Idempotency/concurrency is guaranteed by the DB: a partial unique index on
    // (user_id, node_id) WHERE status='issued' makes a duplicate active certificate
    // impossible even under concurrent submissions (see lib/certificates/issue.ts).
    const issue = await issueCertificateIfEligible(userId, credentialId, tx);
    const certificate: McqCertificateOutcome = issue.issued
      ? {
          issued: true,
          hasCertificate: true,
          verificationUuid: issue.certificate.verificationUuid,
        }
      : issue.alreadyIssued
        ? {
            issued: false,
            hasCertificate: true,
            verificationUuid: issue.certificate.verificationUuid,
          }
        : { issued: false, hasCertificate: false, verificationUuid: null };

    // 18: learner-safe result (never includes the answer key).
    return { ok: true as const, result, certificate };
  });
}
