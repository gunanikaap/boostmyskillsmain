# Day 3 Codex Re-review

## 1. Final Verdict

GO

The original P1/P2 findings are resolved in the production paths, and the evidence is not just Claude's reported check count. I inspected the repaired source, mapped the new TypeScript integration tests to the real modules they import, reran the full verification matrix against the local PostgreSQL database, and ran both production-build and development-runtime HTTP smokes. The Day 3 commit and tag are approved for the user to perform after reviewing this report; Codex did not commit or tag.

There are no P0/P1/P2 findings. I found only P3 cleanup items: a storage integration test awaits issue, a future S3/B2-stub hardening gap, and one documentation wording issue around profile "upsert".

## 2. Reviewed State

- Repository: `D:\boostmyskillsmain\Application`
- Parent/reference root: `D:\boostmyskillsmain`
- Branch: `day3-enrolment-progress-storage`
- HEAD: `b4ee73adad0b5828e2902ac1f3d3904d536cdfdb` (`b4ee73a`)
- Baseline used for comparison: `b4ee73a`
- Initial git status: uncommitted Day 3 work; no merge/rebase/cherry-pick/conflict in progress.
- Initial modified/untracked count: 9 tracked modified files plus 41 untracked file-level paths, 50 total before this review document.
- Current Day 3 tag status at review time: no `*day3*` tag present.
- Migration 001: unchanged relative to `b4ee73a`.
- Prior Codex review: present at `docs/ai-findings/day3_codex_review.md` and not modified.
- Claude remediation docs: present and reviewed.
- Local DB identity: Docker container `bms-local-db`, host `localhost`, port `5433`, database `boostmyskills_local`; credentials were not printed.
- Unrelated changes: none identified inside the Application worktree; all changed/untracked source/test/doc/script files map to Day 3 or the prior review trail.
- Generated artifacts: no untracked `.next`, logs, dumps, storage objects, or temporary fixture files observed in git status. `.local-storage` is gitignored and was empty/absent after tests.

## 3. Original Finding Resolution Matrix

| Original severity | Finding | Production fix | Production test | Rerun result | Status |
| --- | --- | --- | --- | --- | --- |
| P1 | Learner summary disclosed hidden enrolled content | `lib/enrollments/getEnrollments.ts` now joins shared `VISIBLE_CTE` effective visibility before `lib/progress/learningSummary.ts` builds cards. Filtering is server-side SQL, not React-only. | `tests/integration/enrollment.itest.mts` imports `listUserLearningProgress`, mutates visibility after enrollment, and checks hidden/draft/deleted/ancestor-hidden exclusion plus learner isolation. | `npm.cmd run itest:enroll`, exit 0, 35 checks. | RESOLVED |
| P2 | Day 3 tests were SQL mirrors, not production-module tests | Added `tests/integration/*.itest.mts` under `tsx`; package script `itest` runs all six sequentially with `&&`. Tests import production modules and use SQL for fixtures/inspection/cleanup. | Six `.itest.mts` suites for enrollment, progress, storage, action logic, profile, migration. | Individual suites and aggregate `npm.cmd run itest`, exit 0, 132 total checks. | RESOLVED |
| P2 | Invalid storage provider silently fell back to local | `lib/storage/index.ts` resolves unset/blank/local to local, `s3` to S3 seam, and any other explicit value throws `StorageError('invalid_provider')`. | `tests/integration/storage.itest.mts` imports real factory and checks `banana` throws without creating a local root; `b2` fuzzy value rejected. | `npm.cmd run itest:storage`, exit 0, 33 checks. | RESOLVED |
| P2 | Day 3 profile persistence missing/unreconciled | `lib/users/profile.ts` implements minimal trusted existing-row display-name sync called from enrollment action logic; no profile editor added. | `tests/integration/profile.itest.mts` imports real `syncAuthenticatedUserProfile` and checks persistence, idempotency, no empty/null overwrite, role preservation, unknown-user safe null. | `npm.cmd run itest:profile`, exit 0, 10 checks. | RESOLVED for narrowed Day 3 scope |
| P2 | Migration tracking not atomic because runner and SQL both controlled transactions | `scripts/migrateCore.mjs` owns one transaction per migration and normalizes historical outer `BEGIN`/`COMMIT`; `scripts/migrate.mjs` inserts tracking row inside the same transaction. | `tests/integration/migrate.itest.mts` imports real helper, uses isolated `mig_test_*` schema, proves success+tracking and failure rollback with no tracking row. | `npm.cmd run itest:migrate`, exit 0, 16 checks; two `npm.cmd run migrate` reruns skipped cleanly. | RESOLVED |
| P3 | Local storage public URL API could be misused for private keys | `lib/storage/localStorage.ts` rejects non-`public/` keys with `StorageError('private_key')`; private metadata has null public URL. | `tests/integration/storage.itest.mts` writes a private PDF through the real local provider and checks public URL denial and signed-read behavior. | `npm.cmd run itest:storage`, exit 0, 33 checks. | RESOLVED for active local provider; see P3 future S3 seam note |

## 4. Production-Test Authenticity Matrix

| Area | Test file | Production module imported | Production function called | Real DB used | Fixture SQL only | Server action logic used | Actual Next browser action used | Result | Confidence | Remaining gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Credential enrollment | `tests/integration/enrollment.itest.mts` | `lib/enrollments/enrollInCredential.ts` | `enrollUserInCredential` | Yes | Yes | No | No | PASS | High | Browser submit separate |
| Credential idempotency | Same | Same | `enrollUserInCredential`, `isUserEnrolledInCredential` | Yes | Yes | No | No | PASS | High | None |
| Visibility denial | Same | `lib/content/visibility.ts`, enrollment services | Real visibility helpers via services | Yes | Yes | No | No | PASS | High | Ancestor draft/deleted not every permutation, but shared CTE covers deleted/draft and tests current target plus ancestor-hidden |
| Programme fan-out | Same | `lib/enrollments/enrollInProgramme.ts` | `enrollUserInProgramme` | Yes | Yes | No | No | PASS | High | Duplicate link de-dupe not a dedicated integration case; production query uses `DISTINCT` |
| Fan-out rollback | Same | `lib/db/tx.ts`, programme service | Real `withTransaction` via injectable runner wrapper around it | Yes | Yes | No | No | PASS | High | Injection is test-only but still exercises production transaction helper |
| Progress update | `tests/integration/progress.itest.mts` | `lib/progress/progress.ts` | `markUnitProgress` | Yes | Yes | No | No | PASS | High | None |
| Credential rollup | Same | Same | `getCredentialProgress` / `getNodeProgress` | Yes | Yes | No | No | PASS | High | None |
| Programme rollup | Same | Same | `getProgrammeProgress` | Yes | Yes | No | No | PASS | High | Duplicate programme link no dedicated test; code dedupes Set |
| Learning summary | `tests/integration/enrollment.itest.mts` | `lib/progress/learningSummary.ts` | `listUserLearningProgress` | Yes | Yes | No | No | PASS | High | Actual UI display smoke is read-only; service test proves filtering |
| Storage provider selection | `tests/integration/storage.itest.mts` | `lib/storage/index.ts` | `getStorageProvider`, `resolveStorageProviderName` | No DB for selector | Env only | No | No | PASS | High | Cached-provider behavior after first valid call is not a runtime concern because env is fixed at process start |
| Storage object write | Same | `lib/storage/localStorage.ts` | `LocalStorageProvider.putObject` | Yes for metadata | Temp dir | No | No | PASS | High | S3 object write remains later-day stub |
| Storage metadata | Same | `lib/storage/fileMetadata.ts` | `DbFileMetadataStore` through provider | Yes | Inspect/cleanup only | No | No | PASS | High | None |
| Private URL denial | Same | `lib/storage/localStorage.ts` | `getPublicUrl`, `getSignedReadUrl` | Yes for metadata | Temp dir | No | No | PASS | High for local | S3 configured stub should be hardened later |
| Profile persistence | `tests/integration/profile.itest.mts` | `lib/users/profile.ts` | `syncAuthenticatedUserProfile` | Yes | Isolated users | Indirect via action test | No | PASS | High for narrowed scope | Not an insert-on-missing-user upsert |
| Migration success | `tests/integration/migrate.itest.mts` | `scripts/migrateCore.mjs` | `stripOuterTransaction`, `applyMigration` | Yes | Isolated schema | No | No | PASS | High | No concurrent runner test |
| Migration rollback | Same | Same | `applyMigration` with failing migration | Yes | Isolated schema | No | No | PASS | High | No concurrent runner test |
| Action boundary | `tests/integration/action.itest.mts` plus source inspection | `lib/enrollments/enrolActions.ts`, `app/courses/[slug]/actions.ts` | `performCredentialEnrolment`, `performProgrammeEnrolment` | Yes | Isolated fixtures | Yes | No | PASS | High for logic/wiring | Encrypted browser click manual |

The old `.mjs` enrollment/progress/storage checks remain useful SQL/policy regression checks only. They are no longer treated as production-service proof.

## 5. Learning-Summary Visibility Review

Production path:

- `app/account/learning/page.tsx` gets the server-derived current user and calls `listUserLearningProgress(user.id)`.
- `lib/progress/learningSummary.ts` calls `listUserEnrollments(userId, 'credential')` and `listUserEnrollments(userId, 'programme')`, then real progress rollups.
- `lib/enrollments/getEnrollments.ts` uses the shared `VISIBLE_CTE` from `lib/content/visibility.ts` and joins `effective_visibility` for the enrolled node.

Target and ancestor behavior:

| Scenario | Credential card | Programme card | Progress contribution | Evidence |
| --- | --- | --- | --- | --- |
| Visible target | Appears | Appears | Included | `itest:enroll` visible summary checks |
| Target hidden after enrollment | Excluded | Programme stays only if programme itself visible | Hidden credential excluded | `itest:enroll` hidden-after-enrol checks |
| Target draft after enrollment | Excluded | N/A in summary test | Excluded by shared CTE | `itest:enroll` draft-after-enrol target check plus visibility CTE source |
| Target soft-deleted after enrollment | Excluded | N/A in summary test | Excluded by shared CTE | `itest:enroll` soft-deleted-after-enrol check |
| Ancestor hidden | Credential and programme excluded | Programme excluded | Eligible units become 0 | `itest:enroll` ancestor-hidden summary checks; `itest:progress` ancestor-hidden rollup check |
| Ancestor draft/deleted | Excluded by same CTE predicate | Excluded by same CTE predicate | Excluded by same CTE predicate | Source inspection: recursive ancestry validates every ancestor's `publication_status`, `visibility`, and `deleted_at` |
| Another learner | Excluded | Excluded | No read/write leakage | `itest:enroll` and `itest:progress` isolation checks |

The recursion direction is correct: it starts each node as its own ancestor and walks `contains` links from child to parent. It validates self and every structural ancestor. Filtering is parameterized SQL using `$1`/`$2`, not client-side filtering. Historical enrollment rows remain in the database; only disclosure is gated.

## 6. Server-Action Boundary Review

Runtime chain verified:

`app/courses/[slug]/actions.ts` (`"use server"`) -> `lib/enrollments/enrolActions.ts` -> server-derived `getCurrentUser()` -> real slug resolver -> real enrollment service -> safe redirect token -> `revalidatePath` for detail route and `/account/learning` -> `redirect()`.

Findings from inspection and tests:

- The exported wrappers are real server actions and only bind Next's `redirect` and `revalidatePath`.
- The tested logic is the production action logic; dependency injection is not browser-controlled.
- `FormData.userId` is ignored. The action uses the authenticated user from the Day 2 adapter.
- Anonymous users redirect to `/local-auth` before service calls.
- Unknown slug/service errors map to `?enrol=error`; raw SQL errors and stacks are not returned.
- Revalidation paths are derived from known route base plus resolved slug, not arbitrary client input.
- Repeated submission is safe because enrollment upserts rely on database uniqueness.
- Local auth is disabled in production mode by `lib/auth/localAuth.ts`; dev-mode admin/learner behavior was also smoke-tested.

Classification:

- Production action logic: PASS, `itest:action`, 17 checks.
- Exported Next action wiring: PASS by source inspection and `next build`.
- Actual encrypted browser click: MANUAL/BLOCKED. No browser/e2e runner is present, and I did not install one.

## 7. Storage Review

Provider selection:

- Unset/blank/local select local.
- `s3` selects the S3-compatible seam.
- Invalid values such as `banana` throw `StorageError('invalid_provider')` and do not create a local root.
- Matching is trimmed/lowercased but not fuzzy; `b2` is rejected.
- The provider cache does not invalidate when env changes after first successful construction, but runtime env is fixed at process start. The integration test checks invalid provider before any valid cached provider exists.

Local storage safety:

- Object keys are generated from policy/file class plus UUID and sanitized basename; raw filename is not used verbatim.
- Upload policy validates file class, content type, size, empty body.
- `resolveObjectPath` canonicalizes root and target and enforces containment.
- Unsafe keys reject `..`, absolute paths, backslashes, drive-letter/scheme prefixes, NUL/control chars, and sibling-prefix escapes.
- `deleteObject` uses the same containment path.
- Local public URL rejects non-`public/` keys with `StorageError('private_key')`.
- Private file metadata stores `publicUrl = null`; signed-read is clearly a dev pseudo signed URL, not a public URL.

Metadata:

- Real `files` table is used through `DbFileMetadataStore`.
- Integration test writes, retrieves, directly confirms the row, soft-deletes via provider deletion, then deletes test-created ids in `finally`.
- The existing schema has no unique constraint on `files.storage_key`; current generated UUID keys make collision impractical, but a unique constraint can be considered later.

S3/B2 seam:

- Unconfigured S3 seam fails clearly with `StorageError('not_configured')` for write and signed-read tests.
- The real B2/S3 implementation is later scope. See P3 finding: configured stub `getPublicUrl` should also reject private/non-public keys before real B2 use.

Cleanup:

- No repo storage objects remained.
- No `bms-storage-*` temp directories remained under the OS temp directory.
- No test file rows remained from integration cleanup.

## 8. Profile Persistence Review

Scope confirmed:

- This is minimal trusted authenticated-user persistence, not a profile editor.
- No full profile editing route/form was added.
- Production Clerk implementation remains a stub; no Production Clerk data path was introduced.

Security and correctness:

- Identity comes from the server-side `CurrentUser`, not learner FormData.
- Production call site: enrollment action best-effort calls `syncAuthenticatedUserProfile(user)` before enrollment.
- `syncAuthenticatedUserProfile` writes only `display_name`, never `role`, `email`, or `id`.
- Empty/blank/null display names do not overwrite a valid existing value.
- Existing admin role is preserved; learner cannot escalate through this function.
- Unknown user returns null safely.
- Repeated sync on an existing user is idempotent and creates no duplicates.

Important scope distinction:

- The implementation is update-only against an existing `users.id`; it is not an insert-on-missing-user upsert. That is acceptable for the Day 2 local-auth representation where authenticated users are database users. Documentation should avoid calling it an upsert unless an insert path is added later.

## 9. Migration Atomicity Review

Transaction owner:

- `scripts/migrate.mjs` creates/reads `schema_migrations`, then uses `applyMigration` for each unapplied file.
- `scripts/migrateCore.mjs` checks out one connected client and the runner owns the transaction for migration SQL plus the tracking-row insert.
- Historical migration outer `BEGIN`/`COMMIT` wrappers are normalized instead of editing migration 001.

Normalizer review:

- Splits statements while respecting line comments, block comments, single quotes, and dollar-quoted strings.
- Removes only one leading standalone `BEGIN`/`START TRANSACTION` and one trailing standalone `COMMIT`.
- Rejects other top-level transaction control.
- Preserves `$$ BEGIN ... END; $$` PL/pgSQL function bodies in migration 001.

Verification:

- `npm.cmd run migrate` twice skipped `001_core_schema.sql` and `002_day3_enrolment_progress.sql` as already applied.
- `itest:migrate` created an isolated `mig_test_*` schema, set `search_path`, created an isolated `schema_migrations`, applied a successful migration and tracking row, then applied a failing migration after a schema change and proved both schema object and tracking row rolled back.
- Cleanup dropped the isolated schema in `finally`; residual check found zero `mig_test_%` schemas.

Residual gap: no concurrent migration runner test, but the schema_migrations primary key and single-client transaction behavior are acceptable for this local Day 3 scope.

## 10. Database Verification

Local DB status:

- Docker status after elevated inspection: `bms-local-db` was up and healthy, mapping host port `5433` to container `5432`.
- Sanitized environment inspection: protocol `postgres:`, host `localhost`, port `5433`, database `boostmyskills_local`, `AUTH_PROVIDER=local`, no full URL printed.
- `npm.cmd run db:wait`: PASS.

Migrations and seeds:

- `npm.cmd run migrate`: PASS, both migrations skipped as already applied.
- `npm.cmd run migrate` second run: PASS, idempotent skip.
- Base seed: NOT RUN by safety. `db/seeds/day1_seed.sql` truncates core tables, and the review brief prohibited truncating/resetting the normal development database.
- `npm.cmd run seed:redirects`: PASS, two redirect rows.
- `npm.cmd run seed:day3`: PASS, reported subsection 1 and units 4.
- `npm.cmd run seed:day3` second run: PASS, same counts, proving no duplicate Day 3 structural nodes.

Residual checks after tests:

- Fixture users with `it-*` email: 0.
- Fixture content nodes with `it-*` slug: 0.
- Fixture progress rows linked to `it-*` users: 0.
- Fixture enrollment rows linked to `it-*` users: 0.
- `mig_test_%` schemas: 0.
- Tracked migration rows for Day 1 and Day 3: 2.
- OS temp `bms-storage-*` directories: none.
- Repo `.local-storage` recursive listing: empty/absent.

## 11. Day 1 and Day 2 Regression Review

Day 1 evidence:

- PostgreSQL connectivity: `npm.cmd run db:wait` PASS.
- Migration flow: two `npm.cmd run migrate` runs PASS.
- Seed flow: destructive base seed intentionally not run; existing seeded data was validated by tests and route smokes. Additive Day 3 seed PASS twice.
- `/courses`, `/courses/[slug]`, `/programs`, `/programs/[slug]`: production-build HTTP smoke returned 200 and expected content.
- Published-only, draft/hidden exclusion, ancestor visibility: `npm.cmd run test` PASS; 13 visibility checks.
- Draft unit not included in learner rollups: `test:progress` and `itest:progress` PASS.

Day 2 evidence:

- Auth adapter and DB role guard: `npm.cmd run test:auth` PASS.
- Local-auth production safety: `next start` admin cookie still redirected to `/forbidden` because local auth is disabled in production mode.
- Dev local-auth smoke: anonymous `/admin` 307 `/forbidden`; learner `/admin` 307 `/forbidden`; admin `/admin` 200 with admin page.
- Redirect resolver: `npm.cmd run test:redirects` PASS; `/terms` route returned 301 to `/tos` in both production-build and dev smokes.
- Unsafe/open redirect rejection: covered by `test:redirects` fabricated-row and DB checks.

Changed shared files were reviewed: `SiteHeader`, `ProgramCard`, `globals.css`, `.env.example`, `.gitignore`, package files, and migration runner changes. No Day 1/Day 2 blocking regression found.

## 12. Verification Results

| Command | Result | Exit code | Checks reported | Evidence | Blocker |
| --- | --- | --- | --- | --- | --- |
| `docker ps --format ...` | PASS after elevation | 0 | N/A | `bms-local-db` up healthy on 5433 | None |
| sanitized `node --env-file=.env.local` env check | PASS | 0 | N/A | local host/port/database only; no secret printed | None |
| `npm.cmd run db:wait` | PASS | 0 | N/A | Database ready | None |
| `npm.cmd run migrate` | PASS | 0 | N/A | 001/002 skipped, schema up to date | None |
| `npm.cmd run migrate` second run | PASS | 0 | N/A | Same idempotent skip | None |
| `npm.cmd run seed` | NOT RUN | N/A | N/A | Day 1 seed truncates core tables; safety brief forbids normal DB reset | None |
| `npm.cmd run seed:redirects` | PASS | 0 | 2 rows | `/terms -> /tos`, legacy course redirect | None |
| `npm.cmd run seed:day3` | PASS | 0 | 1 subsection, 4 units | Additive Day 3 seed | None |
| `npm.cmd run seed:day3` second run | PASS | 0 | 1 subsection, 4 units | Idempotent repeat | None |
| `npm.cmd run test` | PASS | 0 | 13 | Day 1 visibility checks | None |
| `npm.cmd run test:auth` | PASS | 0 | 9 | Admin guard checks | None |
| `npm.cmd run test:redirects` | PASS | 0 | Not numbered | Redirect resolver and unsafe target checks | None |
| `npm.cmd run test:hierarchy` | PASS | 0 | 21 | Hierarchy validator checks | None |
| `npm.cmd run test:enroll` | PASS | 0 | 19 | SQL contract enrollment checks | None |
| `npm.cmd run test:progress` | PASS | 0 | 16 | SQL contract progress checks | None |
| `npm.cmd run test:storage` | PASS after elevation | 0 | 24 | Local storage policy/filesystem check | None |
| `npm.cmd run test:all` | PASS after elevation | 0 | Aggregate | All script checks including storage | None |
| `npm.cmd run itest:enroll` | PASS | 0 | 35 | Production enrollment/summary integration | None |
| `npm.cmd run itest:progress` | PASS | 0 | 21 | Production progress integration | None |
| `npm.cmd run itest:storage` | PASS | 0 | 33 | Production storage integration | None |
| `npm.cmd run itest:action` | PASS | 0 | 17 | Production action-logic integration | None |
| `npm.cmd run itest:profile` | PASS | 0 | 10 | Production profile sync integration | None |
| `npm.cmd run itest:migrate` | PASS | 0 | 16 | Production migration-core integration | None |
| `npm.cmd run itest` | PASS | 0 | 132 | 35 + 21 + 33 + 17 + 10 + 16 | None |
| `npm.cmd run typecheck` | PASS | 0 | N/A | `tsc --noEmit` clean | None |
| `npm.cmd run lint` | PASS | 0 | N/A | ESLint clean | None |
| `npm.cmd run build` | PASS after elevation | 0 | N/A | Next 15 production build complete | None |
| `git diff --check` | PASS | 0 | N/A | Only line-ending warnings; no whitespace errors | None |
| Production `next start` smokes on port 3013 | PASS | 0 | N/A | Public pages 200; admin fail-closed; `/terms` 301 | None |
| Development `next dev` smokes on port 3014 | PASS | 0 | N/A | Admin role split and `/account/learning` route verified | None |
| Residual DB/temp checks | PASS | 0 | N/A | 0 fixture rows/schemas/temp dirs | None |
| Secret-pattern scan excluding env/lock/generated files | PASS | 1 | 0 matches | `rg` returned no matches | None |

`npm.cmd run test:storage`, `test:all`, `build`, and app servers needed elevated filesystem/process access because this repository path is outside the session writable root and those commands write build/storage/runtime artifacts. The initial sandbox denial on `test:storage` was therefore expected; the exact command passed when rerun with permission.

## 13. Findings

### P0

None.

### P1

None.

### P2

None.

### P3

#### P3 - Await async storage integration assertions

- File: `tests/integration/storage.itest.mts:69`, `tests/integration/storage.itest.mts:107`, `tests/integration/storage.itest.mts:134`
- Evidence: these lines call async `checkThrows(...)` without `await`; the suite output shows those PASS lines drift into later sections.
- Impact: current run still executed the checks and failed correctly if they rejected unexpectedly because later awaits kept the event loop alive, but this is fragile test hygiene.
- Reproduction/source reasoning: `checkThrows` returns a `Promise<void>` from `tests/integration/harness.mts:20`; unawaited calls can finish after nearby section output or, after future refactors, after summary.
- Minimal fix: add `await` before the three calls.
- Regression test required: rerun `npm.cmd run itest:storage` and confirm output ordering/count remains 33.

#### P3 - Configured S3 stub public URL path should enforce the same public-key guard before real B2 work

- File: `lib/storage/s3Storage.ts:59`
- Evidence: `S3StorageProvider.getPublicUrl(key)` returns an endpoint/bucket/key URL whenever B2 env config is present; unlike `LocalStorageProvider.getPublicUrl`, it does not reject non-`public/` keys.
- Impact: not a Day 3 blocker because S3/B2 object writes are an explicit later-day stub and the active/default local provider enforces private URL denial. Before real B2 is enabled, this should be hardened to avoid repeating the prior private-key public URL issue.
- Reproduction/source reasoning: instantiate `new S3StorageProvider(fakeConfig)` and call `getPublicUrl('private/reading_pdf/x.pdf')`; it returns a URL instead of `StorageError('private_key')`.
- Minimal fix: share `assertSafeKey` and the `public/` prefix guard in the S3 provider, or make `getPublicUrl` throw `not_configured` until the real implementation lands.
- Regression test required: add a configured-S3 seam test asserting private keys are rejected and public keys are accepted only when intentionally public.

#### P3 - Remediation documentation uses "upsert" for an update-only profile sync

- File: `docs/ai-findings/day3_claude_remediation_after_codex.md:68`
- Evidence: the doc says profile sync is an "idempotent upsert"; production code in `lib/users/profile.ts:34` is an `UPDATE users ... WHERE id = $1 ... RETURNING`, and the integration test explicitly expects unknown users to return null.
- Impact: no production bug for Day 3 local-auth scope, but the wording can mislead later work into assuming missing auth users are inserted.
- Reproduction/source reasoning: call `syncAuthenticatedUserProfile` with a random UUID; `itest:profile` verifies it returns null rather than inserting.
- Minimal fix: change documentation wording to "idempotent existing-row sync" or implement a real insert-on-missing-user upsert when Clerk mapping exists.
- Regression test required: preserve the current unknown-user-null assertion, or replace it with a true insert-on-conflict test if the product decision changes.

## 14. Remaining Manual Evidence

The actual browser click through Next's encrypted server-action reference remains MANUAL/BLOCKED. There is no existing browser/e2e runner in package scripts, and I did not install one during review.

This does not block GO because:

- The exported server action wrappers are real `"use server"` functions and were source-inspected.
- The wrappers call the exact tested production action logic.
- The action logic uses server-derived identity, real production enrollment services, real DB writes, safe error mapping, and route revalidation.
- The service write paths and idempotency are separately tested against PostgreSQL.
- `next build` compiled the wrappers successfully.
- The limitation is documented as manual/blocked, not PASS.

## 15. Required Fixes Before Commit

None.

The P3 items above are non-blocking cleanup/future-hardening items and do not need to delay the Day 3 commit/tag.

## 16. Commit and Tag Recommendation

Approved after the user reviews this report.

Commit:

`Day 3 enrolment progress and storage foundation`

Tag:

`day3-enrolment-progress-storage`

Codex did not perform the commit, tag, push, stage, stash, reset, clean, or branch switch.

## 17. Final Git State

- Branch: `day3-enrolment-progress-storage`
- HEAD: `b4ee73adad0b5828e2902ac1f3d3904d536cdfdb`
- Final git status: expected to be the same Day 3 uncommitted implementation state plus this new untracked review file, `docs/ai-findings/day3_codex_rereview.md`.
- Review document: this file is the only Codex-created repository file in this session.
- Implementation/config/test/schema edits by Codex in this session: none.
- Commit: none.
- Tag: none.
- Push: none.
- Stash/reset/clean/checkout: none.
