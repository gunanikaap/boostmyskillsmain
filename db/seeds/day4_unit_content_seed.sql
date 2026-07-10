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
-- SECURITY: the MCQ answer key (`correct_option_ids`) lives here in the unit
-- metadata and is read ONLY server-side by the grader. The learner-facing
-- serializer (lib/player/unitContent.ts -> toLearnerSafeUnit) strips it, so it
-- never reaches serialized props, HTML, or browser JS.
--
-- Run with: node --env-file=.env.local scripts/seed-day4.mjs
-- Prereq: the Day 1 seed (npm run seed) and Day 3 seed (npm run seed:day3).

BEGIN;

-- Reading unit (f0…001): safe HTML body + a /static asset reference. The
-- static_ref mirrors the OLX `/static/*.pdf` convention; the player maps it to a
-- safe planned storage key (private) and renders a placeholder link.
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
WHERE id = 'f0000000-0000-0000-0000-000000000001';

-- Video unit (f0…002): validated YouTube video. Only the ID is stored; the
-- renderer builds the embed URL itself (never raw iframe HTML from content).
UPDATE content_nodes
SET metadata = metadata || jsonb_build_object(
  'video', jsonb_build_object(
    'provider', 'youtube',
    'youtube_id', '80oaiSnybPc',
    'title', 'Principles of Low-Carbon Urban Design'
  )
)
WHERE id = 'f0000000-0000-0000-0000-000000000002';

-- MCQ unit (f0…003): questions + options + server-side answer key.
-- pass_mark=50, attempt_limit=1 (the Day 4 defaults, stated explicitly here).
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
WHERE id = 'f0000000-0000-0000-0000-000000000003';

COMMIT;
