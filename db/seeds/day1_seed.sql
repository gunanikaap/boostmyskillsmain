-- day1_seed.sql
-- Development seed. Synthetic data only (fixed fake UUIDs, *.test emails).
-- NEVER run against production.
--
-- Proves learner-facing visibility:
--   * published + visible content appears
--   * draft content is hidden
--   * hidden content is hidden
--   * a published child under a hidden/draft ancestor is hidden (ancestor rule)

BEGIN;

-- Idempotent reset of seed content (dev only). CASCADE clears dependent rows.
TRUNCATE TABLE
  content_links, content_nodes, users,
  enrollments, progress_records, assessment_attempts, certificates
RESTART IDENTITY CASCADE;

-- ---------------------------------------------------------------------------
-- Users: one admin, one learner
-- ---------------------------------------------------------------------------
INSERT INTO users (id, email, display_name, role) VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin@boostmyskills.test',   'Ada Admin',    'admin'),
  ('22222222-2222-2222-2222-222222222222', 'learner@boostmyskills.test', 'Leo Learner',  'learner');

-- ---------------------------------------------------------------------------
-- Projects
--   RES4CITY : published + visible  (the live host project)
--   HIDDENPRJ: draft + hidden       (used to prove ancestor visibility)
-- ---------------------------------------------------------------------------
INSERT INTO content_nodes
  (id, node_type, slug, title, subtitle, organisation, code, project_code,
   summary, publication_status, visibility, position, published_at)
VALUES
  ('a0000000-0000-0000-0000-000000000001', 'project', 'res4city',
   'RES4CITY', 'Research and Skills for Sustainable Cities',
   'RES4CITY Consortium', 'RES4CITY', 'RES4CITY',
   'A pan-European project building sustainability skills for cities.',
   'published', 'visible', 1, now()),
  ('a0000000-0000-0000-0000-000000000002', 'project', 'hidden-project',
   'Hidden Project', 'Not ready for the public',
   'Internal', 'HIDDENPRJ', 'HIDDENPRJ',
   'A draft/hidden project used only to prove ancestor visibility.',
   'draft', 'hidden', 99, NULL);

-- ---------------------------------------------------------------------------
-- Micro-credentials (courses)
-- ---------------------------------------------------------------------------
INSERT INTO content_nodes
  (id, node_type, slug, title, subtitle, organisation, code, project_code,
   summary, learning_objectives, duration_text, banner_url,
   publication_status, visibility, position, published_at)
VALUES
  -- MC01: published + visible  -> MUST appear in /courses
  ('c0000000-0000-0000-0000-000000000001', 'credential',
   'advanced-design-of-sustainable-cities',
   'Advanced Design of Sustainable Cities',
   'by Universidade de Coimbra',
   'Universidade de Coimbra', 'MC01', 'RES4CITY',
   'This micro-credential explores advanced approaches to designing sustainable, low-carbon cities. Learners examine energy analysis, decarbonisation of thermal energy, and resilient urban systems through applied, project-based work.',
   'On completion, learners can analyse urban energy demand, evaluate decarbonisation strategies, and design resilient built environments that reduce emissions and improve quality of life.',
   'Up to 15hrs per week for 5 weeks',
   '/assets/courses/mc01.jpg',
   'published', 'visible', 1, now()),

  -- MC02: draft + visible  -> MUST NOT appear (not published)
  ('c0000000-0000-0000-0000-000000000002', 'credential',
   'renewable-energy-investments-draft',
   'Renewable Energy Investments (Draft)',
   'by Université Grenoble Alpes',
   'Université Grenoble Alpes', 'MC02', 'RES4CITY',
   'Draft course still under authoring review.',
   NULL, 'Up to 10hrs per week for 4 weeks', NULL,
   'draft', 'visible', 2, NULL),

  -- MC03: published + hidden  -> MUST NOT appear (hidden)
  ('c0000000-0000-0000-0000-000000000003', 'credential',
   'hidden-thermal-simulation',
   'Thermal Simulation of Buildings (Hidden)',
   'by University of Coimbra',
   'University of Coimbra', 'MC03', 'RES4CITY',
   'Published but intentionally hidden from the public catalogue.',
   NULL, 'Up to 12hrs per week for 4 weeks', NULL,
   'published', 'hidden', 3, now()),

  -- MC90: published + visible BUT under the hidden project
  --       -> MUST NOT appear (ancestor is hidden/draft)
  ('c0000000-0000-0000-0000-000000000090', 'credential',
   'orphan-under-hidden-project',
   'Orphan Course Under Hidden Project',
   'by Internal',
   'Internal', 'MC90', 'HIDDENPRJ',
   'This course is itself published + visible, but its parent project is hidden. It must never reach the public catalogue.',
   NULL, 'Up to 8hrs per week for 3 weeks', NULL,
   'published', 'visible', 90, now());

-- ---------------------------------------------------------------------------
-- Micro-programmes
-- ---------------------------------------------------------------------------
INSERT INTO content_nodes
  (id, node_type, slug, title, subtitle, organisation, code, project_code,
   summary, banner_url, publication_status, visibility, position, published_at)
VALUES
  -- MP1: published + visible -> MUST appear in /programs
  ('b0000000-0000-0000-0000-000000000001', 'programme',
   'sustainable-energy-technologies',
   'Sustainable Energy Technologies and Strategies in Urban Environments',
   'MP1 | RES4CITY',
   'RES4CITY Consortium', 'MP1', 'RES4CITY',
   'A micro-programme aggregating micro-credentials on sustainable energy technologies for cities.',
   '/assets/programs/mp1.jpg', 'published', 'visible', 1, now()),

  -- MP2: draft + hidden -> MUST NOT appear in /programs
  ('b0000000-0000-0000-0000-000000000002', 'programme',
   'draft-urban-mobility-programme',
   'Urban Mobility Transitions (Draft)',
   'MP2 | RES4CITY',
   'RES4CITY Consortium', 'MP2', 'RES4CITY',
   'Draft programme, not yet released.',
   NULL, 'draft', 'hidden', 2, NULL);

-- ---------------------------------------------------------------------------
-- Sections for MC01 (drives the "Sections" sidebar on the detail page)
--   4 published + 1 hidden (the hidden one must not render)
-- ---------------------------------------------------------------------------
INSERT INTO content_nodes
  (id, node_type, slug, title, publication_status, visibility, position, published_at)
VALUES
  ('d0000000-0000-0000-0000-000000000001', 'section', 'mc01-sec-1', 'Foundations of Sustainable Urban Design', 'published', 'visible', 1, now()),
  ('d0000000-0000-0000-0000-000000000002', 'section', 'mc01-sec-2', 'Urban Energy Analysis',                    'published', 'visible', 2, now()),
  ('d0000000-0000-0000-0000-000000000003', 'section', 'mc01-sec-3', 'Decarbonisation of Thermal Energy',        'published', 'visible', 3, now()),
  ('d0000000-0000-0000-0000-000000000004', 'section', 'mc01-sec-4', 'Designing Resilient Built Environments',   'published', 'visible', 4, now()),
  ('d0000000-0000-0000-0000-000000000005', 'section', 'mc01-sec-5', 'Hidden Draft Section',                     'draft',     'hidden',  5, NULL);

-- ---------------------------------------------------------------------------
-- content_links
--   'contains' = structural tree (drives ancestor visibility)
--   'includes' = programme -> credential membership
-- ---------------------------------------------------------------------------
INSERT INTO content_links (parent_id, child_id, relation, position) VALUES
  -- RES4CITY project contains its credentials + programmes
  ('a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'contains', 1),
  ('a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002', 'contains', 2),
  ('a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000003', 'contains', 3),
  ('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'contains', 4),
  ('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 'contains', 5),

  -- Hidden project contains the orphan credential (ancestor-visibility case)
  ('a0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000090', 'contains', 1),

  -- MC01 contains its sections
  ('c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'contains', 1),
  ('c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002', 'contains', 2),
  ('c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000003', 'contains', 3),
  ('c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000004', 'contains', 4),
  ('c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000005', 'contains', 5),

  -- MP1 includes MC01 (published) and MC03 (hidden). Only MC01 should surface.
  ('b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'includes', 1),
  ('b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000003', 'includes', 2);

-- A couple of platform settings for completeness.
-- settings has a fixed primary key (`key`) and is NOT truncated above, so this
-- upserts to keep the seed repeatable.
INSERT INTO settings (key, value, description) VALUES
  ('site_name', '"BoostMySkills"'::jsonb, 'Public site name'),
  ('maintenance_mode', '{"enabled": false}'::jsonb, 'Maintenance banner toggle')
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      description = EXCLUDED.description;

COMMIT;
