-- 003_day4_assessment.sql
-- Day 4 — server-side MCQ scoring / assessment-attempt grading.
--
-- FORWARD-ONLY and ADDITIVE. It does NOT touch the Day 1 core schema (001) or
-- the Day 3 index migration (002): it only ADDS columns to the existing
-- `assessment_attempts` table so a graded MCQ attempt can be recorded. Every
-- statement is idempotent (ADD COLUMN IF NOT EXISTS / CREATE … IF NOT EXISTS),
-- so re-running the migrations is a no-op.
--
-- The Day 1 table already provides:
--   id, user_id, node_id (the unit), attempt_number, status, score (0..1),
--   answers (jsonb — the learner's SUBMITTED answers), started_at, submitted_at,
--   UNIQUE (user_id, node_id, attempt_number)   -> transactional attempt-limit /
--                                                   duplicate-submission safety.
--
-- Day 4 adds the grading/result fields the scope note asks for. We keep the
-- existing `score` column (fractional 0..1, matching certificates.grade_snapshot)
-- and the existing `answers` column (the repository's equivalent of
-- `submitted_answers`) rather than renaming anything.
--
-- Target: PostgreSQL 15+.

BEGIN;

-- Parent credential of the graded unit (denormalised for fast per-credential
-- reporting; the authoritative ancestry still lives in content_links).
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS credential_id uuid REFERENCES content_nodes(id) ON DELETE RESTRICT;

-- Raw grading numbers (percentage/pass_mark are 0..100; score above stays 0..1).
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS max_score  numeric(8,2)
    CHECK (max_score IS NULL OR max_score >= 0);
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS percentage numeric(5,2)
    CHECK (percentage IS NULL OR percentage BETWEEN 0 AND 100);
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS pass_mark  integer
    CHECK (pass_mark IS NULL OR pass_mark BETWEEN 0 AND 100);
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS passed     boolean;

-- Timestamps. `graded_at` is set when the server finishes grading; created_at /
-- updated_at mirror the convention used by the other Day 1 tables.
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS graded_at  timestamptz;
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Keep updated_at fresh (reuses the shared trigger function from 001).
DROP TRIGGER IF EXISTS assessment_attempts_set_updated_at ON assessment_attempts;
CREATE TRIGGER assessment_attempts_set_updated_at
  BEFORE UPDATE ON assessment_attempts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Reverse lookups: "all attempts by this learner on this unit" (attempt-count /
-- remaining-attempts) and per-credential reporting.
CREATE INDEX IF NOT EXISTS assessment_attempts_user_node_idx
  ON assessment_attempts (user_id, node_id);
CREATE INDEX IF NOT EXISTS assessment_attempts_credential_idx
  ON assessment_attempts (credential_id);

COMMIT;
