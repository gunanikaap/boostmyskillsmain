-- day3_units_seed.sql
-- ADDITIVE, IDEMPOTENT Day 3 seed. Does NOT truncate anything and does NOT
-- alter the Day 1 seed. It extends the existing published credential MC01
-- (advanced-design-of-sustainable-cities) with a real section > subsection >
-- unit substructure so credential/programme progress rollups have units to
-- count. Fixed UUIDs + ON CONFLICT DO NOTHING make re-runs a no-op.
--
-- Structure added under MC01 section mc01-sec-1:
--   Subsection 1.1
--     Unit 1  — reading  (published, visible)   eligible
--     Unit 2  — video    (published, visible)   eligible
--     Unit 3  — mcq      (published, visible)   eligible
--     Unit 4  — reading  (draft,     hidden)    NOT eligible (proves rollups skip it)
--
-- Run with: node --env-file=.env.local scripts/seed-day3.mjs
-- Prereq: the Day 1 seed (npm run seed) has been applied.

BEGIN;

-- Subsection 1.1 (published + visible)
INSERT INTO content_nodes
  (id, node_type, slug, title, publication_status, visibility, position, published_at)
VALUES
  ('e0000000-0000-0000-0000-000000000001', 'subsection', 'mc01-sec1-sub1',
   'Introduction to Sustainable Urban Design', 'published', 'visible', 1, now())
ON CONFLICT (id) DO NOTHING;

-- Units under Subsection 1.1. unit_type lives in metadata (no dedicated column).
INSERT INTO content_nodes
  (id, node_type, slug, title, publication_status, visibility, position, published_at, metadata)
VALUES
  ('f0000000-0000-0000-0000-000000000001', 'unit', 'mc01-u1',
   'Reading: Why Cities Must Decarbonise', 'published', 'visible', 1, now(),
   '{"unit_type": "reading"}'::jsonb),
  ('f0000000-0000-0000-0000-000000000002', 'unit', 'mc01-u2',
   'Video: Principles of Low-Carbon Urban Design', 'published', 'visible', 2, now(),
   '{"unit_type": "video"}'::jsonb),
  ('f0000000-0000-0000-0000-000000000003', 'unit', 'mc01-u3',
   'Quiz: Foundations Check', 'published', 'visible', 3, now(),
   '{"unit_type": "mcq"}'::jsonb),
  -- Draft + hidden unit: MUST be excluded from learner-facing rollups.
  ('f0000000-0000-0000-0000-000000000004', 'unit', 'mc01-u4-hidden',
   'Reading: Unpublished Draft', 'draft', 'hidden', 4, NULL,
   '{"unit_type": "reading"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- Structural links (contains): section 1 -> subsection 1.1 -> units.
INSERT INTO content_links (parent_id, child_id, relation, position) VALUES
  ('d0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'contains', 1),
  ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'contains', 1),
  ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 'contains', 2),
  ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 'contains', 3),
  ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 'contains', 4)
ON CONFLICT (parent_id, child_id, relation) DO NOTHING;

COMMIT;
