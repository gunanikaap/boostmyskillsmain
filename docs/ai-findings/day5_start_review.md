# Day 5 — Start Review (Certificates & Public Verification)

Written **before** any Day 5 application code was changed. Every "PASS/FAIL" below
was actually executed on the untouched reviewed base; nothing is assumed.

---

## 1. Repository location

| Item | Value |
|---|---|
| Outer working folder | `D:\boostmyskillsmain` — **not** a Git repository |
| **Git root** | `D:\boostmyskillsmain\Application` |
| **Application / package root** | `D:\boostmyskillsmain\Application` (same folder) |
| Package manager | **npm** (`package-lock.json` present; no pnpm/yarn lockfile) |
| Remote | `origin` → `https://github.com/gunanikaap/boostmyskillsmain.git` (nothing will be pushed) |

The sibling folders (`audit`, `Code Review Outputs`, `Existing Code Repo`,
`olx_samples`, `openedx_mongo_prod`, `Scope Documents`, `database`, `docs`) sit
**outside** the Git root and are read-only reference material for Day 5.

---

## 2. Authoritative base

| Item | Value |
|---|---|
| **Authoritative base tag** | `day4-player-mcq-olx-smoke-reviewed` |
| **Base commit SHA (full)** | `8d22db265e28cd5d7a3381d78e6206ddd60593c5` |
| Annotated tag object SHA | `623b09dcd2eb87e42704b1879bb9854f54cf1597` |
| Old **pre-fix** tag | `day4-player-mcq-olx-smoke` → commit `261c40c1a3f3f9db44db065dd989477f62d68469` (tag object `4c24ee2e963ed825bb2140a2f4a28588693bc610`) |
| Old pre-fix tag used as base? | **No.** It was neither checked out, branched from, merged, nor cherry-picked. |
| Day 5 branch | `day5-certificates-verification`, created with `git switch -c day5-certificates-verification refs/tags/day4-player-mcq-olx-smoke-reviewed` |
| Branch HEAD at creation | `8d22db265e28cd5d7a3381d78e6206ddd60593c5` (identical to the reviewed base) |
| Working tree at gate | **clean** (`git status --short` produced no output) |

Note: `day4-player-mcq-olx-smoke` is **ambiguous** in this repo — it is both a
branch (at `8d22db2`) and a tag (at `261c40c`). All Day 5 commands therefore use
fully-qualified refs (`refs/tags/...`) so the reviewed tag can never be confused
with the pre-fix tag.

### The reviewed tag genuinely contains the Day 4 fixes

`git merge-base --is-ancestor refs/tags/day4-player-mcq-olx-smoke refs/tags/day4-player-mcq-olx-smoke-reviewed`
succeeds — the reviewed tag is a **descendant** of the pre-fix tag and adds five commits:

```
8d22db2  Finalize Day 4 reviewed milestone
c0985dc  Record Day 4 Codex GO re-review
f581cf9  Document Day 4 Codex fixes
6b750c5  Fix Day 4 Codex review findings
36584e2  Record Day 4 Codex review
```

`git diff --stat` between the two tags shows 24 files changed (+1331/−113), including
the actual fix code (`lib/player/getUnitForLearner.ts`, `lib/player/mcq.ts`,
`lib/player/markComplete.ts`, `lib/olx/parser.ts`, `lib/player/youtube.ts`) plus the
new regression tests (`tests/integration/player-binding.itest.mts`,
`tests/integration/seed-day4.itest.mts`, `tests/olx-parser.check.mts`).

---

## 3. Day 1–4 completion status

| Day | Status | Establishing document |
|---|---|---|
| Day 1 | Complete — tagged `day1-local-db-foundation` | `docs/ai-findings/day1_*` (superseded; catalogue/visibility live in `lib/db/content.ts`) |
| Day 2 | Complete — tagged `day2-auth-admin-redirects-ready` | `docs/ai-findings/day2_completion_note.md` |
| Day 3 | Complete — tagged `day3-enrolment-progress-storage`, plus a post-Day-3 cleanup review | `docs/ai-findings/day3_codex_rereview.md`, `docs/ai-findings/post_day3_cleanup_codex_review.md` |
| **Day 4** | **Complete — GO** | **`docs/ai-findings/day4_codex_rereview.md`** |

**Final Day 4 Codex verdict: GO.** `day4_codex_rereview.md` §2 states
*"Verdict: GO"* and its closing section confirms *"No additional code fix is
required before recording approval…"*. The earlier **NO-GO** in
`day4_codex_review.md` refers to the **pre-fix** tag `day4-player-mcq-olx-smoke`
(`261c40c`) and is preserved as history — it is **not** a Day 5 blocker, and the
re-review explicitly records that the old tag was left pointing at the pre-fix
state and was not moved.

**Gate result: PASS.** Clean tree, reviewed base resolves, Day 4 is GO. Proceeding.

---

## 4. Existing routes (before Day 5)

```
app/page.tsx                              /                       home
app/courses/page.tsx                      /courses                catalogue (published-only)
app/courses/[slug]/page.tsx               /courses/[slug]         credential detail + enrol action
app/programs/page.tsx                     /programs               programme catalogue
app/programs/[slug]/page.tsx              /programs/[slug]        programme detail
app/learn/[credentialSlug]/page.tsx       /learn/[slug]           Day 4 player index
app/learn/[credentialSlug]/[unitId]/...   /learn/[slug]/[unitId]  Day 4 unit player
app/learn/[credentialSlug]/actions.ts     (server actions: markComplete, submitMcq)
app/account/learning/page.tsx             /account/learning       learner enrolments + progress
app/admin/page.tsx                        /admin                  admin-guarded
app/local-auth/page.tsx                   /local-auth             dev local-auth switcher
app/forbidden/page.tsx                    /forbidden
app/tos/page.tsx, app/terms/route.ts
```

`app/layout.tsx` wraps **every** route in `SiteHeader` / `SiteFooter`, so new Day 5
routes inherit the learner chrome automatically.

---

## 5. Existing migrations and tables

| Migration | Purpose |
|---|---|
| `db/migrations/001_core_schema.sql` | Core schema: `content_nodes`, `content_links`, `users`, `files`, `enrollments`, `progress_records`, `assessment_attempts`, **`certificates`**, `admin_jobs`, `settings`, `audit_events`, `redirects` |
| `db/migrations/002_day3_enrolment_progress.sql` | Day 3 enrolment/progress indexes |
| `db/migrations/003_day4_assessment.sql` | Day 4 — **additive** columns on `assessment_attempts` |

Next sequential migration is therefore **`004_...`**. Migrations 001–003 will **not**
be modified.

Runner: `scripts/migrate.mjs` + `scripts/migrateCore.mjs`. The **runner owns the
transaction** — it strips one leading `BEGIN` and one trailing `COMMIT` and applies
the body plus the `schema_migrations` insert atomically. Any *other* top-level
transaction-control statement is rejected. Day 5's migration must follow the same
`BEGIN; … COMMIT;` + idempotent (`IF NOT EXISTS`) convention as 003.

### Existing `certificates` schema (from 001, verified live with `\d certificates`)

```sql
CREATE TABLE certificates (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id)         ON DELETE RESTRICT,
  node_id           uuid NOT NULL REFERENCES content_nodes(id) ON DELETE RESTRICT,
  verification_uuid uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  status            text NOT NULL DEFAULT 'issued',
  recipient_name    text,
  grade_snapshot    numeric(5,4) CHECK (grade_snapshot IS NULL OR grade_snapshot BETWEEN 0 AND 1),
  issued_at         timestamptz NOT NULL DEFAULT now(),
  revoked_at        timestamptz,
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb
);
```

**Live row count: 0.** The table has never been written to, so Day 5 additions need
no data backfill for correctness (a defensive, idempotent backfill is still included).

**Missing for Day 5:** snapshot columns (credential title/code, project/issuer name),
rule + template snapshots, pass-mark/percentage snapshot, revocation reason, PDF file
reference, external-badge/source metadata, `created_at`/`updated_at`, a **race-safe
one-active-certificate-per-(learner, credential) constraint**, and lookup indexes.

### Current certificate FK / deletion behavior

* `certificates.user_id` → `users(id)` **ON DELETE RESTRICT**
* `certificates.node_id` → `content_nodes(id)` **ON DELETE RESTRICT**

`RESTRICT` (not `CASCADE`) means an issued certificate can **never** be destroyed by
deleting a learner or a credential — the delete is refused instead. Both `users` and
`content_nodes` carry a `deleted_at` column, i.e. the repository's real deletion model
is **soft delete**. Combined with Day 5's immutable snapshots, public verification will
keep working after a learner is soft-deleted/anonymised **without changing the Day 1
FKs**. No `ON DELETE SET NULL` rewrite is therefore required, and none will be made.

### `files` / storage support

`files (id, node_id, kind, storage_key, public_url, content_type, byte_size, metadata,
created_at, deleted_at)` exists, with a Day 3 storage adapter
(`lib/storage/{index,localStorage,s3Storage,fileMetadata,filePolicy}.ts`;
`STORAGE_PROVIDER=local` by default). A nullable `pdf_file_id` seam will reference it.

---

## 6. Existing services Day 5 must reuse (not duplicate)

| Concern | Module |
|---|---|
| DB pool / `query()` | `lib/db/pool.ts` |
| Transactions (`withTransaction`, `Queryable`) | `lib/db/tx.ts` |
| **Ancestor-aware visibility** (`VISIBLE_CTE`, `isNodeEffectivelyVisible`, `getCredentialAncestorId`, `getEligibleUnitIdsUnder`) | `lib/content/visibility.ts` |
| Auth adapter + local fallback | `lib/auth/getCurrentUser.ts`, `lib/auth/localAuth.ts`, `lib/auth/clerkAuth.ts`, `lib/auth/types.ts` |
| Admin guard | `lib/auth/requireAdmin.ts`, `lib/auth/adminAccess.ts` |
| Redirect resolver | `lib/redirects/{resolveRedirect,validateRedirectTarget}.ts` |
| Enrolment (incl. `isUserEnrolledInCredential`) | `lib/enrollments/*` |
| Progress | `lib/progress/{progress,learningSummary}.ts` |
| Day 4 player / MCQ | `lib/player/{mcq,grade,unitContent,getUnitForLearner,markComplete,types}.ts` |
| Storage | `lib/storage/*` |

`lib/player/types.ts` already exports **`DEFAULT_PASS_MARK = 50`** and
`DEFAULT_ATTEMPT_LIMIT = 1` — Day 5 will reuse `DEFAULT_PASS_MARK` rather than
introducing a second constant.

**Is there existing certificate service code?** **No.** `grep -ri certificate`
matches only the 001 schema, docs, a `filePolicy.ts` mention, and marketing copy in
`app/page.tsx` / `db/seeds/day1_seed.sql`. `lib/certificates/` does not exist — Day 5
creates it.

### Day 4 MCQ integration point (the one authoritative write path)

`lib/player/mcq.ts` → `submitMcqAttempt(userId, credentialSlug, unitId, rawAnswers)`
runs entirely inside **one** `withTransaction`, and in this order:
1. loads the unit + asserts `unit_type = 'mcq'`;
2. `isNodeEffectivelyVisible(unitId)`;
3. `getCredentialAncestorId(unitId)` and the route-slug binding check (D4-CODEX-001);
4. `isUserEnrolledInCredential(userId, credentialId)`;
5. `pg_advisory_xact_lock(user, unit)` → attempt-count → **one-attempt limit**;
6. `gradeMcqAttemptOnServer(...)` — the **only** scorer; client score/passed are dropped
   by `normaliseSubmittedAnswers`;
7. `INSERT INTO assessment_attempts (… percentage, pass_mark, passed, credential_id …)`;
8. `markUnitProgress(... 'completed')` on pass.

Day 5 will call a **transaction-aware issuer at the end of step 8, inside the same
`tx`** — after the attempt and progress rows are authoritative. This is the smallest
correct server-side point and needs no new transaction abstraction.

---

## 7. Package scripts, test framework, PDF renderer

**Test framework:** there is **no** Jest/Vitest/Playwright. The repo uses plain Node
scripts — `tests/*.check.mjs` (pure logic) and `tests/integration/*.itest.mts` (run
under `tsx` with `--env-file=.env.local`, using the shared fixture builder
`tests/integration/harness.mts`, which creates isolated random-UUID fixtures and
removes them in `finally`). **Day 5 will add one `*.itest.mts` in this same style and
will not introduce a second test framework.**

Relevant scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `db:up`, `db:wait`,
`migrate`, `seed`/`seed:all`, `test:*`, `itest:*`, `olx:smoke`, `storage:smoke`, and the
aggregate **`verify:all`**.

**PDF renderer available? NO.** `package.json` dependencies are exactly:
`fast-xml-parser`, `next`, `pg`, `react`, `react-dom` (devDeps: eslint, typescript, tsx,
types). There is **no** `@react-pdf/renderer`, `pdfkit`, `puppeteer`, or `playwright`.

**Is adding a dependency explicitly permitted?** **No** — the Day 5 brief says *"Do not
add a new dependency without explicit repository permission or user approval"* and *"if
no renderer is already available and dependency permission is unclear, choose Option
C"*. No repository policy grants that permission. **Day 5 therefore takes PDF Option C**
(HTML verification page + account page + a clean generation seam; **no fake download
action**), recorded in `docs/ai-findings/day5_pdf_decision.md`. US-L-16 (PDF download)
will be marked **PARTIAL**, honestly.

---

## 8. Files that must NOT be touched

* `db/migrations/001_core_schema.sql`, `002_day3_enrolment_progress.sql`,
  `003_day4_assessment.sql` — historical migrations, never rewritten.
* `lib/player/grade.ts` — the authoritative Day 4 scorer; Day 5 must not change scoring.
* `lib/player/unitContent.ts`, `lib/player/getUnitForLearner.ts` — Day 4 authorization/answer-key safety.
* `lib/auth/*`, `lib/content/visibility.ts`, `lib/enrollments/*`, `lib/progress/*` — reused, not modified.
* `package-lock.json` — no dependency changes, so it stays byte-identical.
* Everything outside the Git root.

**The single Day-4 file Day 5 will edit is `lib/player/mcq.ts`**, and only to add the
post-persistence issuance call (steps 1–8 above stay byte-for-byte intact).

---

## 9. Proposed Day 5 files

**Schema**
* `db/migrations/004_day5_certificates.sql` *(new, additive)*

**Services**
* `lib/certificates/types.ts` *(new)*
* `lib/certificates/eligibility.ts` *(new)*
* `lib/certificates/issue.ts` *(new)*
* `lib/certificates/lookup.ts` *(new)*
* `lib/certificates/publicView.ts` *(new)*

**Routes / UI**
* `app/certificates/[certificateUuid]/page.tsx` *(new, public)*
* `app/account/certificates/page.tsx` *(new, authenticated)*
* `app/certificates/certificates.css` *(new)*

**Day 4 integration (one file, additive)**
* `lib/player/mcq.ts` *(edit: call the tx-aware issuer after progress update)*

**Tests**
* `tests/integration/certificates.itest.mts` *(new)*
* `package.json` *(edit: add `itest:certificates` and include it in `verify:all`)*

**Docs**
* `docs/ai-findings/day5_start_review.md` *(this file)*
* `docs/ai-findings/day5_certificate_rule.md`
* `docs/ai-findings/day5_pdf_decision.md`
* `docs/ai-findings/day5_completion_note.md`

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| Issuance failure corrupts a Day 4 attempt | Issuance is a plain `INSERT` in the same tx with no external I/O. PDF/storage is **not** in the tx (Option C — no renderer at all today). |
| Duplicate certificates under concurrency | **Partial unique index** `(user_id, node_id) WHERE status='issued'` — a DB constraint, not just an app check — plus `ON CONFLICT DO NOTHING` + re-`SELECT`. |
| Two competing scoring models | Day 5 never re-grades. It reads the authoritative `assessment_attempts` rows Day 4 wrote. See `day5_certificate_rule.md`. |
| PII leaking onto the public page | Public view model is built from an **allowlist of snapshot columns only**; `users` is never joined on the public path. |
| Malformed UUID → 500 from a Postgres `uuid` cast | UUID is regex-validated **before** any query; malformed → safe not-found. |
| Ambiguous `day4-player-mcq-olx-smoke` ref | All commands use `refs/tags/…`. |

**Blockers: none.**

---

## 11. Baseline commands — planned *and* actually run

Executed on the untouched reviewed base (`8d22db2`), before any Day 5 edit:

| # | Command | Result |
|---|---|---|
| 1 | `git status --short` | **PASS** — empty (clean) |
| 2 | `npm run db:up` + `npm run db:wait` | **PASS** — `bms-local-db` up; "Database is ready." (Docker Desktop had to be started first) |
| 3 | `npm run migrate` | **PASS** (exit 0) — 001/002/003 already applied; "Schema up to date." |
| 4 | `npm run seed:all` | **PASS** (exit 0) — seed + redirects + day3 + day4 |
| 5 | `npm run typecheck` | **PASS** (exit 0) |
| 6 | `npm run lint` | **PASS** (exit 0) |
| 7 | `npm run verify:all` | **PASS** (exit 0) — all Day 1–4 suites green, 0 FAIL lines |
| 8 | `npm run build` | **PASS** (exit 0) — "Compiled successfully" |
| 9 | `git status --short` (after) | **PASS** — still empty (`olx:smoke` regenerated its report identically) |

`verify:all` covers, and all passed: visibility, admin-guard, redirects, hierarchy,
enrolment, progress, storage, reading-sanitiser, youtube, olx-mapping, olx-parser, and
the integration suites — enrolment (35), progress (21), storage (33), action-boundary
(17), profile (10), migration-atomicity (16), player (20), **mcq (23)**, player-binding
(16), seed-day4 (15), OLX smoke, storage/static smoke (17).

**Environment note:** the project's Postgres is the Docker container on host port
**5433** (a native PostgreSQL 16 occupies 5432 and is *not* the project DB). Docker
Desktop was not running at gate time and was started; no data was reset.

**Baseline verdict: fully green.** Any failure appearing after Day 5 edits is therefore
a Day 5 regression, not a pre-existing one.
