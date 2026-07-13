-- 004_day5_certificates.sql
-- Day 5 — Micro Credential certificate issuance + public verification.
--
-- FORWARD-ONLY and ADDITIVE. It does NOT touch the Day 1 core schema (001), the
-- Day 3 index migration (002) or the Day 4 assessment migration (003): it only
-- ADDS columns, indexes and one constraint to the existing `certificates` table.
-- Every statement is idempotent (ADD COLUMN IF NOT EXISTS / CREATE ... IF NOT
-- EXISTS / guarded DO blocks), so re-running the migrations is a no-op.
--
-- The Day 1 table already provides:
--   id, user_id, node_id, verification_uuid (UNIQUE), status ('issued' default),
--   recipient_name, grade_snapshot (0..1), issued_at, revoked_at, metadata.
-- We KEEP all of those (including grade_snapshot's 0..1 fraction, which matches
-- assessment_attempts.score) and add the snapshot / issuance / revocation /
-- external-badge fields Day 5 needs. Nothing is renamed.
--
-- STATUS VALUES: the Day 1 default is 'issued'. Day 5 uses exactly two values —
-- 'issued' (active) and 'revoked' — and does NOT introduce a competing enum type.
--
-- DELETION / ANONYMISATION (deliberately unchanged):
--   certificates.user_id -> users(id)         ON DELETE RESTRICT
--   certificates.node_id -> content_nodes(id) ON DELETE RESTRICT
-- RESTRICT (never CASCADE) already means an issued certificate CANNOT be destroyed
-- by deleting a learner or a credential — the delete is refused instead. Both
-- `users` and `content_nodes` carry `deleted_at`, so the repository's real deletion
-- model is SOFT delete. Combined with the immutable snapshots added below (public
-- verification never joins `users`), verification keeps working after a learner is
-- soft-deleted / anonymised. No ON DELETE SET NULL rewrite of the Day 1 FKs is
-- needed, and none is made. Only the NEW project_id FK uses SET NULL, so a deleted
-- project cannot take the certificate with it.
--
-- Target: PostgreSQL 15+.

BEGIN;

-- ---------------------------------------------------------------------------
-- Immutable snapshots. A certificate must remain verifiable and truthful even if
-- the learner is anonymised or the credential is later retitled, unpublished or
-- soft-deleted. The PUBLIC verification page reads ONLY these columns — it never
-- joins `users` or reads live content.
-- ---------------------------------------------------------------------------

-- Optional owning project of the credential (nullable + SET NULL: a deleted
-- project must never cascade a certificate away).
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES content_nodes(id) ON DELETE SET NULL;

-- Display snapshots (recipient_name from Day 1 already snapshots the learner name).
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS credential_title_snapshot text;
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS credential_code_snapshot  text;
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS project_name_snapshot     text;
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS issuer_name_snapshot      text;

-- Score snapshots. grade_snapshot (Day 1, 0..1) is kept as the canonical fraction;
-- these two record the human-facing percentage and the pass mark actually applied.
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS percentage_snapshot numeric(5,2)
    CHECK (percentage_snapshot IS NULL OR percentage_snapshot BETWEEN 0 AND 100);
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS pass_mark_snapshot integer
    CHECK (pass_mark_snapshot IS NULL OR pass_mark_snapshot BETWEEN 0 AND 100);

-- The eligibility rule AS APPLIED at issuance (server-only; never public), and the
-- frozen presentation fields a PDF would print (regeneration source of truth).
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS rule_snapshot     jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS template_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- Revocation. Revoked certificates are RETAINED (never deleted) and must verify
-- as invalid. `revocation_reason` is an ADMIN note and is never shown publicly.
-- ---------------------------------------------------------------------------
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS revocation_reason text;

-- ---------------------------------------------------------------------------
-- Optional PDF seam (Day 5 ships PDF Option C — see day5_pdf_decision.md — so this
-- stays NULL today) and optional external badge / source metadata, preserved but
-- not integrated on Day 5.
-- ---------------------------------------------------------------------------
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS pdf_file_id uuid REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS external_badge_url text;
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS source_system text;   -- e.g. 'parchment' | 'openbadges'
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS source_id     text;   -- opaque id in that system

-- ---------------------------------------------------------------------------
-- Timestamps (mirrors the convention used by the other tables + migration 003).
-- ---------------------------------------------------------------------------
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS certificates_set_updated_at ON certificates;
CREATE TRIGGER certificates_set_updated_at
  BEFORE UPDATE ON certificates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();   -- shared function from 001

-- ---------------------------------------------------------------------------
-- Backfill BEFORE constraining. Defensive and idempotent: the table is empty on
-- this base (verified: 0 rows), but if any row ever pre-existed it is normalised
-- here so the constraint below can never fail on legacy data.
-- ---------------------------------------------------------------------------

-- Any status outside the Day 5 vocabulary is normalised to the Day 1 default.
UPDATE certificates
   SET status = 'issued'
 WHERE status NOT IN ('issued', 'revoked');

-- A row carrying revoked_at is a revoked row.
UPDATE certificates
   SET status = 'revoked'
 WHERE revoked_at IS NOT NULL AND status <> 'revoked';

-- Fill missing snapshots from live data so no pre-existing row is left blank.
UPDATE certificates c
   SET credential_title_snapshot = COALESCE(c.credential_title_snapshot, cn.title),
       credential_code_snapshot  = COALESCE(c.credential_code_snapshot,  cn.code),
       issuer_name_snapshot      = COALESCE(c.issuer_name_snapshot,      cn.organisation)
  FROM content_nodes cn
 WHERE cn.id = c.node_id
   AND (c.credential_title_snapshot IS NULL
     OR c.credential_code_snapshot  IS NULL
     OR c.issuer_name_snapshot      IS NULL);

UPDATE certificates c
   SET recipient_name = COALESCE(c.recipient_name, u.display_name)
  FROM users u
 WHERE u.id = c.user_id
   AND c.recipient_name IS NULL;

-- Only ONE active certificate per (learner, credential) may exist. Deduplicate any
-- legacy duplicates by revoking all but the earliest, so the unique index below can
-- be created safely.
UPDATE certificates c
   SET status = 'revoked',
       revoked_at = COALESCE(c.revoked_at, now()),
       revocation_reason = COALESCE(c.revocation_reason,
                                    'superseded: duplicate active certificate (004 backfill)')
 WHERE c.status = 'issued'
   AND EXISTS (
     SELECT 1 FROM certificates o
      WHERE o.user_id = c.user_id
        AND o.node_id = c.node_id
        AND o.status  = 'issued'
        AND (o.issued_at < c.issued_at OR (o.issued_at = c.issued_at AND o.id < c.id))
   );

-- ---------------------------------------------------------------------------
-- Constraints. The status vocabulary is pinned (matching the Day 1 default, not a
-- new enum type), and duplicate ACTIVE certificates are made impossible AT THE
-- DATABASE LEVEL — not merely by an application check — so two concurrent
-- issuance transactions cannot both succeed.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'certificates_status_check'
  ) THEN
    ALTER TABLE certificates
      ADD CONSTRAINT certificates_status_check
      CHECK (status IN ('issued', 'revoked'));
  END IF;
END
$$;

-- THE race-safety guarantee for idempotent issuance. Partial: revoked rows are
-- retained and do NOT block a legitimate re-issue after revocation.
CREATE UNIQUE INDEX IF NOT EXISTS certificates_one_active_per_user_node_uidx
  ON certificates (user_id, node_id)
  WHERE status = 'issued';

-- ---------------------------------------------------------------------------
-- Lookup indexes. (verification_uuid is already UNIQUE from 001 — that is the
-- public verification anchor and needs no further index.)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS certificates_user_idx      ON certificates (user_id);
CREATE INDEX IF NOT EXISTS certificates_node_idx      ON certificates (node_id);
CREATE INDEX IF NOT EXISTS certificates_status_idx    ON certificates (status);
CREATE INDEX IF NOT EXISTS certificates_issued_at_idx ON certificates (issued_at DESC);

COMMIT;
