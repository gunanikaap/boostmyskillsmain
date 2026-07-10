-- day4_unit_content_seed.sql
-- ADDITIVE, IDEMPOTENT Day 4 seed. Does NOT truncate anything and does NOT
-- alter the Day 1 / Day 3 seeds. It attaches real PLAYABLE content payloads to
-- the three existing published+visible units under MC01 that Day 3 already
-- created (reading / video / mcq). It only UPDATEs those rows' `metadata`
-- (jsonb merge), so re-running is a no-op and no structural nodes/links change.
--
-- Units (from db/seeds/day3_units_seed.sql):
--   f0…001  reading  -> reading body (safe HTML) + a /static PDF asset reference
--   f0…002  video    -> validated YouTube video (provider=youtube, id)
--   f0…003  mcq      -> questions/options + SERVER-SIDE correct answer key,
--                       pass_mark=50, attempt_limit=1
--
-- D4-CODEX-003: this seed is ATOMIC and VERIFIED. The whole thing runs inside a
-- single plpgsql DO block that first asserts every prerequisite (credential,
-- section, subsection, the three distinct correctly-typed units, and their
-- `contains` hierarchy under MC01), then performs each UPDATE and asserts exactly
-- one row changed (GET DIAGNOSTICS ROW_COUNT), then re-verifies the final payload
-- shapes. Any missing/ambiguous/incorrect prerequisite RAISEs an EXCEPTION, which
-- aborts the transaction (no partial update) and makes `scripts/seed-day4.mjs`
-- exit non-zero. Running twice against valid prerequisites is idempotent.
--
-- SECURITY: the MCQ answer key (`correct_option_ids`) lives here in the unit
-- metadata and is read ONLY server-side by the grader. The learner-facing
-- serializer (lib/player/unitContent.ts -> toLearnerSafeMcq) strips it, so it
-- never reaches serialized props, HTML, or browser JS.
--
-- Run with: node --env-file=.env.local scripts/seed-day4.mjs
-- Prereq: the Day 1 seed (npm run seed) and Day 3 seed (npm run seed:day3).

DO $$
DECLARE
  c_cred       constant uuid := 'c0000000-0000-0000-0000-000000000001';
  c_slug       constant text := 'advanced-design-of-sustainable-cities';
  c_section    constant uuid := 'd0000000-0000-0000-0000-000000000001';
  c_subsection constant uuid := 'e0000000-0000-0000-0000-000000000001';
  c_read       constant uuid := 'f0000000-0000-0000-0000-000000000001';
  c_video      constant uuid := 'f0000000-0000-0000-0000-000000000002';
  c_mcq        constant uuid := 'f0000000-0000-0000-0000-000000000003';
  n            integer;
BEGIN
  -- ---- Prerequisite: the target credential exists exactly once, by id AND slug ----
  SELECT count(*) INTO n
    FROM content_nodes
   WHERE id = c_cred AND node_type = 'credential' AND deleted_at IS NULL;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Day4 seed prerequisite missing: credential % not found (found %)', c_cred, n;
  END IF;

  SELECT count(*) INTO n
    FROM content_nodes
   WHERE node_type = 'credential' AND slug = c_slug AND deleted_at IS NULL;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Day4 seed prerequisite ambiguous/missing: expected exactly one credential with slug % (found %)', c_slug, n;
  END IF;

  -- ---- Prerequisite: the section/subsection/unit hierarchy exists under MC01 ----
  IF NOT EXISTS (SELECT 1 FROM content_links WHERE parent_id = c_cred AND child_id = c_section AND relation = 'contains') THEN
    RAISE EXCEPTION 'Day4 seed prerequisite missing: section % is not contained by credential %', c_section, c_cred;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM content_links WHERE parent_id = c_section AND child_id = c_subsection AND relation = 'contains') THEN
    RAISE EXCEPTION 'Day4 seed prerequisite missing: subsection % is not contained by section %', c_subsection, c_section;
  END IF;

  -- ---- Prerequisite: exactly the three DISTINCT, correctly-typed unit targets ----
  SELECT count(*) INTO n FROM content_nodes
   WHERE node_type = 'unit' AND deleted_at IS NULL AND id IN (c_read, c_video, c_mcq);
  IF n <> 3 THEN
    RAISE EXCEPTION 'Day4 seed prerequisite missing: expected 3 distinct target units under MC01 (found %). Run the Day 3 seed first.', n;
  END IF;

  -- Each target must be contained by the subsection (belongs to this credential).
  SELECT count(*) INTO n FROM content_links
   WHERE parent_id = c_subsection AND relation = 'contains' AND child_id IN (c_read, c_video, c_mcq);
  IF n <> 3 THEN
    RAISE EXCEPTION 'Day4 seed prerequisite missing: the 3 target units are not all contained by subsection % (found %)', c_subsection, n;
  END IF;

  -- Each target must already carry the intended unit_type (right payload -> right unit).
  IF NOT EXISTS (SELECT 1 FROM content_nodes WHERE id = c_read  AND metadata->>'unit_type' = 'reading') THEN
    RAISE EXCEPTION 'Day4 seed prerequisite mismatch: reading target % is not unit_type=reading', c_read;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM content_nodes WHERE id = c_video AND metadata->>'unit_type' = 'video') THEN
    RAISE EXCEPTION 'Day4 seed prerequisite mismatch: video target % is not unit_type=video', c_video;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM content_nodes WHERE id = c_mcq   AND metadata->>'unit_type' = 'mcq') THEN
    RAISE EXCEPTION 'Day4 seed prerequisite mismatch: mcq target % is not unit_type=mcq', c_mcq;
  END IF;

  -- ---- Reading unit (f0…001): safe HTML body + a /static asset reference ----
  UPDATE content_nodes
  SET metadata = metadata || jsonb_build_object(
    'reading', jsonb_build_object(
      'title', 'Why Cities Must Decarbonise',
      'html',
        '<h2>Why cities must decarbonise</h2>' ||
        '<p>Cities house more than half of the world''s population and account for the majority of global energy-related emissions. Decarbonising the urban built environment is therefore central to meeting climate targets.</p>' ||
        '<h3>Key drivers</h3>' ||
        '<ul><li>Rising urban energy demand for heating, cooling and mobility.</li>' ||
        '<li>Ageing building stock with poor thermal performance.</li>' ||
        '<li>Opportunities in <strong>renewable heat</strong> and <em>district energy</em>.</li></ul>' ||
        '<p>Further reading is provided as a downloadable PDF below. See also the ' ||
        '<a href="https://res4city.eu/">RES4CITY project site</a>.</p>',
      'assets', jsonb_build_array(
        jsonb_build_object('label', 'Reading: Decarbonising cities (PDF)', 'static_ref', '/static/mc01-s1-sub1-reading.pdf')
      )
    )
  )
  WHERE id = c_read;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Day4 seed: reading update affected % rows (expected 1)', n; END IF;

  -- ---- Video unit (f0…002): validated YouTube video ----
  UPDATE content_nodes
  SET metadata = metadata || jsonb_build_object(
    'video', jsonb_build_object(
      'provider', 'youtube',
      'youtube_id', '80oaiSnybPc',
      'title', 'Principles of Low-Carbon Urban Design'
    )
  )
  WHERE id = c_video;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Day4 seed: video update affected % rows (expected 1)', n; END IF;

  -- ---- MCQ unit (f0…003): questions + options + server-side answer key ----
  UPDATE content_nodes
  SET metadata = metadata || jsonb_build_object(
    'mcq', jsonb_build_object(
      'pass_mark', 50,
      'attempt_limit', 1,
      'questions', jsonb_build_array(
        jsonb_build_object(
          'id', 'q1',
          'prompt', 'Roughly what share of global energy-related CO2 emissions is associated with cities?',
          'options', jsonb_build_array(
            jsonb_build_object('id', 'a', 'text', 'Less than 10%'),
            jsonb_build_object('id', 'b', 'text', 'About 25%'),
            jsonb_build_object('id', 'c', 'text', 'The majority (well over half)'),
            jsonb_build_object('id', 'd', 'text', 'None — cities are net-zero by default')
          ),
          'correct_option_ids', jsonb_build_array('c')
        ),
        jsonb_build_object(
          'id', 'q2',
          'prompt', 'Which measure most directly reduces heating emissions in existing urban buildings?',
          'options', jsonb_build_array(
            jsonb_build_object('id', 'a', 'text', 'Improving thermal insulation and switching to renewable heat'),
            jsonb_build_object('id', 'b', 'text', 'Adding more on-street parking'),
            jsonb_build_object('id', 'c', 'text', 'Increasing indoor temperature set-points'),
            jsonb_build_object('id', 'd', 'text', 'Painting facades a darker colour')
          ),
          'correct_option_ids', jsonb_build_array('a')
        )
      )
    )
  )
  WHERE id = c_mcq;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Day4 seed: mcq update affected % rows (expected 1)', n; END IF;

  -- ---- Post-update verification: the intended payloads are actually present ----
  IF NOT EXISTS (SELECT 1 FROM content_nodes WHERE id = c_read  AND metadata ? 'reading') THEN
    RAISE EXCEPTION 'Day4 seed post-check failed: reading payload not attached to %', c_read;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM content_nodes WHERE id = c_video AND metadata ? 'video') THEN
    RAISE EXCEPTION 'Day4 seed post-check failed: video payload not attached to %', c_video;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM content_nodes
     WHERE id = c_mcq
       AND jsonb_array_length(COALESCE(metadata#>'{mcq,questions}', '[]'::jsonb)) >= 1
  ) THEN
    RAISE EXCEPTION 'Day4 seed post-check failed: mcq payload/questions not attached to %', c_mcq;
  END IF;

  RAISE NOTICE 'Day4 seed OK: attached reading/video/mcq payloads to the 3 MC01 units.';
END $$;
