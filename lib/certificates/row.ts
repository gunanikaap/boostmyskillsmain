// Shared certificate row shape + mapper, so the issuer and the lookup service read
// the SAME columns in the SAME way (one place to audit).
//
// This produces the SERVER-ONLY `CertificateRecord`. It deliberately does NOT select
// `rule_snapshot`, `template_snapshot`, `revocation_reason` or `metadata` — those are
// internal, and keeping them out of the record makes it structurally harder to leak
// them to a page. The public allowlist is applied again, separately, in publicView.ts.

import type { CertificateRecord, CertificateStatus } from "./types";

/** The column list every certificate read uses. `id`/`user_id` stay server-side. */
export const CERTIFICATE_COLUMNS = `
  id, user_id, node_id, project_id, verification_uuid, status,
  recipient_name, credential_title_snapshot, credential_code_snapshot,
  project_name_snapshot, issuer_name_snapshot,
  grade_snapshot, percentage_snapshot, pass_mark_snapshot,
  issued_at, revoked_at,
  external_badge_url, source_system, source_id, pdf_file_id
`;

export interface CertificateRow {
  id: string;
  user_id: string;
  node_id: string;
  project_id: string | null;
  verification_uuid: string;
  status: string;
  recipient_name: string | null;
  credential_title_snapshot: string | null;
  credential_code_snapshot: string | null;
  project_name_snapshot: string | null;
  issuer_name_snapshot: string | null;
  grade_snapshot: string | number | null;
  percentage_snapshot: string | number | null;
  pass_mark_snapshot: number | null;
  issued_at: string | Date;
  revoked_at: string | Date | null;
  external_badge_url: string | null;
  source_system: string | null;
  source_id: string | null;
  pdf_file_id: string | null;
}

function num(v: string | number | null): number | null {
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function iso(v: string | Date | null): string | null {
  if (v === null) return null;
  return v instanceof Date ? v.toISOString() : v;
}

/** The DB CHECK constraint pins status to these two; anything else is treated as revoked (fail closed). */
function toStatus(raw: string): CertificateStatus {
  return raw === "issued" ? "issued" : "revoked";
}

export function mapCertificateRow(row: CertificateRow): CertificateRecord {
  return {
    id: row.id,
    userId: row.user_id,
    credentialId: row.node_id,
    projectId: row.project_id,
    verificationUuid: row.verification_uuid,
    status: toStatus(row.status),
    recipientName: row.recipient_name,
    credentialTitle: row.credential_title_snapshot,
    credentialCode: row.credential_code_snapshot,
    projectName: row.project_name_snapshot,
    issuerName: row.issuer_name_snapshot,
    gradeFraction: num(row.grade_snapshot),
    percentage: num(row.percentage_snapshot),
    passMark: row.pass_mark_snapshot,
    issuedAt: iso(row.issued_at) as string,
    revokedAt: iso(row.revoked_at),
    externalBadgeUrl: row.external_badge_url,
    sourceSystem: row.source_system,
    sourceId: row.source_id,
    pdfFileId: row.pdf_file_id,
  };
}

/** A certificate verifies as valid ONLY when it is issued and not revoked. */
export function isValidCertificate(record: CertificateRecord): boolean {
  return record.status === "issued" && record.revokedAt === null;
}
