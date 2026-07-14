# Sample Content — Sustainability Catalogue v1 — Completion Note

Content-fixture and seed-data task. **No Day 7 Admin builder work was done.**

| | |
|---|---|
| Branch | `sample-content-sustainability-v1` |
| Base | `70939dc707718d63802ded59afc27493ce2f92af` (tag `day6-admin-content-crud-publish-reviewed`) |
| Commit | `Add sustainability sample course materials` |
| Pushed | **no** |
| Tagged | **no** |
| Migration | **none** |
| Dependency / lockfile change | **none** |

Catalogue document: [`docs/sample-content/sustainability-v1_catalogue.md`](../sample-content/sustainability-v1_catalogue.md)

---

## 1. Safety gate

The working tree was **dirty** at the start: 16 modified and 11 untracked files
(~2,900 lines) of in-progress feature work on branch `ui-programme-detail-polish`
— an MCQ assessment admin editor, a learner unenrolment flow, a course-assets
route, and two new integration suites.

Per the brief the run **stopped** rather than clean, reset, stash or overwrite
anything. On the user's instruction that work was first **committed as-is** to
`ui-programme-detail-polish` (`16fea91`, typecheck and lint clean, no dependency
change), after which the tree was clean and the gate passed:

* reviewed tag resolved to exactly `70939dc7077…` ✅
* `sample-content-sustainability-v1` did not already exist ✅
* repository confirmed as `gunanikaap/boostmyskillsmain` ✅

The branch was then cut from the **reviewed tag**, not from that commit, so the
pack's diff against the reviewed milestone contains only sample-content files.
The reviewed Day 6 tag was never moved, retagged or modified.

---

## 2. Files changed

**Modified (1)**

* `package.json` — four scripts added; `test:sample-content` (pure, no DB) added to
  `verify:all`. No dependency change, no lockfile change.

**Added (17)**

```
data/sample-content/sustainability-v1/types.ts
data/sample-content/sustainability-v1/ids.ts
data/sample-content/sustainability-v1/projects.ts
data/sample-content/sustainability-v1/programmes.ts
data/sample-content/sustainability-v1/index.ts
data/sample-content/sustainability-v1/credentials/mc01-sustainability-foundations.ts
data/sample-content/sustainability-v1/credentials/mc02-climate-literacy.ts
data/sample-content/sustainability-v1/credentials/mc03-circular-economy.ts
data/sample-content/sustainability-v1/credentials/mc04-sustainable-procurement.ts
data/sample-content/sustainability-v1/credentials/mc05-energy-efficiency.ts
data/sample-content/sustainability-v1/credentials/mc06-waste-water-resources.ts
data/sample-content/sustainability-v1/credentials/mc07-esg-data-reporting.ts
data/sample-content/sustainability-v1/credentials/mc08-green-digital-practices.ts
data/sample-content/sustainability-v1/credentials/mc09-sustainable-project-management.ts
data/sample-content/sustainability-v1/credentials/mc10-behaviour-change.ts
scripts/seed-sample-content.mts
scripts/verify-sample-content.mts
tests/sample-content.check.mts
tests/integration/sample-content.itest.mts
docs/sample-content/sustainability-v1_catalogue.md
docs/ai-findings/sample_content_sustainability_v1_completion_note.md
```

No migration, no historical seed, no env file, no lockfile, no generated file and
no storage object was touched.

---

## 3. Database records created

Target proved before any write — **host `localhost`, port `5433`, database
`boostmyskills_local`**. The seed refuses to run against anything else and never
prints credentials.

| Records | Count |
|---|---|
| Projects | 2 |
| Micro Credentials | 10 |
| Micro Programmes | 4 |
| Sections | 30 |
| Subsections | 30 |
| Units | 60 (50 reading, 10 MCQ) |
| MCQ questions | 50 (5 per credential, 4 options, 1 correct) |
| `content_links` | 151 (10 project→credential, 4 project→programme, 30 credential→section, 30 section→subsection, 60 subsection→unit, **17 programme→credential `includes`**) |
| `files` rows | **0** — the pack ships no binaries |
| `audit_events` | **0** — see §6 |
| Video units | **0** — see §6 |

Total original reading prose: **29,007 words**.

---

## 4. Decisions

**Migration: none.** Everything fits the existing model — `content_nodes` +
`content_links`, with typed payloads in `metadata`. A new parallel learning-content
schema was explicitly not created.

**Dependency: none.** `tsx` is already a devDependency and `.mts` scripts are an
established pattern (`scripts/olx-smoke.mts`, every `tests/integration/*.itest.mts`).
The lockfile is untouched.

**Idempotency.** Deterministic ids (`a5/b5/c5/d5/e5/f5` — a private block beside the
existing seeds' `a0/b0/…`), upserts on the primary key and on the existing
`(parent_id, child_id, relation)` unique index, and the whole pack inside one
`withTransaction()` that self-validates its counts before COMMIT. A failed run rolls
back completely and cannot leave half-linked content.

**Isolation.** Every node carries
`metadata.samplePackId = "boostmyskills-sustainability-v1"`, `samplePackVersion: 1`,
`sampleContent: true`. Two guards keep the blast radius inside the pack:
a **slug guard** aborts if any non-sample node already owns a sample slug (rather than
colliding on the `(node_type, slug)` unique index), and **link pruning is restricted to
edges where both ends are sample nodes** — so an admin's own credential hung under a
sample project, or a sample credential pulled into an admin's programme, is never
unlinked.

**Cleanup command: deliberately none.** Deleting nodes that learners may have enrolled
in or recorded progress against cannot be made narrowly safe without also deciding what
happens to `enrollments`, `progress_records`, `assessment_attempts` and `certificates` —
a product decision, not a fixture decision. The pack is removed the way the repo already
removes seed content: `npm run seed` truncates the content tables. **Consequence:
`seed:sample-content` must run after `seed:all`, never before.**

**Audit events: none.** `audit_events` is the Admin action log and `recordAuditEvent()`
requires a real `actor_id` FK; no existing seed writes to it. Seed content does not
pretend to have been created by a human Admin.

**Video: none.** No YouTube/Vimeo URLs were invented and no third-party embed was added.
Video-renderer coverage is retained by the existing Day 4 seeded video unit, untouched.
The pack adds **zero external video dependencies** — and in fact **zero external URLs of
any kind**, enforced by test.

**Banner: placeholder.** `banner_url` is `NULL` on every sample node. Only `mc01.jpg` and
`mp1.jpg` exist under `public/assets`, so any new path would 404, and the pack generates,
downloads and commits no imagery. The existing safe placeholder renders (a tinted block,
no broken-image icon). The Day 6 JPEG/PNG/WEBP policy is untouched and no `files` row is
created.

**Assessment.** One MCQ unit per credential with five questions — the Day 4 model already
supports many questions per unit, so nothing was adapted and no per-question units were
invented. `pass_mark: 50` and `attempt_limit: 1` are the platform's own
`DEFAULT_PASS_MARK` / `DEFAULT_ATTEMPT_LIMIT`, written explicitly. **No new scoring system.**

**Certificate.** The Day 5 rule is reused unchanged. Each credential has exactly one
required MCQ unit, so the credential score reduces to that unit's server-graded
percentage, and `metadata.certificate.pass_mark = 50` is the first key in the rule's own
precedence chain. `verify:sample-content` reaches eligibility end-to-end.

---

## 5. Two real defects found and fixed during the run

Worth recording, because both were caught by tooling rather than by reading.

**1. The MCQ answer key was guessable from option length.** In the first draft the correct
option was the strictly-longest option in **42 of 50** questions (chance ≈ 12). A learner
could have scored well by always picking the longest option *without reading the question* —
the assessment would have measured nothing. This is a systematic LLM MCQ-writing bias: the
correct answer gets written carefully, the distractors are throwaways. All 50 questions were
rewritten — correct options tightened, distractors rebuilt as genuine misconceptions. The
figure is now **10 of 50**, and `tests/sample-content.check.mts` pins it to a **band (6–19)**
so the signal is absent in *both* directions ("never the longest" is just as exploitable,
inverted), plus a per-question cap (no option > 2.2× the shortest).

**2. Learning outcomes rendered as a run-on paragraph.** `learning_objectives` is emitted as
plain text inside a single `<p>`, and `.course_paragraph` sets no `white-space: pre-line`, so
newline-separated outcomes collapsed into one wall of text. Rather than change app CSS (a
product change, out of scope), the seed now writes them the way the Day 1 seed does — as a
flowing sentence ("On completion, learners can: (1) …; (2) …") that reads correctly once
newlines collapse. The structured four-item array remains in `metadata.learningOutcomes`,
which is what the verifier reads.

---

## 6. Commands run

| Command | Exit | Result |
|---|---|---|
| `npm run db:up` / `db:wait` | 0 | container `bms-local-db` healthy |
| `npm run migrate` | 0 | nothing to migrate — schema already up to date (**no migration added**) |
| `npm run seed:all` | 0 | Day 1/2/3/4 seeds applied |
| `npm run seed:sample-content` (1st) | 0 | 2 projects, 10 credentials, 4 programmes, 30/30/60, 50 questions, 151 links |
| `npm run verify:sample-content` | 0 | **38/38 PASSED** |
| `npm run seed:sample-content` (2nd) | 0 | **identical counts** |
| `npm run verify:sample-content` | 0 | **38/38 PASSED** |
| `npm run test:sample-content` | 0 | **40/40 manifest checks PASSED** |
| `npm run itest:sample-content` | 0 | **22/22 PASSED** (incl. byte-identical re-seed fingerprint) |
| `npm run typecheck` | 0 | clean |
| `npm run lint` | 0 | clean — **0 errors, 0 warnings** |
| `npm run verify:all` | 0 | **all suites PASSED** (see below) |
| `npm run build` | 0 | compiled successfully |
| `git diff --check` | 0 | no whitespace errors |

### `verify:all` — full regression, all green

visibility · admin-guard · redirects · hierarchy · enrolment · progress · storage ·
admin-content (**214**) · reading-sanitiser · youtube · olx-mapping · olx-parser ·
**sample-content manifest (40)** · enrolment itest (35) · progress (21) · storage (33) ·
action-boundary (17) · profile (10) · migration-atomicity (16) · player (20) · **mcq (23)** ·
player-binding (16) · seed-day4 (15) · **certificates (174)** · admin-content itest (214) ·
OLX smoke · storage/static smoke (17).

No skipped tests. No warnings. `olx:smoke` rewrites its own report deterministically and
left the working tree clean.

---

## 7. Idempotency evidence

The integration test proves it the honest way rather than asserting counts: it captures a
full fingerprint of the pack (every node's state + `md5(metadata)`; every link's endpoints,
relation and position), **re-runs the real seed script**, and asserts the fingerprint is
**byte-identical** — and separately that all *non-sample* content is byte-identical too.

* duplicate nodes after re-seed: **0**
* duplicate links anywhere in `content_links`: **0**
* duplicate assessments: **0** (all 10 MCQ units still have exactly 5 questions)
* relationship order changed: **no**
* unrelated content modified: **no** (Day 1/3/4 project, credential, programme and the Day 4
  2-question MCQ payload all intact)

---

## 8. Manual demo (production build + real HTTP)

Production server (`npm run build && npm run start`, port 3100):

* `/courses` → **200**, all **10** sample credential cards present, and the pre-existing Day 1
  credential still listed.
* `/programs` → **200**, all **4** sample programmes.
* Credential detail → **200**, with title, `BMS-SUS-101 | BMS`, organisation, duration
  ("About 75 minutes"), overview, learning outcomes, 3 sections, and the safe banner placeholder.
* Programme detail → credentials in the **exact specified order** (MP01: SUS → CLI → ENE → RWR;
  MP04 all five in order).
* Anonymous `/learn/...` → **307 → `/local-auth`** (denied).

**Note on the authenticated flows.** `AUTH_PROVIDER=local` **fails closed under
`NODE_ENV=production`** by design (`lib/auth/localAuth.ts` — it authenticates nobody in
production so local auth can never be a production backdoor). The enrolled-learner flows were
therefore driven against a dev server plus the real trusted services. This is a deliberate
security property of the app, not a gap in the pack:

* enrol in a sample credential → ok
* player opens → **200**, 3 sections and all 6 units in the authored order
* reading unit renders through the safe renderer — "Key takeaways" and "Try it" present, zero
  unsafe tags
* workplace scenario renders, including the reasoned model response
* MCQ page delivers **20 radio options (5 × 4)** and leaks **no** `correct_option_ids`,
  `correctOptionIds` or `explanation`
* MCQ submission graded **server-side**: 5/5 = 100 %, with client-supplied
  `score`/`passed:false`/`percentage` fields **ignored**
* progress 5/6 → 6/6
* certificate issued under the Day 5 rule
* programme registration fanned out to 4 credentials + the programme node, **reusing** the
  already-held credential enrolment — **zero duplicates**
* non-enrolled learner → **307 → the public course page** (no information disclosed)
* `/admin` and `/admin/credentials` → **200** for admin, **307** for anonymous — unchanged
* existing Day 1/3/4 seeded content still works

All demo rows were synthetic and were removed; the database ends with **0 sample enrolments
and 0 synthetic users**, and `verify:sample-content` passes 38/38 afterwards.

---

## 9. Known limitations

1. **One attempt.** `attempt_limit: 1` is the platform default and Day 4's authored value, and
   the brief required reusing the existing attempt rule. A learner scoring below 50 % cannot
   retry and so cannot earn that certificate. Inherited behaviour, not introduced here — but
   real, and stated rather than hidden.
2. **Explanations are stored but never shown.** Each question carries an `explanation`; the
   current player does not render one, and adding that would be a product feature (out of
   scope). It is stored for forward compatibility and is **not** leaked —
   `toLearnerSafeMcq()` drops it.
3. **No banner artwork** and **no video units**, by decision (§4).
4. **Reading and video units are not graded**, so they do not contribute to the certificate
   score. That is the Day 5 rule's existing limitation, restated.
5. **Seed order matters** — `seed:sample-content` must follow `seed:all`, because the Day 1
   seed truncates the content tables.
6. **`verify:sample-content` and `itest:sample-content` require the pack to be seeded.** Only
   the pure manifest test is wired into `verify:all`, so `verify:all` still passes for anyone
   who has not seeded this optional pack.
7. **Content is model-authored and human-reviewable, not human-reviewed.** It is original, it
   asserts no statistics, and it names only organisations and documents (never clauses,
   quotations or URLs) — but a subject-matter read before any external use is still advisable.

---

## 10. Confirmation

* No Day 7 native Section/Subsection/Unit Admin builder was implemented.
* No reorder UI, no typed content editors, no MCQ Admin editor, no certificate-rule editor.
* No new product feature was added to load this content.
* No migration; no dependency or lockfile change; no historical seed modified.
* The reviewed Day 6 milestone was not modified, moved, replaced or retagged.
* **Nothing was pushed. No tag was created.**
