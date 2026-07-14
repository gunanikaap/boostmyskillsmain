# BoostMySkills Sustainability Catalogue — Version 1

A sample learning-content pack: 2 supporting Projects, 10 Micro Credentials and
4 Micro Programmes, built entirely on the existing Days 1–6 content model.

| | |
|---|---|
| **Sample-pack ID** | `boostmyskills-sustainability-v1` |
| **Version** | 1 |
| **Branch** | `sample-content-sustainability-v1` |
| **Base commit** | `70939dc707718d63802ded59afc27493ce2f92af` (tag `day6-admin-content-crud-publish-reviewed`) |
| **Seed command** | `npm run seed:sample-content` |
| **Verification command** | `npm run verify:sample-content` |
| **Cleanup command** | none — see [Cleanup](#cleanup) |
| **Migration** | none |
| **New dependency** | none |

---

## 1. What this is, and what it is not

This is **content and seed data**. It adds no product feature. In particular it does
**not** implement the Day 7 native Section/Subsection/Unit Admin builder, a reorder
UI, typed content editors, an MCQ Admin editor, or a certificate-rule editor. It
loads through a standalone seed script and is read by the *existing* catalogue,
player, MCQ, progress, enrolment and certificate services, unchanged.

The pack is deliberately **additive**. It never truncates, resets or deletes, and
every write is confined to nodes whose ids it owns.

---

## 2. Projects

Both are `published` + `visible`. They must be: `contains` ancestry drives learner
visibility, so a draft project would hide its whole subtree from `/courses`.

| Slug | Title | Organisation |
|---|---|---|
| `sample-sustainable-workplace-skills` | Sustainable Workplace Skills | BoostMySkills |
| `sample-sustainable-business-transformation` | Sustainable Business Transformation | BoostMySkills |

> Seed records are published so the demonstration catalogue is visible. This does
> **not** change the Admin rule that a Project created through the UI defaults to
> draft — seed behaviour and Admin-creation defaults are separate concerns.

---

## 3. The ten Micro Credentials

All are `published` + `visible`, organisation **BoostMySkills**, author
**BoostMySkills Learning Team**, prerequisites **none**.

| # | Code | Title | Slug | Project | Duration |
|---|---|---|---|---|---|
| 1 | `BMS-SUS-101` | Sustainability Foundations | `sample-sustainability-foundations` | Workplace Skills | 75 min |
| 2 | `BMS-CLI-101` | Climate Literacy and Carbon Basics | `sample-climate-literacy-carbon-basics` | Workplace Skills | 80 min |
| 3 | `BMS-CIR-101` | Circular Economy in Practice | `sample-circular-economy-in-practice` | Business Transformation | 75 min |
| 4 | `BMS-SCM-101` | Sustainable Procurement and Supply Chains | `sample-sustainable-procurement-supply-chains` | Business Transformation | 85 min |
| 5 | `BMS-ENE-101` | Energy Efficiency at Work | `sample-energy-efficiency-at-work` | Workplace Skills | 70 min |
| 6 | `BMS-RWR-101` | Waste, Water and Resource Management | `sample-waste-water-resource-management` | Workplace Skills | 75 min |
| 7 | `BMS-ESG-101` | ESG Data and Responsible Reporting | `sample-esg-data-responsible-reporting` | Business Transformation | 85 min |
| 8 | `BMS-GDT-101` | Green Digital Practices | `sample-green-digital-practices` | Workplace Skills | 70 min |
| 9 | `BMS-SPM-101` | Sustainable Project Management | `sample-sustainable-project-management` | Business Transformation | 85 min |
| 10 | `BMS-BCG-101` | Behaviour Change and Green Communication | `sample-behaviour-change-green-communication` | Business Transformation | 80 min |

Learning outcomes (four per credential) are stored twice, on purpose:
`content_nodes.learning_objectives` as **plain numbered text** — the detail page
renders that column JSX-escaped, so HTML there would appear literally — and
`metadata.learningOutcomes` as a structured array for verification.

### Shape of every credential

Identical, so the player, progress rollup and certificate rule behave uniformly:

```
Credential
  Section 1 — Understand …            Subsection      Unit 1 (reading)
                                                      Unit 2 (reading)
  Section 2 — Apply/Improve …         Subsection      Unit 3 (reading)
                                                      Unit 4 (reading)
  Section 3 — Apply and check         Subsection      Unit 5 (reading: workplace scenario)
                                                      Unit 6 (mcq: knowledge check)
```

3 sections × 1 subsection × 2 units = **6 units** per credential.
Across the pack: **30 sections, 30 subsections, 60 units** — 50 reading, 10 MCQ.

The depth is exactly `credential > section > subsection > unit` and this is not
cosmetic. `lib/player/playerData.ts` walks strictly three levels, while
`getEligibleUnitIdsUnder()` recurses over all `contains` descendants — so a unit
hung directly off a section would be invisible in the player yet still counted in
the progress denominator, making the credential impossible to complete. The
verifier asserts the two agree.

### Section titles

| Code | Section 1 | Section 2 | Section 3 |
|---|---|---|---|
| `BMS-SUS-101` | Understand sustainability | Turn concepts into action | Apply and check |
| `BMS-CLI-101` | Understand climate and emissions | Measure and reduce | Apply and check |
| `BMS-CIR-101` | Circular principles | Circular practice | Apply and check |
| `BMS-SCM-101` | Understand purchasing impact | Buy and manage responsibly | Apply and check |
| `BMS-ENE-101` | Understand energy use | Improve performance | Apply and check |
| `BMS-RWR-101` | Understand resource flows | Manage resources | Apply and check |
| `BMS-ESG-101` | Understand ESG information | Build trustworthy information | Apply and check |
| `BMS-GDT-101` | Understand digital impact | Work digitally with less waste | Apply and check |
| `BMS-SPM-101` | Set the project direction | Deliver and govern | Apply and check |
| `BMS-BCG-101` | Understand behaviour | Support and communicate change | Apply and check |

---

## 4. The four Micro Programmes

All `published` + `visible`. Credentials are attached with the existing `includes`
relation at `position = index + 1`; the programme page orders by
`content_links.position`, so the list below is exactly what a learner sees.

Linking a credential into a programme does **not** change that credential's own
publication state — `includes` is membership only.

### MP01 · `BMS-GWE-201` · Green Workplace Essentials
`sample-green-workplace-essentials`
1. Sustainability Foundations
2. Climate Literacy and Carbon Basics
3. Energy Efficiency at Work
4. Waste, Water and Resource Management

### MP02 · `BMS-CBO-201` · Circular Business Operations
`sample-circular-business-operations`
1. Sustainability Foundations
2. Circular Economy in Practice
3. Sustainable Procurement and Supply Chains
4. Waste, Water and Resource Management

### MP03 · `BMS-EST-201` · ESG and Sustainable Transformation
`sample-esg-sustainable-transformation`
1. Climate Literacy and Carbon Basics
2. ESG Data and Responsible Reporting
3. Sustainable Project Management
4. Behaviour Change and Green Communication

### MP04 · `BMS-DSA-201` · Digital Sustainability in Practice
`sample-digital-sustainability-in-practice`
1. Sustainability Foundations
2. Energy Efficiency at Work
3. Green Digital Practices
4. Sustainable Project Management
5. Behaviour Change and Green Communication

**17 `includes` links** in total (4 + 4 + 4 + 5). Credentials are deliberately shared
across programmes — Sustainability Foundations appears in three — which exercises the
programme fan-out and the de-duplication in `enrollInProgramme`.

Total links written by the pack: **151** — 10 project→credential, 4
project→programme, 30 credential→section, 30 section→subsection, 60
subsection→unit, and the 17 programme→credential `includes` above.

---

## 5. Assessment design

One MCQ unit per credential, **five questions**, four options each, exactly one
correct answer. Ten units × five = **50 questions**.

The existing Day 4 model already supports many questions in one MCQ unit, so no
adaptation was needed and no per-question units were invented.

```jsonc
// content_nodes.metadata of an MCQ unit
{
  "unit_type": "mcq",
  "mcq": {
    "pass_mark": 50,        // DEFAULT_PASS_MARK — the platform's own value
    "attempt_limit": 1,     // DEFAULT_ATTEMPT_LIMIT — unchanged from Day 4
    "questions": [{
      "id": "q1",
      "prompt": "…",
      "options": [{ "id": "a", "text": "…" }, …],
      "correct_option_ids": ["c"],   // SERVER-SIDE ONLY
      "explanation": "…"             // SERVER-SIDE ONLY (see limitations)
    }]
  }
}
```

**The answer key never reaches the learner.** `toLearnerSafeMcq()` emits only
`{id, prompt, options[{id, text}]}`; `correct_option_ids` and `explanation` are
dropped. Grading stays server-side in `lib/player/grade.ts`. Both the verifier and
the integration test assert the learner-safe payload contains no key.

### Question quality

Distractors are plausible misconceptions, not filler. Two properties are enforced
by `tests/sample-content.check.mts` rather than left to authorial good intentions:

- **No length signal.** LLM-authored MCQs drift badly here — the correct option gets
  written carefully and ends up much longer than throwaway distractors, so "always
  pick the longest" scores well without reading. The first draft of this pack had
  the correct option strictly longest in **42 of 50** questions (chance ≈ 12). Every
  question was rewritten; the test now pins the figure to a band (6–19) so the
  signal is absent in *both* directions, and caps any single option at 2.2× the
  shortest in its question.
- **No key in learner-visible text.** No prompt, option, reading body or outcome may
  contain answer-key language.

### Pass rule and attempts

Unchanged from Day 4/Day 5. `pass_mark: 50` and `attempt_limit: 1` are the
platform's own `DEFAULT_PASS_MARK` / `DEFAULT_ATTEMPT_LIMIT`, written explicitly so
the rule is visible in the data. No new scoring system was introduced.

---

## 6. Certificate compatibility

Aligned with `docs/ai-findings/day5_certificate_rule.md`, which is **not weakened
or replaced**.

Each credential has exactly one *required MCQ unit* (visible, `unit_type=mcq`, ≥1
question), so the Day 5 credential score — the mean of the best percentages across
required MCQ units — reduces to that unit's server-graded percentage. Each
credential sets `metadata.certificate.pass_mark = 50`, the first key in the rule's
own precedence chain and identical to the default it would otherwise fall back to.

A learner therefore becomes eligible exactly as the rule already specifies: active
enrolment, effectively-visible credential, a graded attempt on the MCQ unit, and a
score ≥ 50. `verify:sample-content` proves this end-to-end against a synthetic
learner in a rolled-back transaction.

---

## 7. Policy decisions

### Originality
All prose is original and written for this pack. Nothing is copied from
boostmyskills.eu, commercial courses, books, standards, certification manuals or
vendor training. Concepts are paraphrased in original language.

Where a claim needs grounding, only the **organisation and document** are named
(the UN Sustainable Development Goals; the 1987 report *Our Common Future*; the
IPCC; the GHG Protocol Corporate Standard; the Ellen MacArthur Foundation; the
International Energy Agency). No clause numbers, no quotations, no page references,
no fabricated citations.

The pack asserts **no statistics**. Where a figure would normally appear, the
material instead teaches the learner to measure their own baseline — which is both
honest and better pedagogy. Several credentials attack over-precision directly:
Green Digital Practices explicitly refuses to give a carbon figure per email, and
Energy Efficiency explicitly refuses to promise a savings percentage.

Each credential carries an honest boundary statement where one is warranted:
Climate Literacy is not carbon-accounting certification; Sustainable Procurement is
not legal advice; ESG Data is not regulatory compliance; Waste/Water teaches
recognition and escalation, not hazardous-waste law.

### Reading level and tone
British English, practical adult level (≈ CEFR B1–B2). Practical, constructive,
inclusive, evidence-aware, non-judgmental, workplace-focused. No greenwashing, no
fear-based language, no political advocacy, no legal or investment advice.

### Video — none added
No Video units. The pack invents no YouTube/Vimeo URLs and adds no third-party
embeds. Video-renderer coverage is retained by the existing Day 4 seeded video unit
under MC01, which is untouched. The pack therefore adds **zero external video
dependencies**.

### External links — none
No reading body contains any external URL. Nothing to verify, nothing to rot, and
no test that depends on the network at runtime. Enforced by the manifest test.

### Banner — placeholder
`banner_url` is left `NULL` on every sample node. Only `mc01.jpg` and `mp1.jpg`
exist under `public/assets`, so any new path would 404, and the pack does not
generate, download or commit imagery. The existing safe placeholder renders
instead: `MediaPlaceholder` returns `null` and the detail pages draw a tinted
`.course_img` block — no broken-image icon. Custom artwork is out of scope for a
content pack. The Day 6 banner policy (JPEG/PNG/WEBP only) is untouched, and **no
`files` rows are created**.

### HTML safety
Reading bodies use only the sanitiser's allow-list: `h2 h3 h4 p ul ol li strong em
blockquote table thead tbody tr th td hr br`. The allow-list carries **no `class`,
`style`, `id` or `div`**, so callouts are `<blockquote>`. No scripts, iframes,
images, event handlers or `data:` URLs. The strongest guarantee: the test asserts
every reading body survives `sanitizeReadingHtml()` **byte-for-byte unchanged** — if
an author used something that would be stripped, the test fails rather than the
learner silently losing content.

### Audit events — none
The seed writes **no `audit_events`**. That table is the Admin action log;
`recordAuditEvent()` requires a real `actor_id` foreign key, and no existing seed
writes to it. Seed-generated content does not pretend to have been created by a
human Admin.

---

## 8. Idempotency

Running the seed twice produces no duplicate Projects, Credentials, Programmes,
Sections, Subsections, Units, links, assessments, `files` rows or certificate rules.

Three mechanisms:

1. **Deterministic ids.** Every node id is derived from its position in the manifest
   (`data/sample-content/sustainability-v1/ids.ts`), keeping the repo's
   type-prefixed convention and carving out a private `a5/b5/c5/d5/e5/f5` block that
   existing seeds (which use `a0/b0/…`) cannot collide with. A second run collides
   on the primary key and updates in place.
2. **Upserts.** Nodes `ON CONFLICT (id) DO UPDATE`; links `ON CONFLICT (parent_id,
   child_id, relation) DO UPDATE SET position`. The seed is declarative — the
   database converges on the manifest.
3. **One transaction, self-validating.** The whole pack runs inside a single
   `withTransaction()` and asserts its own counts before COMMIT. A failed run rolls
   back entirely, so it cannot leave duplicate or half-linked content.

The integration test proves it the honest way: it captures a full fingerprint
(every node's state + `md5(metadata)`, every link's endpoints/relation/position),
**re-runs the real seed command**, and asserts the fingerprint is byte-identical —
and that non-sample content is byte-identical too.

### Isolation

Every node carries `metadata.samplePackId = "boostmyskills-sustainability-v1"`,
`samplePackVersion: 1`, `sampleContent: true`, so the pack is queryable in one
predicate.

Two guards stop it touching anything else:

- **Slug guard.** Before writing, the seed aborts if any *non-sample* node already
  owns one of its slugs — failing loudly instead of colliding on the
  `(node_type, slug)` unique index.
- **Narrow link pruning.** Stale edges are removed only where **both** ends are
  sample nodes. An admin's own credential hung under a sample project, or a sample
  credential pulled into an admin's programme, is never unlinked.

### Cleanup

**No cleanup command is provided.** One was considered and deliberately left out:
deleting nodes that learners may have enrolled in or recorded progress against
cannot be made narrowly safe without also reasoning about `enrollments`,
`progress_records`, `assessment_attempts` and `certificates` — which is a product
decision, not a fixture decision. The pack is instead removed the way the repo
already removes seed content: `npm run seed` (`day1_seed.sql`) truncates the content
tables. Because of that truncation, **`seed:sample-content` must run after
`seed:all`, never before.**

---

## 9. Files

```
data/sample-content/sustainability-v1/
  types.ts                  manifest types + pack constants
  ids.ts                    deterministic id scheme
  projects.ts               2 projects
  programmes.ts             4 programmes (credential order lives here)
  index.ts                  assembles SAMPLE_PACK
  credentials/
    mc01-sustainability-foundations.ts     … mc10-behaviour-change.ts

scripts/
  seed-sample-content.mts   idempotent, transactional seed
  verify-sample-content.mts 30-point verifier against the real services

tests/
  sample-content.check.mts             pure manifest checks (no DB)
  integration/sample-content.itest.mts DB-backed: idempotency + non-regression

docs/sample-content/sustainability-v1_catalogue.md   this document
```

Content definitions are one file per credential so a reviewer can read a course
without wading through an insertion function, and the seed is a single orchestrator
that reads the manifest rather than embedding content.

---

## 10. Known limitations

1. **One attempt.** `attempt_limit: 1` is the platform default and Day 4's authored
   value, and the brief required reusing the existing attempt rule. A learner who
   scores below 50 % cannot retry and therefore cannot earn that certificate. This
   is inherited behaviour, not something the pack introduces — but it is a real
   learner-facing consequence and is called out rather than hidden.
2. **Explanations are stored but not shown.** Each question carries an
   `explanation`, which the current player does not render (adding that would be a
   product feature, which is out of scope). It is stored for forward compatibility
   and is *not* leaked — `toLearnerSafeMcq()` drops it.
3. **No banner artwork**, by decision (§7).
4. **No Video units**, by decision (§7).
5. **Reading and video units are not graded**, so they do not contribute to the
   certificate score. That is the Day 5 rule's existing limitation, restated here.
6. **Seed order matters.** `seed:sample-content` must follow `seed:all`, because the
   Day 1 seed truncates the content tables.
7. **`verify:sample-content` and `itest:sample-content` require the pack to be
   seeded.** Only the pure manifest test (`test:sample-content`) is wired into
   `verify:all`, so `verify:all` still passes for anyone who has not seeded this
   optional pack.

---

## 11. Confirmation

**No Day 7 Admin builder was implemented.** No native Section/Subsection/Unit
builder, no reorder UI, no typed content editors, no MCQ Admin editor, no
certificate-rule editor, and no new product feature was added to load this content.
No migration was added. No dependency or lockfile changed. No historical seed was
modified.
