# Day 3 Claude Remediation After Codex Review

## 1. Prior Verdict

**GO AFTER FIXES** (see `docs/ai-findings/day3_codex_review.md`, unchanged).

All work remains uncommitted on `day3-enrolment-progress-storage` at HEAD `b4ee73a`.
No commit / tag / push. Local PostgreSQL (Docker, `localhost:5433`,
`boostmyskills_local`) was started and used for real DB-backed verification —
the block that stopped the Codex pass is resolved.

## 2. Finding Resolution Matrix

| # | Sev | File(s) (original) | Resolution | Test proving it | Result |
|---|-----|--------------------|------------|-----------------|--------|
| P1 | High | `lib/enrollments/getEnrollments.ts:39-50` | `listUserEnrollments` now joins the shared `effective_visibility` (VISIBLE_CTE) so hidden/draft/deleted/ancestor-hidden enrolled targets are excluded from `/account/learning`. Rows are preserved in the DB; only disclosure is gated, in SQL. | `itest:enroll` (hidden/draft/deleted/ancestor-hidden after enrol, credential + programme) + live runtime proof | **FIXED** |
| P2 | — | `tests/*` were SQL mirrors | Added `tests/integration/*.itest.mts` run under **tsx** (`@/` alias resolved) that import & invoke the real production services. Old `.mjs` checks relabelled "SQL CONTRACT / REGRESSION (secondary)". | `npm run itest` (132 checks) | **FIXED** |
| P2 | — | `lib/storage/index.ts:15-18` | `resolveStorageProviderName()` fails closed: unset/blank/`local`→local, `s3`→s3, any other explicit value throws `StorageError('invalid_provider')`; no silent local fallback / no local instantiation. | `itest:storage` (`banana`→throws, no root created; `b2` rejected) | **FIXED** |
| P2 | — | Plan Day 3 `saveProfile` / US-L-06 | Implemented minimal **trusted** persistence `syncAuthenticatedUserProfile` into the existing `users` row (no editor). Editing UI explicitly deferred (see §4). | `itest:profile` (persist, idempotent, no-null-overwrite, role never written) | **FIXED (persist) + deferred (editor)** |
| P2 | — | `scripts/migrate.mjs:47-53` | Runner now owns the transaction via `scripts/migrateCore.mjs`: one BEGIN/COMMIT covers the normalized body + `schema_migrations` insert. A dollar-quote-aware normalizer strips only the outer BEGIN/COMMIT (001's plpgsql `$$ BEGIN…END $$` preserved) and rejects other top-level tx control. 001 unchanged. | `itest:migrate` (atomic success + **failure rollback** in isolated schema) | **FIXED** |
| P3 | Low | `lib/storage/localStorage.ts:60` | `getPublicUrl` now rejects non-`public/` keys (`StorageError('private_key')`). | `itest:storage` (private key rejected) | **FIXED** |
| P3 | Low | `lib/content/validators.ts` comment | Left as documented future-write foundation (no admin CRUD in Day 3). | `test:hierarchy` (pure production validators) | Acknowledged |

## 3. Production Test Architecture

- **Runner:** `tsx` (dev-only devDependency; lockfile updated). Command shape:
  `node --env-file=.env.local --import tsx tests/integration/<name>.itest.mts`.
  Files are `.mts` (ESM, so top-level `await` works). tsx resolves the project
  `@/*` tsconfig paths, so the tests import the **actual** production modules.
- **Real production modules imported & invoked:** `enrollUserInCredential`,
  `enrollUserInProgramme` (+ real `withTransaction`), `isUserEnrolledInCredential`,
  `listUserLearningProgress`, `markUnitProgress`, `getCredentialProgress`,
  `getProgrammeProgress`, `getNodeProgress`, `getStorageProvider`,
  `LocalStorageProvider`, `DbFileMetadataStore`, `S3StorageProvider`,
  `resolveStorageProviderName`, `performCredentialEnrolment`/`performProgrammeEnrolment`
  (action logic), `syncAuthenticatedUserProfile`, and the runner core
  `applyMigration`/`stripOuterTransaction`.
- **Action logic vs Next runtime:** the exported Next `"use server"` actions in
  `app/courses/[slug]/actions.ts` are thin wrappers over
  `lib/enrollments/enrolActions.ts`. Tests invoke the **production action logic**
  (injecting only the trusted auth resolver + revalidate hook). The encrypted
  Next runtime *click* is not automated (no browser runner installed) — see §7.
- **SQL contract checks retained:** `tests/enrollment.check.mjs`,
  `tests/progress.check.mjs` relabelled as secondary DB-invariant regression
  checks. `tests/hierarchy.check.mjs` and `tests/storage.check.mjs` import real
  pure production modules (validators / filePolicy).
- **Fixtures:** `tests/integration/harness.mts` builds an isolated
  project→credential→section→subsection→units + programme tree and two learners
  with fresh UUIDs; SQL is used ONLY to arrange/mutate visibility/inspect counts;
  `try/finally` deletes exactly what it created (no truncation, no seed deletion).
- **Why compilation/SQL mirrors are insufficient:** a green SQL mirror or a clean
  `tsc` says nothing about the TS service glue (visibility join, `withTransaction`
  usage, error mapping, provider selection, metadata persistence). The `.itest.mts`
  suites call the real functions and assert on real rows, so they would fail if
  that glue broke (e.g. they caught nothing until the P1 visibility join existed).

## 4. Profile Scope Decision

- **Source requirement:** `IMPLEMENTATION_PLAN_10_DAYS.md:316-321` lists
  `saveProfile` + "profile persist"; `DAILY_DEMO_CHECKLIST.md:75-81` says
  "Edit profile → save → reload → persists"; `SCOPE_TO_STORIES_TRACEABILITY.md:28`
  marks US-L-06 delivered on Day 3 via `users.profile`.
- **Conflict:** the checklist implies an editing UI, but the Day 3 brief
  explicitly excludes "full learner profile editing".
- **Decision (hybrid, per the remediation decision rule):** implement the minimal
  **trusted authenticated-user persistence** half now, and **defer the editing UI**.
  - Implemented: `lib/users/profile.ts` `syncAuthenticatedUserProfile(user)` — an
    idempotent upsert of the trusted `CurrentUser` display name into the existing
    `users` row. Called at the authenticated enrol/register server boundary
    (`enrolActions.ts`, best-effort). **No** `app/account/profile`, no form, no editor.
  - Security: input is the server-derived `CurrentUser`; **role column is never
    written** (no escalation, admin never downgraded); no id/role from FormData;
    existing values not overwritten with empty/null.
- **No profile editor was built.** The external plan/traceability files were **not**
  modified (read-only). Deferral of the editing UI is recorded here and in the
  completion note; the editor belongs with real Clerk auth / account UI on a later day.

## 5. Migration Atomicity

- **Transaction owner:** the **runner** (`scripts/migrateCore.mjs` `applyMigration`)
  — one `BEGIN` … normalized body … `INSERT schema_migrations` … `COMMIT` on the
  same checked-out client; `ROLLBACK` on any error; client released by the caller.
- **Historical compatibility:** 001 & 002 keep their outer `BEGIN`/`COMMIT`;
  `stripOuterTransaction` removes only the single leading BEGIN + trailing COMMIT
  using a dollar-quote/comment/string-aware statement splitter, so 001's
  `$$ BEGIN … END; $$` plpgsql body is preserved. Any other top-level
  transaction-control statement is rejected loudly. **001 is unmodified.**
- **Evidence (`itest:migrate`, isolated `mig_test_*` schema, real dev `public`
  untouched):** success → `demo_ok` table + plpgsql function + tracking row all
  present; deliberately failing migration → **throws, and `demo_bad` table AND its
  tracking row are both absent** (atomic rollback proven); tracking row present ⇒
  rerun skips. Real `npm run migrate` run twice = idempotent (001+002 "skip").

## 6. Verification Table

| Command | Result | Evidence |
|---|---|---|
| `npm run db:up` + health wait | PASS | `bms-local-db` healthy on `localhost:5433` (dev DB) |
| `npm run migrate` ×2 | PASS | 1st: 001+002 already applied; 2nd: "Nothing to migrate" (idempotent) |
| `npm run seed` / `seed:day3` ×2 / `seed:redirects` | PASS | day3 seed twice → still 1 subsection / 4 units (no dup rows/links) |
| `npm run test` (Day 1 visibility) | PASS | 13/13 |
| `npm run test:auth` / `test:redirects` | PASS | admin guard + redirect/open-redirect |
| `npm run test:hierarchy` / `test:storage` | PASS | pure production validators / filePolicy |
| `npm run test:enroll` / `test:progress` (SQL contract) | PASS | secondary DB-invariant checks |
| `npm run test:all` | PASS | all `.mjs` suites, exit 0 |
| `npm run itest:enroll` | PASS | **35** production checks (enrol, fan-out, rollback, summary visibility) |
| `npm run itest:progress` | PASS | **21** production checks (rollups, isolation, empty→0) |
| `npm run itest:storage` | PASS | **33** production checks (provider select, metadata, traversal, S3 seam) |
| `npm run itest:action` | PASS | **17** production checks (server-derived id, malicious id ignored, anon denied, error mapping, revalidate) |
| `npm run itest:profile` | PASS | **10** production checks (persist, idempotent, role never written) |
| `npm run itest:migrate` | PASS | **16** production checks (normalizer + atomic success/rollback) |
| `npm run itest` | PASS | 132 integration checks, exit 0 |
| `npm run typecheck` | PASS | exit 0 |
| `npm run lint` | PASS | 0 errors / 0 warnings |
| `npm run build` | PASS | all routes incl. `/account/learning`, `/programs/[slug]` |
| Live HTTP smoke (dev :3007) | PASS | see §7 |
| Actual Next runtime server-action *click* (enrol/register) | **MANUAL / BLOCKED (not automated)** | Next encrypts action refs; no browser runner installed. Production action LOGIC is PASS via `itest:action` (real rows created). Manual repro in completion note. |

No BLOCKED check is reported as PASS.

## 7. Manual / Runtime Evidence

Live dev server (`localhost:3007`), DB-backed:

- Routes 200: `/courses`, `/courses/[slug]`, `/programs`, `/programs/[slug]`, `/account/learning`.
- Auth: anon `/admin` → 307 `/forbidden`; learner `/admin` → 307; admin `/admin` → 200 ("BoostMySkills Admin").
- Redirect: `/terms` → 301 → `/tos`. Unsafe/open-redirect rejection covered by `test:redirects`.
- CTA states: anon credential → "Sign in to register"; learner (not enrolled) → "Register for free".
- **Write-path DB evidence:** with an active enrolment + 2/3 units complete arranged in the DB,
  `/account/learning` (learner) rendered the credential + **67%**. Enrolment row count = **1**
  (idempotency). After setting the credential to `draft`, `/account/learning` showed **0**
  occurrences of it — the **P1 fix is live in the Next runtime**. State restored + cleaned up.
- **Actual production enrol/register write** proven by `itest:action` (real action logic →
  real `enrollUserInCredential`/`enrollUserInProgramme` → real DB rows; repeat idempotent;
  malicious FormData `userId` ignored). The encrypted Next *click* itself is MANUAL/BLOCKED.

## 8. Remaining Risks

- Next server-action *click* is not automated (would need Playwright; not installed per brief).
  Mitigated by action-logic integration tests + live read-path proof.
- Profile **editing UI** deferred by design; only trusted persistence shipped.
- `tsx` adds 2 moderate (dev-only, transitive) advisories; not run in production; `audit fix --force` intentionally not run.
- Local storage still has no HTTP serving route (future seam); `getPublicUrl` now enforces public-only keys.
- Integration tests require the local DB running; they are separate from `test:all` so CI without a DB still runs pure checks.

## 9. Codex Re-review Request

Please specifically re-check:
- `lib/enrollments/getEnrollments.ts` (effective-visibility join) + `itest:enroll` summary cases.
- The production integration suites under `tests/integration/*.itest.mts` (do they truly call production code?).
- `lib/enrollments/enrolActions.ts` + `app/courses/[slug]/actions.ts` action boundary + `itest:action`.
- `lib/storage/index.ts` fail-closed selection + `lib/storage/localStorage.ts` `getPublicUrl` + `itest:storage`.
- `lib/users/profile.ts` + the profile scope decision (§4).
- `scripts/migrateCore.mjs` transaction ownership + `itest:migrate` rollback proof; confirm 001 unchanged.
- Fresh local-DB migrate/seed idempotency; Day 1 & Day 2 regressions.

Codex should not modify code during the first re-review pass.

## 10. Git State

- Branch: `day3-enrolment-progress-storage`
- HEAD: `b4ee73adad0b5828e2902ac1f3d3904d536cdfdb`
- Uncommitted: Day 3 implementation + remediation (modified + untracked); no commit, no tag, no push.
- `docs/ai-findings/day3_codex_review.md` unchanged.
