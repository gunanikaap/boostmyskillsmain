# Day 5 — Completion Note (Certificates & Public Verification)

> ## FINAL STATUS: Codex re-review returned **GO**
>
> **Day 5 received a final Codex GO after remediation of D5-CX-001 and D5-CX-002. The
> implementation, remediation, and review history are preserved in separate commits and
> review artifacts.**
>
> Review history — **both stages are recorded, neither is rewritten**:
>
> | Stage | Verdict | Artifact |
> |---|---|---|
> | First Codex review | **`GO AFTER FIXES`** | `day5_codex_review.md` |
> | Codex re-review (final) | **`GO`** | **`day5_codex_rereview.md`** |
>
> **§14** records the remediation; **§15** records the final review and local finalisation.
>
> **PDF remains Option C — the PDF user story (US-L-16) is still explicitly PARTIAL** (no
> renderer is available and no dependency permission exists), and **no fake PDF action
> exists**. Codex accepted this, and the other residual limitations, as **non-blocking**.
> The certificate record, automatic issuance, learner account page and public verification
> foundation ARE complete.
>
> **Nothing has been pushed.** The local annotated reviewed tag is
> **`day5-certificates-verification-reviewed`**.

---

## 1. Base and branch

| Item | Value |
|---|---|
| Git root | `D:\boostmyskillsmain\Application` |
| Package root | `D:\boostmyskillsmain\Application` (same) |
| **Authoritative base tag** | `day4-player-mcq-olx-smoke-reviewed` |
| **Base commit SHA (full)** | `8d22db265e28cd5d7a3381d78e6206ddd60593c5` |
| Branch | `day5-certificates-verification` (created from the reviewed tag) |
| Old **pre-fix** tag `day4-player-mcq-olx-smoke` (→ `261c40c1a3f3f9db44db065dd989477f62d68469`) | **NOT used.** Never checked out, branched from, merged or cherry-picked. |
| Final Day 4 verdict | **GO** — established by `docs/ai-findings/day4_codex_rereview.md` ("Verdict: GO") |
| Pushed? | **No.** |
| Tag created? | **No.** |

Because `day4-player-mcq-olx-smoke` is ambiguous (a branch *and* a tag pointing at
different commits), every Day 5 git command used fully-qualified `refs/tags/…`.

---

## 2. Changed files

**Schema (additive, new)**
* `db/migrations/004_day5_certificates.sql`

**Services (new)**
* `lib/certificates/types.ts` — domain types + the privacy contract
* `lib/certificates/eligibility.ts` — the single home of the rule
* `lib/certificates/issue.ts` — issuance (idempotent, concurrency-safe, tx-aware)
* `lib/certificates/lookup.ts` — uuid-safe lookup + learner-scoped listing
* `lib/certificates/publicView.ts` — the public allowlist boundary
* `lib/certificates/row.ts` — shared row mapper (one place to audit columns)
* `lib/certificates/verificationUrl.ts` — verification URL/path helper

**Routes / UI (new)**
* `app/certificates/[certificateUuid]/page.tsx` — public verification
* `app/account/certificates/page.tsx` — authenticated learner list
* `app/certificates/certificates.css` — scoped styles (no Day 1–4 class overridden)

**Day 4 integration (modified — the ONLY application file touched)**
* `lib/player/mcq.ts` — adds one import, one **optional** response field, and the
  issuance call **after** the attempt + progress writes. Day 4 steps 1–16 (auth,
  binding, attempt limit, grading, attempt insert, progress) are **byte-for-byte
  unchanged**.

**Tests**
* `tests/integration/certificates.itest.mts` *(new — 152 checks; **174** after the D5-CX-001 regression test was added, see §14)*
* `tests/integration/harness.mts` *(modified — 1 line, see §10)*
* `package.json` *(modified — adds `itest:certificates`, includes it in `verify:all`)*

**Config / docs**
* `.env.example` — adds the optional, **non-secret**, blank `NEXT_PUBLIC_SITE_URL`
* `docs/ai-findings/day5_start_review.md`, `day5_certificate_rule.md`,
  `day5_pdf_decision.md`, `day5_completion_note.md` *(this file)*

**Not touched:** migrations 001/002/003, `lib/player/grade.ts`, `lib/auth/*`,
`lib/content/visibility.ts`, `lib/enrollments/*`, `lib/progress/*`, and — importantly —
**`package-lock.json` (no new dependency was added).**

---

## 3. Migration `004_day5_certificates.sql`

Forward-only, additive, fully idempotent (`ADD COLUMN IF NOT EXISTS` / `CREATE … IF NOT
EXISTS` / guarded `DO` blocks). It reuses the **existing** Day 1 `certificates` table and
renames nothing. The table held **0 rows**, but a defensive backfill runs anyway.

Added: `project_id` (FK → content_nodes, **ON DELETE SET NULL**), `credential_title_snapshot`,
`credential_code_snapshot`, `project_name_snapshot`, `issuer_name_snapshot`,
`percentage_snapshot`, `pass_mark_snapshot`, `rule_snapshot` (jsonb),
`template_snapshot` (jsonb), `revocation_reason`, `pdf_file_id` (FK → files, SET NULL),
`external_badge_url`, `source_system`, `source_id`, `created_at`, `updated_at` + the
shared `set_updated_at` trigger.

Constraints/indexes:
* `certificates_status_check` — `status IN ('issued','revoked')` (matches the Day 1
  default `'issued'`; **no new enum type** was invented).
* **`certificates_one_active_per_user_node_uidx`** — `UNIQUE (user_id, node_id) WHERE
  status = 'issued'`. **This is the race-safety guarantee** (a DB constraint, not an app
  check). Revoked rows are excluded, so re-issue after revocation works.
* Indexes on `user_id`, `node_id`, `status`, `issued_at DESC`. (`verification_uuid` was
  already UNIQUE from 001.)

**Deletion/anonymisation — deliberately unchanged.** `certificates.user_id` and
`.node_id` are already `ON DELETE RESTRICT` (never `CASCADE`), so an issued certificate
**cannot** be destroyed by deleting a learner or credential — the delete is refused.
Both `users` and `content_nodes` carry `deleted_at`, i.e. the real model is **soft
delete**. With immutable snapshots (public verification never joins `users`),
verification survives anonymisation. **No `ON DELETE SET NULL` rewrite of the Day 1 FKs
was needed, so none was made.** Only the *new* `project_id` uses `SET NULL`.

---

## 4. The eligibility rule (full detail in `day5_certificate_rule.md`)

Eligible **only when all eight** hold:
1. active enrolment in the credential (`isUserEnrolledInCredential` — existing Day 3 service);
2. + 3. the credential **and every ancestor** are learner-visible (`isNodeEffectivelyVisible` — the existing `VISIBLE_CTE` authority; covers published + visible + not soft-deleted);
4. authoritative assessment data exists — the credential has ≥ 1 **required MCQ unit** and **every** one has a graded attempt;
5. the authoritative score ≥ the pass mark;
6. default pass mark **50 %** (reuses `DEFAULT_PASS_MARK` from `lib/player/types.ts`);
7. Day 4's one-attempt default is untouched;
8. no active certificate already exists (enforced by the DB partial unique index).

Failure reasons are returned as data, never thrown: `not_a_credential`, `not_visible`,
`not_enrolled`, `no_assessment_data`, `below_pass_mark`.

### Score / pass-mark derivation (no re-grading, no second scoring model)

**Required MCQ units** = effectively-visible `contains`-descendant units
(`getEligibleUnitIdsUnder`) whose metadata is `unit_type='mcq'` with ≥ 1 parsable
question (`readMcqContent`). Hidden/draft units can never be required.

**Score** — Day 5 **never re-grades**. It reads only the `assessment_attempts` rows Day 4's
server-side grader wrote:
1. best attempt per required unit = highest `percentage`, ties broken by highest
   `attempt_number` (`DISTINCT ON`);
2. **every** required unit must have one, else `no_assessment_data` (**fails closed**);
3. `credentialPercentage` = arithmetic **mean** of those best percentages (2 dp);
4. eligible when `credentialPercentage >= passMark`.

**Pass mark** — resolved server-side from the *credential's* metadata:
`metadata.certificate.pass_mark` → `metadata.pass_mark` → **`DEFAULT_PASS_MARK` (50)**.
A configured value is honoured only when finite and within 0…100 (same validation idiom
as Day 4's `readMcqContent`); anything else falls back to 50.

**Why a mean and not "every unit individually passed":** requiring both would create the
**second competing scoring model** the brief forbids (unit pass mark 70 + credential pass
mark 50 + a 60 % score would contradict itself). Day 5 makes **one** decision at the
credential level; Day 4's per-unit pass/fail still governs per-unit progress and is
untouched. With the MVP's single-MCQ credentials the two coincide. This trade-off is
documented and explicitly tested (multi-MCQ averaging asserted).

---

## 5. Automatic issuance — integration point

`lib/player/mcq.ts` → `submitMcqAttempt(...)`, **inside the existing `withTransaction`**,
as the new step 17 — after Day 4 has (1) validated learner + enrolment + route binding,
(2) graded the MCQ **server-side**, (3) persisted the assessment attempt, (4) updated
progress.

```ts
const issue = await issueCertificateIfEligible(userId, credentialId, tx); // same tx
```

* **Same transaction** — a certificate can never reference an assessment that rolled back,
  and vice versa. No new transaction abstraction was introduced.
* The issuer takes **only `(userId, credentialId)`** — there is no parameter through which
  a client score / `passed` / `completion` / `eligible` value could enter.
* It performs **no external I/O** (no PDF, no storage, no network — Day 5 is Option C), so
  a renderer/storage failure cannot corrupt assessment records. Record issuance is kept
  separate from any future PDF generation.
* Ineligibility and an already-held certificate are returned as **data, not exceptions**,
  so a failing learner's Day 4 flow is completely unaffected.
* **No fallback "Check eligibility" action was needed** — automatic integration is complete.
* The Day 4 response contract is preserved: an **optional** `certificate` field was added
  to the existing `{ ok: true, result }` shape. No existing consumer changed.

---

## 6. Idempotency & concurrency

* App level: an existing active certificate short-circuits to `alreadyIssued` and the
  existing row is returned.
* **DB level (the real guarantee):** the partial unique index. Insert is
  `ON CONFLICT (user_id, node_id) WHERE status='issued' DO NOTHING RETURNING *`; if the
  race is lost, `RETURNING` is empty, the issuer re-`SELECT`s and returns the **winner's**
  row. Callers always get a certificate — never a duplicate, never a throw.
* **Proven:** three concurrent `issueCertificateInTransaction` calls → exactly **one**
  active row, exactly one `issued:true`, and all three racers returned the *same*
  certificate id.

---

## 7. Public privacy model

The public view is built by an explicit **field allowlist** (`publicView.ts`) — a DB row is
never spread into it, so a future column cannot silently become public.

Public fields (11): `verificationUuid`, `valid`, `status`, `learnerName`,
`credentialTitle`, `credentialCode`, `issuerName`, `projectName`, `issuedAt`, `revokedAt`,
`externalBadgeUrl`.

**Never public** (asserted in tests **and** in the production HTTP smoke): email, username,
address, auth/Clerk id, internal DB ids (certificate/user/credential/project/file), raw DB
rows, private storage paths/signed URLs, `rule_snapshot`, the admin `revocation_reason` —
**and the learner's score/percentage** (a verifier needs authenticity, not the holder's
academic record).

Also: every value comes from an **immutable snapshot**, never a live `users` join — so
verification keeps working after anonymisation/soft-delete or after the credential is
unpublished. Malformed, unknown and missing uuids produce the **same** safe not-found (the
uuid is regex-validated *before* any DB call, so a malformed value never reaches Postgres'
`uuid` cast → no 500 and no existence oracle). An `external_badge_url` is only rendered
when it is an absolute `http(s)` URL (a stored `javascript:` value can never become a link).

---

## 8. Account authorization model (IDOR)

* Identity comes from the Day 2 auth adapter **server-side** (`getCurrentUser()`; local
  fallback in dev, Clerk in prod).
* `AccountCertificatesPage()` takes **no props** — it reads **no** `searchParams` and **no**
  route params, so there is no request field to tamper with.
* `listCertificatesForUser(user.id)` filters on the server-derived id **in SQL**; the page
  cannot widen it. Every lookup helper validates uuids and returns empty/null on malformed
  input.
* Unauthenticated → a sign-in prompt, and **no database read at all**.
* Verified: another learner's list returns `[]` and contains no reference to the owner's
  certificate.

---

## 9. PDF — Option C (US-L-16 **PARTIAL**)

No PDF renderer exists in the repo (deps are only `fast-xml-parser`, `next`, `pg`, `react`,
`react-dom`), and no explicit permission to add a dependency exists → **Option C**, per the
brief's own rule. Full reasoning in `day5_pdf_decision.md`.

* **No fake download action:** the account page renders **no** download link, **no** button
  (not even a disabled one), and **no** `.pdf` href — only inert text, *"PDF download: not
  available yet."* No HTML is ever served with a `.pdf` filename, and
  `getLearnerCertificateDownload()` was deliberately **not** shipped (a download API that
  cannot produce a PDF would be the same lie in another shape).
* **Clean seam left:** `pdf_file_id` (nullable FK → `files`) and `template_snapshot`, which
  freezes every field a PDF would print — so a future PDF is **regenerable from the
  snapshot alone**. Tests assert `pdfAvailable === false` and that no download affordance
  is rendered, so a fake action cannot reappear unnoticed.

**External badge / source metadata:** `external_badge_url`, `source_system`, `source_id`
exist, are **nullable, unpopulated and preservation-ready**. No badge/Parchment/Open Badges
integration or migration was built (correctly out of scope).

---

## 10. Days 1–4 regression results

**Baseline on the untouched reviewed base was fully green**, so any failure would have been
attributable to Day 5. Final state: **`verify:all` exits 0 with zero FAIL lines — 24 suites,
all PASSED.**

| Suite | Result |
|---|---|
| visibility / admin-guard / redirects / hierarchy / enrolment / progress / storage | PASS |
| reading-sanitiser / youtube / olx-mapping / olx-parser | PASS |
| enrolment (35), progress (21), storage (33), action-boundary (17), profile (10), migration-atomicity (16) | PASS |
| player (20), **mcq (23)**, player-binding (16), seed-day4 (15) | PASS |
| OLX smoke, storage/static smoke (17) | PASS |
| **certificates (152 → 174 after remediation, §14) — new** | **PASS** |

### The one compatibility fix (test harness only, 1 line)

Day 5 means a fixture learner who passes an MCQ now **earns a certificate**, and
`certificates` references `users`/`content_nodes` with `ON DELETE RESTRICT`. The shared
fixture `cleanup()` would therefore have been **refused** when deleting users — breaking
Day 4's `mcq.itest.mts`. Fixed by adding **one line** to `tests/integration/harness.mts`
that clears the fixture's certificates first (exactly the reason each MCQ test already
clears its own `assessment_attempts`). **No application behavior changed**, and Day 4's mcq
suite passes unmodified (23/23).

---

## 11. Validation — every command actually run

Results **as of the original implementation commit `afdbf5b`**. The post-remediation
reruns are in **§14** and supersede the `itest:certificates` count below.

| Command | Result | Notes |
|---|---|---|
| `git status --short` (gate) | **PASS** | clean before any edit |
| `npm run db:up` / `db:wait` | **PASS** | Docker Desktop was **not running** and was started; no data reset |
| `npm run migrate` | **PASS** (exit 0) | `004` applied; re-run → "Nothing to migrate" (**idempotent**) |
| `npm run seed:all` | **PASS** (exit 0) | |
| `npm run typecheck` | **PASS** (exit 0) | |
| `npm run lint` | **PASS** (exit 0) | |
| `npm run itest:certificates` | **PASS** — **152/152** | superseded: **174/174** after remediation (§14) |
| `npm run verify:all` | **PASS** (exit 0) | 24 suites, **0 FAIL lines** |
| `npm run build` | **PASS** (exit 0) | both new routes registered (ƒ dynamic) |
| `git diff --check` | ❌ **THIS WAS REPORTED AS PASS AND THAT WAS WRONG** | See the correction directly below. **Now passes** (§14). |
| `git status --short` (final) | **PASS** | only the intended Day 5 files |
| Secret/debug scan of the diff | **PASS** | no secrets, no `console.log`, no TODO/FIXME; `package-lock.json` untouched |

### Correction — `git diff --check` (D5-CX-002)

This is a correction of an inaccurate claim, recorded rather than quietly overwritten:

1. The original Day 5 handoff **claimed `git diff --check` passed.** That claim was
   **false**. The command I ran checked only the *unstaged working tree* (empty at that
   point, so it trivially exited 0); I never ran it across the Day 5 **commit range**.
2. The **first Codex review caught it (D5-CX-002)**:
   `git diff --check refs/tags/day4-player-mcq-olx-smoke-reviewed..HEAD` exited non-zero
   with `docs/ai-findings/day5_completion_note.md:23: trailing whitespace.`
3. The trailing whitespace on line 23 (a table row, `| Pushed? | **No.** | `) was
   **removed**. It was the only such line in the Day 5 diff.
4. The **post-fix rerun passes** — both the working-tree and the full commit-range forms
   now exit 0 (§14).

### Manual demo (dev server + a production server)

Issuance was driven through the **real** Day 4 service path (`enrollUserInCredential` →
`submitMcqAttempt`), then the routes were exercised over HTTP.

| # | Check | Result |
|---|---|---|
| 1–2 | `/courses` 200; local learner auth (`bms_local_user` cookie) | **PASS** |
| 3–5 | enrol in MC01; pass the authoritative MCQ (server graded 100 %) | **PASS** |
| 6 | **exactly one** certificate issued automatically | **PASS** |
| 7 | repeat submission → `attempt_limit_reached`, **active cert count still 1** (no duplicate) | **PASS** |
| 8 | `/account/certificates` → shows the credential, links to verification, honest PDF status, **no download action** | **PASS** |
| 9 | `/certificates/<uuid>` → "Certificate verified" | **PASS** |
| 10–12 | **logged out** (no cookie) → still verifies, shows learner name/title/uuid | **PASS** |
| 13 | privacy scan of the **production** page: no email, no user/credential/project/certificate id, no raw row, no rule snapshot, no score, no `pdf_file_id` | **PASS** |
| 14 | revoked → "no longer valid", still retained, **admin revocation note hidden**; restored → verifies again | **PASS** |
| 14 | unknown uuid / malformed uuid / SQL-shaped uuid → identical safe "Certificate not found", **no 500**, no learner-existence oracle | **PASS** |
| 15 | PDF — **not tested; not implemented** (Option C) | **N/A** |
| 16 | `/admin`: anonymous → 307 `/forbidden`, learner → 307 `/forbidden`, admin → 200. Day 4 one-attempt rule intact | **PASS** |

### Finding worth Codex's attention (investigated, **not** a Day 5 defect)

In **dev mode**, Next.js embeds server-IO instrumentation in the RSC flight payload —
including the *resolved value* of awaited server calls. On `/certificates/<uuid>` this
means the raw `certificates` row (with `user_id`, `node_id`, `project_id`, the certificate
id) appears in the dev HTML. I investigated rather than assumed:

* A **production build** (`next build` + `next start`) was fetched and scanned: **none** of
  those ids, columns, emails or snapshots are present. Production is clean.
* The **pre-existing Day 1 `/courses`** page exhibits the **same** dev-mode behavior
  (raw `id` / `node_type` in its dev payload), confirming this is a framework dev
  characteristic affecting the whole app, not something Day 5 introduced.
* Day 5's column allowlist already limits the blast radius even in dev: `rule_snapshot`,
  `revocation_reason` and `metadata` are **never selected**, so they never appear.

No production privacy control is affected. Flagged for transparency.

---

## 12. Known limitations / partial acceptance

1. **US-L-16 (PDF download) is PARTIAL** — Option C. No renderer, no dependency permission,
   and deliberately **no fake download action**. Seam + regeneration snapshot are in place.
2. **Reading/video units do not contribute to the certificate score.** Day 4 produces no
   graded result for them, so scoring them would mean inventing one. Only MCQ units count.
3. **Revocation has no admin UI.** The schema, service semantics and public "revoked" state
   are implemented and tested; revoking is currently a DB-level operation (an admin UI is
   out of Day 5 scope).
4. **Programme-level certificates are not built** (Day 5 targets Micro Credentials, per the
   brief); the existing architecture did not make them trivially free.
5. **External badge / Open Badges / Parchment** — metadata columns preserved and rendered
   safely if ever populated, but **no integration or migration** was built.
6. **Route-level tests** are not supported by the repo's test setup (no Playwright, and none
   was introduced). Route behavior is covered by testing the underlying loaders/services
   plus the documented manual HTTP smoke above (including a production-mode privacy scan).
7. The credential-level score is the **mean** of best MCQ percentages — see §4 for why, and
   the trade-off it deliberately avoids.

---

## 13. Suggested commands for Codex

```bash
cd D:/boostmyskillsmain/Application

# Confirm the base (note: 'day4-player-mcq-olx-smoke' is BOTH a branch and a tag —
# use fully-qualified refs).
git rev-parse refs/tags/day4-player-mcq-olx-smoke-reviewed^{commit}   # 8d22db2…
git log --oneline --decorate -3 day5-certificates-verification

# THE review diff — everything Day 5 changed, against the reviewed Day 4 base:
git diff refs/tags/day4-player-mcq-olx-smoke-reviewed..day5-certificates-verification
git diff --stat refs/tags/day4-player-mcq-olx-smoke-reviewed..day5-certificates-verification

# Prove no historical migration was rewritten and no dependency was added:
git diff refs/tags/day4-player-mcq-olx-smoke-reviewed..day5-certificates-verification \
  -- db/migrations/001_core_schema.sql db/migrations/002_day3_enrolment_progress.sql \
     db/migrations/003_day4_assessment.sql package-lock.json      # must be EMPTY

# The only Day 4 application file touched:
git diff refs/tags/day4-player-mcq-olx-smoke-reviewed..day5-certificates-verification -- lib/player/mcq.ts

# Reproduce validation:
npm run db:up && npm run db:wait
npm run migrate && npm run seed:all
npm run typecheck && npm run lint
npm run itest:certificates      # 174 checks (152 + the D5-CX-001 regression)
npm run verify:all              # all Days 1-5 suites
npm run build
```

High-risk areas worth the closest look are listed in the handoff: the same-transaction
issuance call in `lib/player/mcq.ts`, the partial-unique-index race handling in
`lib/certificates/issue.ts`, the public allowlist in `lib/certificates/publicView.ts`, and
the mean-based credential score in `lib/certificates/eligibility.ts`.

---

## 14. Remediation after the first Codex review (`GO AFTER FIXES`)

The first Codex review (archived verbatim in **`day5_codex_review.md`** — its
`GO AFTER FIXES` verdict is preserved, not rewritten) required two fixes. Both are done, on
one **separate** commit, *"Fix Day 5 certificate eligibility scoping"*. The implementation
commit `afdbf5b` was **not amended**, so the review and the response remain auditable.

### D5-CX-001 (P1) — certificate eligibility could count another credential's attempt

**Real bug, reproduced before fixing.** `content_links` only enforces
`UNIQUE (parent_id, child_id, relation)`, so one MCQ unit can legitimately sit beneath
several credentials. `getBestAttemptsPerUnit()` matched attempts on `(user_id, node_id)`
only — so a pass recorded under credential **A** made credential **B** eligible, and B
issued a certificate the learner had not earned.

**Fix — narrow, one function + its one caller** (`lib/certificates/eligibility.ts`):

* `getBestAttemptsPerUnit(userId, unitIds, db)` → `getBestAttemptsPerUnit(userId, **credentialId**, unitIds, db)`.
* The production query gained an exact credential predicate; placeholders renumbered:

```sql
SELECT DISTINCT ON (node_id) node_id, percentage, attempt_number
  FROM assessment_attempts
 WHERE user_id = $1
   AND credential_id = $2          -- ADDED (D5-CX-001)
   AND node_id = ANY($3::uuid[])   -- was $2
   AND percentage IS NOT NULL
 ORDER BY node_id, percentage DESC, attempt_number DESC
```

* `= $2` is an **exact match**, so a `NULL` or foreign `credential_id` never matches. There
  is deliberately **no fallback to unit-only matching**, and missing correctly-scoped data
  still **fails closed** as `no_assessment_data`.
* The **sole** caller (`evaluateCredentialCertificateEligibility`) passes the evaluation
  target and **the same `db` client** — so the transaction-aware issuer still sees the
  attempt Day 4 persisted inside the open transaction. No nested transaction; no fallback
  to the global pool.
* `credential_id` already exists on `assessment_attempts` (added by Day 4's migration 003
  and written on every insert by `lib/player/mcq.ts`), so **no migration change was needed
  or made**.

Unchanged on purpose: the mean-based aggregation rule, best-attempt selection, percentage
arithmetic, pass-mark precedence, visibility/enrolment checks, failure reasons, routes,
snapshots, revocation, PDF behaviour and the MCQ response contract.

### The regression test (proved to fail before the fix)

Added to `tests/integration/certificates.itest.mts` (production modules only — the
eligibility algorithm is never reimplemented in the test). Fixture:

```
project
  ├── credential A ── unit U            (U is 1 hop from A -> A is the NEAREST credential)
  └── credential B ── section B ── unit U   (U is 2 hops from B, still B's descendant)
```

A is made *strictly* nearest so Day 4's `getCredentialAncestorId` is deterministic and the
credential-A attempt can be written by the **real player path** (`submitMcqAttempt`). The
learner is enrolled in **both** A and B, so enrolment cannot mask the bug. The
credential-B-scoped attempt is arranged with direct SQL in Day 4's exact column shape,
because the player can only ever record an attempt against the *nearest* credential.

Assertions: the stored attempt is scoped to A and not B; **B is ineligible**
(`no_assessment_data`); **no certificate is issued for B**; **no active certificate row
exists for (learner, B)**; **A still works unchanged** (eligible, 100 %, certificate
auto-issued); an attempt with `credential_id IS NULL` does not count; **another learner's**
correctly-scoped B attempt does not count; and finally a **correctly scoped** B attempt
*does* make B eligible and issue exactly one certificate, leaving A's untouched.

**Ran against the pre-fix code first: FAILED — `9/174 certificate check(s) FAILED`**, with
`credential B is INELIGIBLE — A's attempt must not count for B (D5-CX-001)` among them.
After the fix: **all 174 pass.** The intentionally-failing state was never committed.

### D5-CX-002 (P2) — `git diff --check` / inaccurate validation claim

Trailing whitespace removed from `day5_completion_note.md:23` (the only such line in the
Day 5 diff). The validation table in **§11** now records the truth: the original handoff
wrongly claimed the command passed, Codex caught it, it was fixed, and the rerun passes.
The inaccurate claim is **corrected in place, not concealed**.

### Post-remediation results — every command actually run

| Command | Result |
|---|---|
| `npm.cmd run itest:certificates` (pre-fix, to prove the test bites) | **FAILED as intended** — 9/174 failed |
| `npm.cmd run itest:certificates` (post-fix) | **PASS** (exit 0) — **All 174 certificate checks PASSED** |
| `npm.cmd run typecheck` | **PASS** (exit 0) |
| `npm.cmd run lint` | **PASS** (exit 0) |
| `npm.cmd run verify:all` | **PASS** (exit 0) — 24 suites, **0 FAIL lines**; Day 4 mcq **23/23**, player **20/20** |
| `npm.cmd run build` | **PASS** (exit 0) |
| `git diff --check` (working tree) | **PASS** (exit 0) |
| `git diff --check refs/tags/day4-player-mcq-olx-smoke-reviewed..HEAD` | **PASS** (exit 0) — was exit 1 before D5-CX-002 |
| `git status --short` | **clean** |

The `.local-storage` `EPERM` that forced Codex to rerun `verify:all` elevated **did not
occur** in this environment; `verify:all` passed on the first, non-elevated run. Nothing
was truncated, reset or permission-changed to make any check pass.

Files changed by the remediation commit — **exactly four**:
`lib/certificates/eligibility.ts`, `tests/integration/certificates.itest.mts`,
`docs/ai-findings/day5_completion_note.md`, `docs/ai-findings/day5_codex_review.md` (new).
**No migration, no `package-lock.json`, no route, no MCQ integration, no PDF behaviour and
no unrelated service was touched.** No dependency was added. No tag was created and nothing
was pushed.

**Codex re-review was subsequently performed and returned `GO` — see §15.**

---

## 15. Final Codex re-review (`GO`) and local finalisation

### The verdict

Codex re-reviewed the remediation commit and returned **`GO`**, with **no new P0–P3
findings**. The re-review is archived verbatim at
**`docs/ai-findings/day5_codex_rereview.md`** (its closing line is
`FINAL CODEX RE-REVIEW VERDICT: GO`).

> **Day 5 received a final Codex GO after remediation of D5-CX-001 and D5-CX-002. The
> implementation, remediation, and review history are preserved in separate commits and
> review artifacts.**

The earlier `GO AFTER FIXES` verdict is **preserved unchanged** in `day5_codex_review.md`.
It was not rewritten to `GO`; both stages stand on the record.

### Commit / ref chain

| Item | Value |
|---|---|
| Authoritative base tag | `refs/tags/day4-player-mcq-olx-smoke-reviewed` |
| Peeled base SHA | `8d22db265e28cd5d7a3381d78e6206ddd60593c5` |
| Original Day 5 implementation commit | `afdbf5b34c9a3be12f974eb6980ceec33f5b33f9` |
| Remediation commit | `13f655ec78ec54f551e09f6b3ded50301f4bda7a` |
| Documentation finalisation commit | *this note + the GO re-review* (see below) |
| **Final reviewed tag** | **`day5-certificates-verification-reviewed`** (annotated, local only) |

The final reviewed tag is created from the **documentation finalisation commit containing
this completion note and the Codex GO re-review**.

**Why the `-reviewed` suffix:** `day5-certificates-verification` is already the **branch**
name. Tagging that same string would produce an ambiguous branch/tag ref — exactly the
Day 4 problem, where `day4-player-mcq-olx-smoke` exists as both a branch and a tag pointing
at *different* commits, so a bare `git rev-parse` silently resolves to the tag. The
distinct `-reviewed` suffix keeps the Day 5 tag unambiguous.

### Findings resolved

* **D5-CX-001 (P1) — RESOLVED.** Certificate eligibility now scopes assessment attempts by
  **user, credential AND unit** together. `getBestAttemptsPerUnit()` takes the target
  `credentialId` and the query carries an exact `credential_id = $2` predicate, so a NULL
  or foreign `credential_id` never matches and there is **no unit-only fallback**; missing
  correctly-scoped data fails closed. A shared-unit regression test (which **failed on the
  pre-fix code**) guards it.
* **D5-CX-002 (P2) — RESOLVED.** The trailing whitespace was removed and **both** diff
  checks were rerun and pass. §11 records the truth: the original handoff wrongly claimed
  `git diff --check` passed, Codex caught it, and the rerun now passes.

### Validation — who ran what

Codex ran these **independently during re-review** (results as reported in
`day5_codex_rereview.md`):

| Check | Result |
|---|---|
| `npm.cmd run itest:certificates` | **PASS** — `All 174 certificate checks PASSED.` |
| `npm.cmd run typecheck` | **PASS** (exit 0) |
| `npm.cmd run lint` | **PASS** (exit 0) |
| `npm.cmd run verify:all` (first, sandboxed) | **FAILED** — local **`EPERM` creating `.local-storage\__test__`** (environmental, not a code defect) |
| `npm.cmd run verify:all` (rerun, elevated) | **PASS** (exit 0) — incl. certificates **174**, player **20**, mcq **23**, storage/static smoke **17** |
| `npm.cmd run build` | **PASS** (exit 0) — Next.js production build completed |
| `git diff --check afdbf5b3..HEAD` | **PASS** (exit 0) |
| `git diff --check 8d22db26..HEAD` | **PASS** (exit 0) |
| `git status --short` | **clean** |

The sandboxed `verify:all` **EPERM** first-run failure is recorded deliberately and **not
concealed**: it is an environment/permission artifact of the storage smoke writing a
temporary local-storage fixture under the `D:` repo path, and it cleared on an elevated
rerun. No repository permissions were broadly altered.

Claude ran only these **during this documentation finalisation pass** (this pass changes
documentation only, so nothing else was rerun — and no other check is claimed as rerun):

| Check | Result |
|---|---|
| `npm.cmd run typecheck` | **PASS** (exit 0) |
| `npm.cmd run lint` | **PASS** (exit 0) |
| `git diff --check` | **PASS** (exit 0) |

`itest:certificates`, `verify:all` and `build` were **not** rerun in this pass; the results
above are Codex's from the re-review of the identical code.

### Finalisation guarantees

* **No application code, test, migration, package file or lockfile was changed** in this
  finalisation pass — it touches exactly two documentation files.
* **No dependency was added**; `package-lock.json` is unchanged.
* **Historical migrations are unchanged** (001/002/003); Day 5 added only `004`.
* **No tag existed** at the time of the Codex re-review; the reviewed tag is created only
  now, from the documentation commit.
* **Nothing has been pushed.** No remote ref was changed, and no deployment occurred.

### Residual limitations — accepted by Codex as non-blocking

1. **PDF remains Option C. US-L-16 is explicitly PARTIAL.** No renderer is available and no
   dependency permission exists. **No fake PDF action exists** — no download link, no
   button, no `.pdf` href. The `pdf_file_id` + `template_snapshot` seams remain for a
   future renderer.
2. **Programme-level certificates remain out of scope** (Day 5 targets Micro Credentials).
3. **No route-level Playwright/browser automation stack was introduced**, and none exists.
   Route behaviour is covered by service/loader tests plus source assertions and a manual
   HTTP smoke.
4. **Development-mode RSC payload privacy was not independently verified during
   re-review.** (Claude's earlier production-build scan found no leakage, and the same
   dev-mode instrumentation affects the pre-existing Day 1 catalogue page.)
5. Revocation has no admin UI; reading/video units do not contribute to the certificate
   score.

Codex recorded these as **non-blocking for the GO verdict**.
