// Day 5 — certificate LOOKUP.
//
// SAFETY:
//   * Every UUID is validated with a strict regex BEFORE it reaches a query. Passing a
//     malformed string straight into Postgres' `uuid` cast would raise 22P02 and surface
//     as a 500; instead a malformed UUID returns a safe not-found, exactly like an
//     unknown one. An unknown certificate and a malformed one are INDISTINGUISHABLE from
//     outside — neither reveals whether a learner or credential exists.
//   * Learner-scoped reads take a server-derived `userId` and filter on it in SQL. There
//     is no code path here that accepts a user id from a request, so changing a URL or
//     form field cannot reach another learner's certificates (IDOR).

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { CERTIFICATE_COLUMNS, isValidCertificate, mapCertificateRow, type CertificateRow } from "./row";
import type { CertificateRecord, LearnerCertificateListItem } from "./types";

/** Canonical RFC-4122 form. Rejects everything else, including SQL-ish input. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * A certificate by its PUBLIC verification uuid, or null.
 * Returns null (never throws) for a malformed uuid, an unknown uuid, or no row.
 * Revoked certificates ARE returned — the caller decides how to present them; they are
 * never reported as valid (see `isValidCertificate`).
 */
export async function getCertificateByUuid(
  verificationUuid: unknown,
  db: Queryable = { query },
): Promise<CertificateRecord | null> {
  if (!isValidUuid(verificationUuid)) return null; // safe not-found — no DB call at all

  const rows = await db.query<CertificateRow>(
    `SELECT ${CERTIFICATE_COLUMNS} FROM certificates WHERE verification_uuid = $1 LIMIT 1`,
    [verificationUuid],
  );
  return rows[0] ? mapCertificateRow(rows[0]) : null;
}

export interface VerificationOutcome {
  found: boolean;
  valid: boolean;
  certificate: CertificateRecord | null;
}

/**
 * Verify a certificate by uuid. Three honest outcomes:
 *   not found  -> { found: false, valid: false }
 *   revoked    -> { found: true,  valid: false }
 *   valid      -> { found: true,  valid: true  }
 */
export async function verifyCertificateByUuid(
  verificationUuid: unknown,
  db: Queryable = { query },
): Promise<VerificationOutcome> {
  const certificate = await getCertificateByUuid(verificationUuid, db);
  if (!certificate) return { found: false, valid: false, certificate: null };
  return { found: true, valid: isValidCertificate(certificate), certificate };
}

/** One learner's own certificate, by credential. Scoped to a server-derived userId. */
export async function getCertificateForUserAndCredential(
  userId: string,
  credentialId: string,
  db: Queryable = { query },
): Promise<CertificateRecord | null> {
  if (!isValidUuid(userId) || !isValidUuid(credentialId)) return null;

  const rows = await db.query<CertificateRow>(
    `SELECT ${CERTIFICATE_COLUMNS} FROM certificates
      WHERE user_id = $1 AND node_id = $2
      ORDER BY (status = 'issued') DESC, issued_at DESC
      LIMIT 1`,
    [userId, credentialId],
  );
  return rows[0] ? mapCertificateRow(rows[0]) : null;
}

/**
 * ALL certificates belonging to ONE learner, newest first.
 *
 * `userId` MUST be the server-derived authenticated user. The filter is in SQL, so the
 * page cannot widen it. Revoked certificates are included (shown as revoked) — a learner
 * may see the status of their own revoked certificate; the admin `revocation_reason` is
 * never selected.
 *
 * Unlike the enrolment list, this is deliberately NOT filtered by current content
 * visibility: an issued certificate remains the learner's, and its snapshot remains
 * truthful, even if the credential is later unpublished.
 */
export async function listCertificatesForUser(
  userId: string,
  db: Queryable = { query },
): Promise<LearnerCertificateListItem[]> {
  if (!isValidUuid(userId)) return [];

  const rows = await db.query<CertificateRow>(
    `SELECT ${CERTIFICATE_COLUMNS} FROM certificates
      WHERE user_id = $1
      ORDER BY issued_at DESC`,
    [userId],
  );

  return rows.map((row) => {
    const record = mapCertificateRow(row);
    return {
      verificationUuid: record.verificationUuid,
      credentialTitle: record.credentialTitle ?? "Micro Credential",
      credentialCode: record.credentialCode,
      issuerName: record.issuerName,
      status: record.status,
      valid: isValidCertificate(record),
      issuedAt: record.issuedAt,
      percentage: record.percentage,
      // Day 5 = PDF Option C. No renderer exists, so no download is offered and the UI
      // must render no download affordance. See docs/ai-findings/day5_pdf_decision.md.
      pdfAvailable: false,
    };
  });
}
