-- day2_redirects_seed.sql
-- ADDITIVE Day 2 seed. Populates the (already existing, Day 1) `redirects` table
-- with demo legacy->new mappings. Idempotent via ON CONFLICT, and safe to run
-- repeatedly: day1_seed.sql does NOT truncate `redirects`, so these persist
-- across re-seeds. This does NOT modify Day 1 schema or Day 1 seed data.
--
-- Run with: npm run seed:redirects

BEGIN;

INSERT INTO redirects (old_path, new_path, redirect_type, is_active) VALUES
  -- Simple legacy path -> new placeholder Terms of Service page.
  ('/terms', '/tos', 301, true),
  -- Legacy course/about-style path -> the Day 1 seeded micro-credential slug.
  ('/course/advanced-design-of-sustainable-cities',
   '/courses/advanced-design-of-sustainable-cities', 301, true)
ON CONFLICT (old_path) DO UPDATE
  SET new_path      = EXCLUDED.new_path,
      redirect_type = EXCLUDED.redirect_type,
      is_active     = EXCLUDED.is_active;

COMMIT;
