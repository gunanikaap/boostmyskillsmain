// Day 5 — the PUBLIC certificate view model.
//
// This module is the privacy boundary for the unauthenticated verification page.
//
// THE RULE: the public view is built by an explicit FIELD ALLOWLIST. A DB row is never
// spread (`...row`) into it, so a column added to `certificates` later CANNOT silently
// become public — it has to be added here on purpose.
//
// NEVER public (verified by tests #14/#15):
//   email · username · address · auth-provider / Clerk id · internal DB ids (certificate
//   id, user_id, node_id/credential id, project_id, file id) · raw DB rows ·
//   private storage paths or signed URLs · `rule_snapshot` · `revocation_reason`
//   (an ADMIN note) · the learner's score/pass mark.
//
// Note the public page shows NO score: a verifier needs to know the certificate is
// genuine, not what the holder scored. Publishing a percentage would disclose the
// learner's academic record to anyone holding the link.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { isValidCertificate } from "./row";
import { verifyCertificateByUuid } from "./lookup";
import type { CertificateRecord, PublicCertificateView } from "./types";

/**
 * An external badge URL is disclosed ONLY when it is explicitly present AND an absolute
 * http(s) URL. This prevents a stored `javascript:`/`data:` value from ever becoming a
 * rendered link. Day 5 does not populate this field — it is preserved, not integrated.
 */
export function safeExternalBadgeUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Build the public view from an ALLOWLIST of snapshot fields.
 *
 * Every value comes from an immutable snapshot column, never from a live join on
 * `users` or `content_nodes` — which is why verification keeps working after the
 * learner is anonymised/soft-deleted or the credential is unpublished.
 */
export function toPublicCertificateView(record: CertificateRecord): PublicCertificateView {
  return {
    verificationUuid: record.verificationUuid,
    valid: isValidCertificate(record),
    status: record.status,
    learnerName: record.recipientName ?? "Learner",
    credentialTitle: record.credentialTitle ?? "Micro Credential",
    credentialCode: record.credentialCode,
    issuerName: record.issuerName,
    projectName: record.projectName,
    issuedAt: record.issuedAt,
    revokedAt: record.revokedAt,
    externalBadgeUrl: safeExternalBadgeUrl(record.externalBadgeUrl),
  };
}

/**
 * The public verification page's ONLY data source.
 *
 * Returns null for a malformed uuid, an unknown uuid, or no row — all three are the SAME
 * safe not-found, so the page can never signal whether a learner account or a credential
 * exists. A REVOKED certificate is returned with `valid: false` (it stays stored and
 * verifiable-as-invalid; it is never reported as valid).
 *
 * No authentication is required or consulted — verification works logged-out, forever.
 */
export async function getPublicCertificateViewModel(
  verificationUuid: unknown,
  db: Queryable = { query },
): Promise<PublicCertificateView | null> {
  const outcome = await verifyCertificateByUuid(verificationUuid, db);
  if (!outcome.found || !outcome.certificate) return null;
  return toPublicCertificateView(outcome.certificate);
}
