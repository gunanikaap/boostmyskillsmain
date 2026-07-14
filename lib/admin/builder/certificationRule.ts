// Day 7 — Micro Credential certification-rule configuration.
//
// This CONFIGURES the Day 5 engine; it does not become a second one. There is exactly one
// eligibility evaluator (lib/certificates/eligibility.ts) and it already resolves a
// credential's threshold from `content_nodes.metadata.certificate.pass_mark`, falling back
// to `metadata.pass_mark` and then to DEFAULT_PASS_MARK (50).
//
// So the admin editor writes precisely that field. No adapter, no shadow rule table, no
// duplicated scoring decision.
//
// WHAT CHANGING THE RULE DOES — and does not — do:
//
//   * FUTURE eligibility evaluations use the new threshold immediately.
//   * ALREADY-ISSUED certificates are untouched. Each froze its own `rule_snapshot` and
//     `pass_mark_snapshot` at issue time; nothing here writes to the certificates table.
//   * No certificate is revoked. Lowering or raising a threshold never invalidates a
//     credential someone has already earned.
//   * Issuance stays idempotent — that guarantee lives in the partial unique index
//     `certificates_one_active_per_user_node_uidx`, which this file does not touch.

import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "@/lib/admin/content/guard";
import { recordAuditEvent } from "@/lib/admin/content/audit";
import { getNodeById } from "@/lib/admin/content/nodes";
import type { AdminResult } from "@/lib/admin/content/types";
import type { CertificationRule, CertificationRuleInput } from "./types";
import { readCertificationRule, validateCertificationRule } from "./validators";

/**
 * The rule as the certificate service would actually apply it right now — including the
 * safe default when nothing is configured, so the admin screen never shows a blank where
 * a real threshold is in force.
 */
export async function getCredentialCertificationRule(
  actorId: string | null,
  credentialId: string,
  db: Queryable = { query },
): Promise<AdminResult<CertificationRule>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const credential = await getNodeById("credential", credentialId, db);
  if (!credential) return { ok: false, code: "not_found" };

  return { ok: true, value: readCertificationRule(credential.metadata) };
}

/** How many active certificates already exist — shown so the admin knows what stays frozen. */
export async function countIssuedCertificates(
  credentialId: string,
  db: Queryable = { query },
): Promise<number> {
  const rows = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM certificates WHERE node_id = $1 AND status = 'issued'`,
    [credentialId],
  );
  return rows[0]?.n ?? 0;
}

/**
 * Update the rule.
 *
 * The write is a SHALLOW metadata merge (`metadata || $jsonb`), so `certificate` is
 * replaced wholesale while `author`, `bannerFileId` and everything else on the credential
 * survive untouched.
 */
export async function updateCredentialCertificationRule(
  actorId: string | null,
  credentialId: string,
  input: CertificationRuleInput,
): Promise<AdminResult<CertificationRule>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const credential = await getNodeById("credential", credentialId);
  if (!credential) return { ok: false, code: "not_found" };

  const validation = validateCertificationRule(input);
  if (!validation.ok) {
    return { ok: false, code: "invalid_input", fieldErrors: { passMark: validation.error } };
  }

  const before = readCertificationRule(credential.metadata);

  return withTransaction(async (tx) => {
    const rows = await tx.query<{ metadata: unknown }>(
      `UPDATE content_nodes
          SET metadata = metadata || $2::jsonb
        WHERE id = $1 AND node_type = 'credential' AND deleted_at IS NULL
        RETURNING metadata`,
      [credentialId, JSON.stringify({ certificate: validation.rule })],
    );
    if (!rows[0]) return { ok: false as const, code: "not_found" as const };

    await recordAuditEvent(
      actor.value.id,
      "certification_rule_updated",
      "credential",
      credentialId,
      {
        rule_type: validation.rule.rule_type,
        from_pass_mark: before.passMark,
        to_pass_mark: validation.rule.pass_mark,
        // Recorded so the audit trail shows the admin was told what stays immutable.
        issued_certificates_unaffected: await countIssuedCertificates(credentialId, tx),
      },
      tx,
    );

    return { ok: true as const, value: readCertificationRule(rows[0].metadata) };
  });
}
