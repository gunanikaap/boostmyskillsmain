-- 001_core_schema.sql
-- BoostMySkills local MVP - lean core schema.
--
-- This is the NEW, simple native model for the local MVP. It is intentionally
-- flatter than the legacy Task 8 schema (which used many separate tables).
-- The single content tree lives in `content_nodes` + `content_links`.
--
-- Target: PostgreSQL 15+.

BEGIN;

-- pgcrypto gives us gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE node_type AS ENUM
    ('project', 'programme', 'credential', 'section', 'subsection', 'unit');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE publication_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE visibility_status AS ENUM ('visible', 'hidden');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('admin', 'learner');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Shared updated_at trigger
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- content_nodes  -- the single content table for the whole tree
-- ---------------------------------------------------------------------------
CREATE TABLE content_nodes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_type          node_type NOT NULL,
  slug               text NOT NULL,
  title              text NOT NULL,
  subtitle           text,                     -- short tagline / "by X"
  organisation       text,                     -- delivering university / partner
  code               text,                     -- e.g. 'MC10', 'MP1'
  project_code       text,                     -- e.g. 'RES4CITY' (denormalised for display labels)
  summary            text,                     -- "Context and overview" body
  learning_objectives text,                    -- "Learning objectives" body
  banner_url         text,                     -- hero/banner image (placeholder allowed)
  duration_text      text,                     -- e.g. 'Up to 15hrs per week for 5 weeks'
  publication_status publication_status NOT NULL DEFAULT 'draft',
  visibility         visibility_status  NOT NULL DEFAULT 'hidden',
  position           integer NOT NULL DEFAULT 0,
  metadata           jsonb   NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  published_at       timestamptz,
  deleted_at         timestamptz
);

-- slug unique per node_type (a project and a credential could share a slug space otherwise)
CREATE UNIQUE INDEX content_nodes_type_slug_uidx
  ON content_nodes (node_type, slug)
  WHERE deleted_at IS NULL;

CREATE INDEX content_nodes_type_idx        ON content_nodes (node_type);
CREATE INDEX content_nodes_publication_idx ON content_nodes (publication_status, visibility);

CREATE TRIGGER content_nodes_set_updated_at
  BEFORE UPDATE ON content_nodes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- content_links  -- edges of the content graph
--   relation 'contains'  = structural parent -> child (drives ancestor visibility)
--                          project->credential, project->programme,
--                          credential->section->subsection->unit
--   relation 'includes'  = programme -> credential membership (many-to-many,
--                          does NOT affect a credential's own visibility)
-- ---------------------------------------------------------------------------
CREATE TABLE content_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id  uuid NOT NULL REFERENCES content_nodes(id) ON DELETE CASCADE,
  child_id   uuid NOT NULL REFERENCES content_nodes(id) ON DELETE CASCADE,
  relation   text NOT NULL DEFAULT 'contains',
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_links_no_self CHECK (parent_id <> child_id),
  CONSTRAINT content_links_relation_ck CHECK (relation IN ('contains', 'includes'))
);

CREATE UNIQUE INDEX content_links_edge_uidx
  ON content_links (parent_id, child_id, relation);
CREATE INDEX content_links_child_idx  ON content_links (child_id);
CREATE INDEX content_links_parent_idx ON content_links (parent_id);

-- ---------------------------------------------------------------------------
-- users  -- lean; Clerk/local auth arrives on a later day
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email        text UNIQUE NOT NULL,
  display_name text,
  role         user_role NOT NULL DEFAULT 'learner',
  is_active    boolean NOT NULL DEFAULT true,
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- files  -- object-storage references (binary lives elsewhere)
-- ---------------------------------------------------------------------------
CREATE TABLE files (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id       uuid REFERENCES content_nodes(id) ON DELETE SET NULL,
  kind          text,                 -- 'image' | 'pdf' | 'archive' | ...
  storage_key   text NOT NULL,
  public_url    text,
  content_type  text,
  byte_size     bigint CHECK (byte_size IS NULL OR byte_size >= 0),
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
CREATE INDEX files_node_idx ON files (node_id);

-- ---------------------------------------------------------------------------
-- enrollments  -- learner <-> content node (credential or programme)
-- ---------------------------------------------------------------------------
CREATE TABLE enrollments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  node_id     uuid NOT NULL REFERENCES content_nodes(id) ON DELETE RESTRICT,
  status      text NOT NULL DEFAULT 'active',
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (user_id, node_id)
);

-- ---------------------------------------------------------------------------
-- progress_records  -- source of truth for per-node progress
-- ---------------------------------------------------------------------------
CREATE TABLE progress_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  node_id        uuid NOT NULL REFERENCES content_nodes(id) ON DELETE RESTRICT,
  status         text NOT NULL DEFAULT 'not_started',
  completion     numeric(5,4) NOT NULL DEFAULT 0 CHECK (completion BETWEEN 0 AND 1),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  completed_at   timestamptz,
  UNIQUE (user_id, node_id)
);
CREATE TRIGGER progress_records_set_updated_at
  BEFORE UPDATE ON progress_records FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- assessment_attempts  -- MCQ / quiz attempts (scoring arrives later)
-- ---------------------------------------------------------------------------
CREATE TABLE assessment_attempts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  node_id        uuid NOT NULL REFERENCES content_nodes(id) ON DELETE RESTRICT,
  attempt_number integer NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  status         text NOT NULL DEFAULT 'in_progress',
  score          numeric(5,4) CHECK (score IS NULL OR score BETWEEN 0 AND 1),
  answers        jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at     timestamptz NOT NULL DEFAULT now(),
  submitted_at   timestamptz,
  UNIQUE (user_id, node_id, attempt_number)
);

-- ---------------------------------------------------------------------------
-- certificates  -- issued record + public verification anchor (route is a later day)
-- ---------------------------------------------------------------------------
CREATE TABLE certificates (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  node_id           uuid NOT NULL REFERENCES content_nodes(id) ON DELETE RESTRICT,
  verification_uuid uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  status            text NOT NULL DEFAULT 'issued',
  recipient_name    text,
  grade_snapshot    numeric(5,4) CHECK (grade_snapshot IS NULL OR grade_snapshot BETWEEN 0 AND 1),
  issued_at         timestamptz NOT NULL DEFAULT now(),
  revoked_at        timestamptz,
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- admin_jobs  -- background jobs (OLX import/export, migration, ...)
-- ---------------------------------------------------------------------------
CREATE TABLE admin_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type     text NOT NULL,
  status       text NOT NULL DEFAULT 'pending',
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  result       jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz
);

-- ---------------------------------------------------------------------------
-- settings  -- key/value platform config
-- ---------------------------------------------------------------------------
CREATE TABLE settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL DEFAULT '{}'::jsonb,
  description text,
  is_secret   boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER settings_set_updated_at
  BEFORE UPDATE ON settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- audit_events  -- append-only audit log
-- ---------------------------------------------------------------------------
CREATE TABLE audit_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity_type text,
  entity_id   uuid,
  summary     text,
  diff        jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_entity_idx ON audit_events (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- redirects  -- old_path -> new_path (preserves legacy links)
-- ---------------------------------------------------------------------------
CREATE TABLE redirects (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  old_path      text NOT NULL UNIQUE,
  new_path      text NOT NULL,
  redirect_type integer NOT NULL DEFAULT 301 CHECK (redirect_type IN (301, 302, 307, 308)),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

COMMIT;
