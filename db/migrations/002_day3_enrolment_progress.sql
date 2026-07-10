-- 002_day3_enrolment_progress.sql
-- Day 3 — enrolment / programme fan-out / progress foundation.
--
-- FORWARD-ONLY and additive. It does NOT touch the Day 1 core schema (001) or
-- any existing table definition: it only adds a handful of reverse-lookup
-- indexes that the Day 3 services rely on. All statements are idempotent
-- (IF NOT EXISTS), so re-running the migrations is a no-op.
--
-- The existing Day 1 schema already provides everything else Day 3 needs:
--   * enrollments     UNIQUE (user_id, node_id)      -> concurrency-safe idempotency
--   * progress_records UNIQUE (user_id, node_id)      -> one row per learner/node
--   * content_links   UNIQUE (parent_id, child_id, relation)
-- so NO new columns, constraints, enums or tables are introduced here.
--
-- Target: PostgreSQL 15+.

BEGIN;

-- Reverse lookups by target node (e.g. "who is enrolled in this credential",
-- progress rollups that scan a learner's rows). The UNIQUE (user_id, node_id)
-- indexes already cover the user_id-first direction; these cover node_id.
CREATE INDEX IF NOT EXISTS enrollments_node_idx        ON enrollments (node_id);
CREATE INDEX IF NOT EXISTS progress_records_node_idx   ON progress_records (node_id);

-- Plain slug lookups (the Day 1 partial unique index is on (node_type, slug)).
CREATE INDEX IF NOT EXISTS content_nodes_slug_idx      ON content_nodes (slug);

COMMIT;
