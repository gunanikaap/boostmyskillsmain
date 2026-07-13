// Day 5 — certificate ISSUANCE. Server-only, idempotent, concurrency-safe.
//
// IDEMPOTENCY / CONCURRENCY (the important part):
//   * Application level: an existing ACTIVE certificate short-circuits to
//     `alreadyIssued` and the existing row is returned.
//   * Database level (the real guarantee): migration 004 adds
//       CREATE UNIQUE INDEX ... ON certificates (user_id, node_id) WHERE status='issued'
//     — a CONSTRAINT, not an application check. Two concurrent transactions cannot
//     both create an active certificate. The INSERT uses
//     `ON CONFLICT (user_id, node_id) WHERE status = 'issued' DO NOTHING RETURNING ...`;
//     if the race is lost, RETURNING is empty, and we re-SELECT and return the row the
//     winner created. Callers ALWAYS get a certificate — never a duplicate, never a throw.
//   * Revoked rows do not occupy the partial index, so re-issue after revocation works.
//
// TRANSACTION-AWARENESS: pass the Day 4 MCQ transaction's `tx` as `db` and issuance
// commits atomically with the assessment attempt + progress rows. There is NO external
// I/O here (no PDF, no storage, no network) — a certificate write cannot corrupt or
// slow the authoritative Day 4 records.

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import {
  CERTIFICATE_RULE_VERSION,
  evaluateCredentialCertificateEligibility,
} from "./eligibility";
import { CERTIFICATE_COLUMNS, mapCertificateRow, type CertificateRow } from "./row";
import { certificateVerificationUrl } from "./verificationUrl";
import type {
  CertificateRecord,
  CertificateRuleSnapshot,
  CertificateTemplateSnapshot,
  EligibilityResult,
  IssueResult,
} from "./types";

/** The nearest `project` ancestor of a credential (for the issuer/project snapshot). */
async function getProjectAncestor(
  credentialId: string,
  db: Queryable,
): Promise<{ id: string; title: string } | null> {
  const rows = await db.query<{ id: string; title: string }>(
    `WITH RECURSIVE chain(id, node_type, title, depth) AS (
       SELECT cn.id, cn.node_type, cn.title, 0
         FROM content_nodes cn WHERE cn.id = $1
       UNION ALL
       SELECT p.id, p.node_type, p.title, c.depth + 1
         FROM chain c
         JOIN content_links cl ON cl.child_id = c.id AND cl.relation = 'contains'
         JOIN content_nodes p  ON p.id = cl.parent_id
     )
     SELECT id, title FROM chain WHERE node_type = 'project' ORDER BY depth LIMIT 1`,
    [credentialId],
  );
  return rows[0] ?? null;
}

interface SnapshotSources {
  learnerName: string;
  credentialTitle: string;
  credentialCode: string | null;
  organisation: string | null;
  projectId: string | null;
  projectName: string | null;
}

/**
 * Gather the values frozen onto the certificate. Read ONCE, at issuance, so the row
 * stays truthful even if the learner is later anonymised or the credential retitled.
 * `users.email` is NOT read — the certificate never stores or shows it.
 */
async function loadSnapshotSources(
  userId: string,
  credentialId: string,
  db: Queryable,
): Promise<SnapshotSources | null> {
  const credRows = await db.query<{
    title: string;
    code: string | null;
    organisation: string | null;
  }>(
    `SELECT title, code, organisation FROM content_nodes
      WHERE id = $1 AND node_type = 'credential' LIMIT 1`,
    [credentialId],
  );
  const credential = credRows[0];
  if (!credential) return null;

  const userRows = await db.query<{ display_name: string | null }>(
    `SELECT display_name FROM users WHERE id = $1 LIMIT 1`,
    [userId],
  );
  const user = userRows[0];
  if (!user) return null;

  const project = await getProjectAncestor(credentialId, db);

  return {
    // Never fall back to an email/username — a placeholder is safer than leaking PII.
    learnerName: user.display_name?.trim() || "Learner",
    credentialTitle: credential.title,
    credentialCode: credential.code,
    organisation: credential.organisation,
    projectId: project?.id ?? null,
    projectName: project?.title ?? null,
  };
}

function buildRuleSnapshot(
  eligibility: Extract<EligibilityResult, { eligible: true }>,
  evaluatedAt: string,
): CertificateRuleSnapshot {
  return {
    ruleVersion: CERTIFICATE_RULE_VERSION,
    passMark: eligibility.passMark,
    passMarkSource: eligibility.passMarkSource,
    credentialPercentage: eligibility.credentialPercentage,
    requiredMcqUnitCount: eligibility.unitScores.length,
    unitScores: eligibility.unitScores,
    evaluatedAt,
  };
}

function buildTemplateSnapshot(
  sources: SnapshotSources,
  verificationUuid: string,
  issuedAt: string,
): CertificateTemplateSnapshot {
  return {
    templateVersion: "day5.v1",
    learnerName: sources.learnerName,
    credentialTitle: sources.credentialTitle,
    credentialCode: sources.credentialCode,
    issuerName: sources.organisation,
    projectName: sources.projectName,
    issuedAt,
    verificationUuid,
    verificationUrl: certificateVerificationUrl(verificationUuid),
  };
}

/** The learner's existing ACTIVE certificate for a credential, if any. */
export async function getActiveCertificate(
  userId: string,
  credentialId: string,
  db: Queryable = { query },
): Promise<CertificateRecord | null> {
  const rows = await db.query<CertificateRow>(
    `SELECT ${CERTIFICATE_COLUMNS} FROM certificates
      WHERE user_id = $1 AND node_id = $2 AND status = 'issued'
      LIMIT 1`,
    [userId, credentialId],
  );
  return rows[0] ? mapCertificateRow(rows[0]) : null;
}

/**
 * Issue a Micro Credential certificate IF the learner is eligible — the single
 * server-side entry point for creating a certificate.
 *
 * `db` accepts a transaction (`Queryable`) so this can run INSIDE the Day 4 MCQ
 * transaction; it defaults to the pool for standalone use.
 *
 * Never throws on an ineligible learner or a duplicate: both are returned as data.
 */
export async function issueCertificateIfEligible(
  userId: string,
  credentialId: string,
  db: Queryable = { query },
): Promise<IssueResult> {
  // Condition 8, fast path: an active certificate already exists -> return it.
  const existing = await getActiveCertificate(userId, credentialId, db);
  if (existing) return { issued: false, alreadyIssued: true, certificate: existing };

  // Conditions 1-7. Server-side only; no client value can reach this.
  const eligibility = await evaluateCredentialCertificateEligibility(userId, credentialId, db);
  if (!eligibility.eligible) {
    return { issued: false, alreadyIssued: false, reason: eligibility.reason };
  }

  const sources = await loadSnapshotSources(userId, credentialId, db);
  if (!sources) {
    // The credential/user vanished between checks — fail closed, never half-issue.
    return { issued: false, alreadyIssued: false, reason: "not_a_credential" };
  }

  const evaluatedAt = new Date().toISOString();
  const ruleSnapshot = buildRuleSnapshot(eligibility, evaluatedAt);

  // grade_snapshot is the Day 1 column: a 0..1 fraction (same convention as
  // assessment_attempts.score). percentage_snapshot carries the 0..100 value.
  const gradeFraction = Math.min(1, Math.max(0, eligibility.credentialPercentage / 100));

  // The DB generates verification_uuid + issued_at, so the template snapshot is built
  // from what was ACTUALLY persisted (RETURNING), never from a guessed value.
  const inserted = await db.query<CertificateRow>(
    `INSERT INTO certificates
       (user_id, node_id, project_id, status,
        recipient_name, credential_title_snapshot, credential_code_snapshot,
        project_name_snapshot, issuer_name_snapshot,
        grade_snapshot, percentage_snapshot, pass_mark_snapshot,
        rule_snapshot)
     VALUES ($1, $2, $3, 'issued',
             $4, $5, $6,
             $7, $8,
             $9, $10, $11,
             $12::jsonb)
     ON CONFLICT (user_id, node_id) WHERE status = 'issued' DO NOTHING
     RETURNING ${CERTIFICATE_COLUMNS}`,
    [
      userId,
      credentialId,
      sources.projectId,
      sources.learnerName,
      sources.credentialTitle,
      sources.credentialCode,
      sources.projectName,
      sources.organisation,
      gradeFraction,
      eligibility.credentialPercentage,
      eligibility.passMark,
      JSON.stringify(ruleSnapshot),
    ],
  );

  const row = inserted[0];
  if (!row) {
    // Lost the race: a concurrent transaction issued the active certificate first.
    // The partial unique index made a duplicate impossible; return the winner's row.
    const winner = await getActiveCertificate(userId, credentialId, db);
    if (winner) return { issued: false, alreadyIssued: true, certificate: winner };
    // Only reachable if the winner was revoked in between — treat as not issued.
    return { issued: false, alreadyIssued: false, reason: "no_assessment_data" };
  }

  const certificate = mapCertificateRow(row);

  // Freeze the presentation fields from the persisted row (uuid + issued_at are the
  // DB's). Separate UPDATE so the INSERT stays a single race-safe statement.
  const templateSnapshot: CertificateTemplateSnapshot = buildTemplateSnapshot(
    sources,
    certificate.verificationUuid,
    certificate.issuedAt,
  );
  await db.query(`UPDATE certificates SET template_snapshot = $2::jsonb WHERE id = $1`, [
    certificate.id,
    JSON.stringify(templateSnapshot),
  ]);

  return { issued: true, certificate };
}

/**
 * Standalone issuance in its own transaction — for callers that are NOT already inside
 * one (e.g. a future "check my eligibility" server action). The Day 4 MCQ path does NOT
 * use this: it passes its own `tx` to `issueCertificateIfEligible` so issuance commits
 * atomically with the attempt and progress rows.
 */
export async function issueCertificateInTransaction(
  userId: string,
  credentialId: string,
): Promise<IssueResult> {
  return withTransaction((tx) => issueCertificateIfEligible(userId, credentialId, tx));
}
