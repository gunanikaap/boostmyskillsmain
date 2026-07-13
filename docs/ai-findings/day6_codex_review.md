# Day 6 Codex Review - 2026-07-13

## 1. Title and review date

Independent Codex review of Day 6 Admin Content CRUD, publish/hide/unhide, and banners.
Review date: 2026-07-13.

Authoritative repository reviewed: `D:\boostmyskillsmain\Application`.
Authoritative spec reviewed: `D:\boostmyskillsmain\boostmyskills_day6_authoritative_spec.md`.

## 2. Final verdict

**GO AFTER FIXES**

The implementation is broadly sound on authorization, storage validation, audit atomicity,
programme-link replacement, and Day 1-5 regressions. However, the exact required Day 6 demo
sequence cannot make the newly created Credential learner-visible after publishing the Credential,
because the newly created Project remains `draft` + `hidden` and ancestor visibility correctly
blocks the child. I also reproduced a smaller data-integrity issue where a failed programme create
with invalid initial credential links returns `invalid_link` but leaves a draft Programme row behind.
These are bounded fixes, but Day 6 should not be tagged or pushed until they are corrected and
re-reviewed.

## 3. Specification verification

The spec file at `D:\boostmyskillsmain\boostmyskills_day6_authoritative_spec.md` was read completely.
Markers verified:

| Marker | Result |
| --- | --- |
| Starts with "We are starting Day 6 of the BoostMySkills local MVP build." | PASS |
| Sequential Steps 0 through 16 | PASS |
| Day 6 test 61 present | PASS |
| All 32 demo steps present | PASS |
| Day 6 definition of done present | PASS |
| Final section heading `Day 6 main message:` present | PASS |
| Final sentence semantically present | PASS, with mojibake rendering of curly apostrophe in this shell |

The spec is the acceptance contract. Claude's handoff/completion claims were treated only as claims.

## 4. Repository safety

| Item | Evidence |
| --- | --- |
| Initial branch | `day6-admin-content-crud-publish` |
| Initial HEAD | `872f69c75a72dc9331f8bae2a2cc0c3d90357f9b` |
| Initial working tree | clean; `git status --short` had no changed paths |
| `git status --porcelain=v1 -uall` | no paths; sandbox warned that user-level git ignore was inaccessible |
| Tags | Day 1-5 tags only; no Day 6 tag existed |
| Remote | `origin https://github.com/gunanikaap/boostmyskillsmain.git` |
| Push status | no local evidence of Day 6 push; local branch not represented as reviewed |

No source, tests, package, migration, seed, or config file was modified during review. Temporary logs
were stored under `C:\Users\Gunanika\OneDrive\Documents\boostmyskillsmain\codex-day6-review-work`
because `D:\boostmyskillsmain\codex-day6-review-work` was not writable in the sandbox.

## 5. Day 5 provenance resolution

| Item | Evidence |
| --- | --- |
| `13f655ec78ec54f551e09f6b3ded50301f4bda7a` | commit exists; message `Fix Day 5 certificate eligibility scoping`; it is the Day 5 remediation code commit after the first Codex GO AFTER FIXES |
| `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` | commit exists; message `Record Day 5 Codex GO re-review`; branch `day5-certificates-verification` points here |
| Day 5 reviewed tag | `day5-certificates-verification-reviewed^{commit}` peels to `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` |
| Final Day 5 code reviewed | `13f655ec...`, as stated in `day5_codex_rereview.md` |
| Final Day 5 reviewed milestone/base | `4524a351...`, which records the GO review and is the reviewed tag target |
| Ancestry | `13f655ec...` is ancestor of `4524a351...`; reverse is false |
| Day 6 ancestry | `git merge-base --is-ancestor 4524a351... 872f69c...` exit 0 |
| Commits after verified base | 1: `872f69c Day 6 admin content CRUD publish and banners` |

The discrepancy is therefore resolved: `13f655ec...` is the Day 5 remediation code commit; `4524a351...`
is the final reviewed Day 5 milestone commit used as Day 6's base.

## 6. Day 6 commit and scope

Implementation commit: `872f69c75a72dc9331f8bae2a2cc0c3d90357f9b`.

Diff evidence:

```text
36 files changed, 6576 insertions(+), 8 deletions(-)
```

Changed-file classification:

| Category | Files |
| --- | --- |
| Admin routes/UI | `app/admin/**`, `components/admin/AdminUi.tsx`, `app/admin/admin.css` |
| Server actions | `app/admin/projects/actions.ts`, `app/admin/credentials/actions.ts`, `app/admin/programmes/actions.ts`, `lib/admin/content/adminActions.ts` |
| Services/repositories/validators | `lib/admin/content/*.ts` |
| Storage route | `app/local-storage/[...key]/route.ts` |
| Learner programme detail | `app/programs/[slug]/page.tsx` |
| Tests | `tests/admin-content.check.mjs`, `tests/integration/admin-content.itest.mts` |
| Documentation | `day6_start_review.md`, `day6_banner_spec.md`, `day6_completion_note.md` |
| Package scripts | `package.json` scripts only |
| Migrations | none |
| Seeds | none |
| Lockfile/dependencies | no lockfile change; dependency declarations unchanged |
| Generated/secrets/local DB files | none committed |
| Day 7+ scope | none detected in changed files |

`git diff --check 4524a351...872f69c...` exited 0.

## 7. Findings

### D6-CX-001 - High - Exact Project/Credential demo sequence cannot make the Credential learner-visible

Affected requirements: Day 6 demo steps 9-17; tests 41, 44, 48; publish/hide/unhide definition of done.

Evidence:
- `lib/admin/content/projects.ts:7` documents new Projects as `draft+hidden`.
- `lib/admin/content/nodes.ts:137-145` inserts every new node as `publication_status='draft'`, `visibility='hidden'`.
- `lib/admin/content/publishing.ts:107-122` publishes only the target node.
- `lib/db/content.ts:46-63` requires every `contains` ancestor to be `published` + `visible`.
- `tests/integration/admin-content.itest.mts:430-440` asserts a published Credential under a draft Project is still not learner-visible, then publishes the Project as an extra step.
- My isolated reproduction created Project `7766f52d...`, Credential `632d112d...`, published only the Credential, and got `visibleAfterCredentialPublishWithDraftProject: false`; cleanup verified `cleanupRemainingContentNodes: 0`.
- Production HTTP smoke also showed seeded ancestor-hidden content returns 404.

Expected: following the exact spec sequence, publishing the Micro Credential after creating a new Project should make it visible on `/courses`.

Actual: the Credential becomes `published` + `visible`, but `/courses/<slug>` remains 404 because the parent Project is still `draft` + `hidden`.

Impact: primary Day 6 demo workflow is not reproducible without an undocumented Project publish step. This is not an authorization bypass; it is a contract failure caused by stricter ancestor visibility.

Smallest safe remediation: choose one explicit model and make the spec demo true without weakening ancestor visibility. The simplest spec-compatible fix is likely to make newly created Projects published/visible by default, since Step 4 allows Projects to be draft or active. Alternatively, the UI/workflow would need an explicit Project publish step, but the authoritative demo does not include one.

Re-review required: yes.

### D6-CX-002 - Medium - A failed Programme create with invalid initial links leaves a draft Programme row

Affected requirements: Programme create/link validation, safe mutation semantics, documentation claims about transactional programme membership.

Evidence:
- `lib/admin/content/programmes.ts:100-123` creates and audits the Programme in one transaction.
- `lib/admin/content/programmes.ts:125-129` then applies initial credential links in a separate call and returns `invalid_link` if that fails.
- My reproduction called `createProgramme()` with one random UUID credential id. It returned `{ ok:false, code:"invalid_link" }` but persisted a draft/hidden Programme row `c426b67e...`; cleanup verified `cleanupRemainingContentNodes: 0`.

Expected: a create action that returns a validation/link failure should not create hidden content and a create audit event.

Actual: the failed action leaves a draft Programme row until manually cleaned.

Impact: limited data integrity/UX issue. A malformed or stale form can create hidden orphan Programmes even though the admin sees a failed create result.

Smallest safe remediation: validate/link requested credential ids inside the same transaction as Programme creation, or pre-validate all initial links before inserting the Programme.

Re-review required: yes.

### D6-CX-003 - Medium - Completion note overstates the exact demo result

Affected document: `docs/ai-findings/day6_completion_note.md`.

Evidence:
- `docs/ai-findings/day6_completion_note.md:157` correctly says a published Credential under a draft Project is not learner-visible.
- `docs/ai-findings/day6_completion_note.md:334-356` says all 32 demo steps were performed and step 17 passed with 200 after publishing the Credential.
- Those two statements cannot both describe the exact spec sequence, and the source/tests/reproduction prove the exact sequence fails unless an extra Project publish occurs.

Impact: material review/documentation mismatch that could cause a false GO/tag.

Smallest safe remediation: after fixing D6-CX-001, update the completion note to describe the real workflow and rerun the exact demo.

Re-review required: yes.

### D6-CX-004 - Low - `verify:all` child-suite count is not stated precisely

Affected document: `docs/ai-findings/day6_completion_note.md`.

Evidence: `package.json:49` has 14 top-level `npm run` children in `verify:all`. Expanded to leaf suites it is 26 checks/smokes. The completion note groups them as "15 child suites", which is not an exact package-script count.

Impact: documentation precision only; all relevant suites passed independently through `verify:all`.

Smallest safe remediation: replace the "15 child suites" claim with the package-level and leaf-level counts.

Re-review required: no, except as part of the Day 6 correction review.

## 8. Authorization review

Mutation matrix:

| Mutation | Entry point | Boundary auth | DB role re-check | Actor source | Validator | Transaction/audit | Unauthorized side-effect evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Create Project | `createProjectAction` -> `performCreateProject` -> `createProject` | `deps.requireAdmin()` first | `requireAdminActor()` | trusted `requireAdmin().id` | `validateProjectInput` | transaction + `project_created` | admin-content integration |
| Update Project | same | same | same | same | `validateProjectInput` | transaction + `project_updated` | admin-content integration |
| Publish/hide/unhide Project | `performPublishState` | same | same | same | `checkPublishReadiness` for publish | transaction + project action | admin-content integration |
| Upload Project banner | `performBannerUpload` | same | same | same | `validateBanner` | storage + transaction + `banner_uploaded`; compensation on DB failure | admin-content integration and runtime storage route |
| Create Credential | `createCredentialAction` | same | same | same | `validateCredentialInput` | transaction + `credential_created` | admin-content integration |
| Update Credential | `updateCredentialAction` | same | same | same | `validateCredentialInput` | transaction + `credential_updated` | admin-content integration |
| Publish/hide/unhide Credential | `performPublishState` | same | same | same | readiness for publish | transaction + credential action | admin-content integration |
| Upload Credential banner | `performBannerUpload` | same | same | same | `validateBanner` | storage + transaction + `banner_uploaded` | admin-content integration |
| Create Programme | `createProgrammeAction` | same | same | same | `validateProgrammeInput` | create transaction + `programme_created`; see D6-CX-002 for initial links | admin-content integration plus D6-CX-002 |
| Update Programme | `updateProgrammeAction` | same | same | same | `validateProgrammeInput` | update transaction + `programme_updated`; links separate replacement call | admin-content integration |
| Set Programme credentials | `setProgrammeCredentialsAction` | same | same | same | UUID/type/edge/cycle checks | one transaction + `programme_credentials_linked` | admin-content integration |
| Publish/hide/unhide Programme | `performPublishState` | same | same | same | readiness for publish | transaction + programme action | admin-content integration |
| Upload Programme banner | `performBannerUpload` | same | same | same | `validateBanner` | storage + transaction + `banner_uploaded` | admin-content integration |

All exported mutation wrappers are `"use server"` files and delegate to `adminActions.ts`. `adminActions.ts:93,113,140,165,195,219,244,266,296` calls `deps.requireAdmin()` before mutation work. Service-layer re-check is in `lib/admin/content/guard.ts`.

Result: PASS for authorization design and tests. D6-CX-002 is not an authorization issue; it is a failed-action atomicity issue for an authorized admin.

## 9. Content and publication state review

Defaults:

| Node type | Create default | Evidence |
| --- | --- | --- |
| Project | `draft` + `hidden` | `projects.ts`, `nodes.ts`, integration checks |
| Credential | `draft` + `hidden` | `credentials.ts`, `nodes.ts`, integration checks |
| Programme | `draft` + `hidden` | `programmes.ts`, `nodes.ts`, integration checks |

State transitions:

| Operation | Expected/observed |
| --- | --- |
| First publish | sets `publication_status='published'`; sets `visibility='visible'` only when `published_at IS NULL` |
| Re-publish hidden | preserves `visibility='hidden'` |
| Hide | sets `visibility='hidden'`, preserves publication status |
| Unhide draft | sets `visibility='visible'`, but draft remains learner-invisible |
| Unhide published | makes node visible again if ancestors are also visible |
| Hidden parent | hides descendants via SQL ancestor rule without mutating child state |

Exact Project/Credential contradiction resolution: the code is internally consistent and preserves ancestor visibility, but it does not satisfy the exact spec demo. See D6-CX-001.

## 10. Programme-link review

`setProgrammeCredentials()`:

| Requirement | Result |
| --- | --- |
| Uses `content_links` relation `includes` | PASS |
| Validates programme parent from DB | PASS |
| Validates child ids are UUIDs | PASS |
| Re-loads children from DB and rejects missing/soft-deleted/non-credentials | PASS |
| Calls shared hierarchy validator | PASS |
| Checks self/cycle | PASS |
| Deduplicates while preserving order | PASS |
| Replaces membership atomically | PASS |
| Positions contiguous | PASS |
| Audited in same transaction | PASS |
| Fan-out enrolls only eligible published/visible credentials | PASS |

Gap: initial links submitted during `createProgramme()` are applied after the Programme create commit, so invalid initial links leave a draft Programme row (D6-CX-002).

## 11. Banner and storage review

| Area | Result |
| --- | --- |
| Allowed types | PASS: JPEG/PNG/WEBP only |
| Signature checks | PASS: magic-byte sniffing and declared type match |
| Size | PASS: 2 MB cap |
| Filename/key safety | PASS: generated `banner.<detected-ext>` plus storage adapter UUID key |
| Metadata | PASS: `files` row and `metadata.bannerFileId`; `banner_url` mirrors public URL |
| Compensation | PASS for DB failures after storage; best-effort delete documented |
| Public route | PASS: `/local-storage/[...key]` serves only live registered `public/` image files |
| Runtime route check | PASS: real uploaded banner returned `200 image/png` with `X-Content-Type-Options: nosniff`; private/traversal/unknown keys returned 404 |
| Placeholder behavior | PASS by source inspection |

## 12. Audit review

Implemented actions:

`project_created`, `project_updated`, `project_published`, `project_hidden`, `project_unhidden`,
`credential_created`, `credential_updated`, `credential_published`, `credential_hidden`,
`credential_unhidden`, `programme_created`, `programme_updated`, `programme_published`,
`programme_hidden`, `programme_unhidden`, `programme_credentials_linked`, `banner_uploaded`.

Result:
- PASS for action coverage in tests.
- PASS for audit rollback on forced audit insert failure.
- PASS for refused learner mutation writing no audit row.
- PASS for metadata avoiding file bytes, raw filename, learner email, and secret-like keys.
- Caveat: D6-CX-002 can write a `programme_created` audit row for a create action that returns `invalid_link`.

## 13. Learner and regression review

| Area | Evidence | Result |
| --- | --- | --- |
| Catalogue/detail published-only filtering | `verify:all`, production HTTP seed routes | PASS |
| Ancestor visibility | source SQL, integration, production HTTP `/orphan-under-hidden-project` 404 | PASS |
| Enrolment | `verify:all` enrolment suites | PASS |
| Programme registration fan-out | `verify:all`, admin-content integration | PASS |
| Progress | `verify:all` progress suites | PASS |
| Player | `verify:all` player/binding/admin-content hidden-player checks | PASS |
| Reading/video/MCQ | `verify:all` reading/youtube/player/mcq suites | PASS |
| Certificates | `verify:all` 174 certificate checks | PASS |
| Public certificate privacy | source allowlist and tests PASS; production HTML/RSC with a live certificate NOT RUN because no certificate row remained after test cleanup |
| Production cache/visibility | seed route production HTTP PASS; temporary new-content production route checked for storage route; exact Credential visibility reproduced at service level |

## 14. Command results

| Command | Exit | Result / meaningful summary | Working-tree effect |
| --- | --- | --- | --- |
| `git status --short` | 0 | clean | none |
| `git status --porcelain=v1 -uall` | 0 | no paths; user git ignore warning | none |
| `git branch --show-current` | 0 | `day6-admin-content-crud-publish` | none |
| `git rev-parse HEAD` | 0 | `872f69c75a72dc9331f8bae2a2cc0c3d90357f9b` | none |
| `git remote -v` | 0 | origin GitHub URL | none |
| `git tag --list` | 0 | Day 1-5 tags only | none |
| `git branch --all` | 0 | Day 6 local branch present; no Day 6 remote branch observed | none |
| `git log --graph --decorate --oneline --all -60` | 0 | linear Day 1-6 history | none |
| `git show-ref --heads --tags` | 0 | Day 5 reviewed tag is annotated and peels to `4524a351...` | none |
| `git cat-file -t 4524a351...` | 0 | commit | none |
| `git cat-file -t 13f655ec...` | 0 | commit | none |
| `git rev-parse "day5-certificates-verification-reviewed^{commit}"` | 0 | `4524a351...` | none |
| `git merge-base --is-ancestor 4524a351... 872f69c...` | 0 | ancestry PASS | none |
| `git rev-list --count 4524a351.....872f69c...` | 0 | `1` | none |
| `git diff --stat 4524a351.....872f69c...` | 0 | 36 files, +6576/-8 | none |
| `git diff --name-status 4524a351.....872f69c...` | 0 | classified above | none |
| `git diff --check 4524a351.....872f69c...` | 0 | clean | none |
| `npm.cmd run db:up` | 1 then 0 escalated | sandbox Docker API denied first; escalated run reported container running | none |
| `npm.cmd run db:wait` | 0 | Database ready | none |
| `npm.cmd run migrate` | 0 | 4 migrations already applied, nothing to migrate | none |
| `npm.cmd run seed:all` | 0 | seed flow completed | none |
| `npm.cmd run typecheck` | 0 | TypeScript clean | none |
| `npm.cmd run lint` | 0 | ESLint clean | none |
| `npm.cmd run test:admin-content` | 0 | 71 checks passed | none |
| `npm.cmd run itest:admin-content` | 1 then 0 escalated | sandbox local-storage denial first; escalated run 172 checks passed | none |
| `npm.cmd run verify:all` | 0 escalated | all suites passed, including 174 certificate checks, 172 admin content checks, OLX smoke, 17 storage/static smoke | none |
| `npm.cmd run build` | 0 | production build succeeded; auth local disabled in production as expected | none |
| production route smoke on port 3016 | 0 | `/courses` 200; draft/hidden/ancestor-hidden course 404; `/programs` 200; draft programme 404; `/admin` 307 to `/forbidden` | none |
| production `/local-storage` smoke | 0 escalated | public banner 200 image/png nosniff; private/traversal/unknown 404; cleanup rows 0 | none |
| exact Project/Credential reproduction | 0 | exact step 17 fails; cleanup rows 0 | none |
| invalid Programme create reproduction | 0 | returned `invalid_link` but persisted draft row; cleanup rows 0 | none |
| `git diff --check` | 0 | clean | none |

## 15. Tests 1-61 acceptance matrix

| # | Requirement summary | Evidence | Result | Notes |
| --- | --- | --- | --- | --- |
| 1 | `/courses` works from PostgreSQL | `verify:all`, prod HTTP | PASS | `/courses` 200 |
| 2 | `/courses/[slug]` works | `verify:all`, prod HTTP | PASS | published seed 200 |
| 3 | `/programs` works | `verify:all`, prod HTTP | PASS | 200 |
| 4 | Draft/hidden content excluded | `verify:all`, prod HTTP | PASS | seed draft/hidden 404 |
| 5 | Ancestor-hidden blocked | source/integration/prod HTTP | PASS | 404 |
| 6 | Anonymous cannot access `/admin` | tests/prod HTTP | PASS | 307 `/forbidden` |
| 7 | Learner cannot access `/admin` | tests/source | PASS | auth suite |
| 8 | Admin can access `/admin` | tests/dev-local auth | PASS | production local auth intentionally fail-closed |
| 9 | Redirect `/terms` -> `/tos` | tests | PASS | redirect suite |
| 10 | Unsafe redirects rejected | tests | PASS | redirect suite |
| 11 | Learner can enrol in published Credential | tests | PASS | enrolment suite |
| 12 | Learner cannot enrol in draft/hidden Credential | tests | PASS | enrolment suite |
| 13 | Programme fan-out works | tests | PASS | enrolment suite |
| 14 | Programme registration idempotent | tests | PASS | enrolment suite |
| 15 | Progress summary works | tests | PASS | progress suite |
| 16 | Storage local provider works | tests/smoke | PASS | storage suites |
| 17 | Enrolled learner opens player | tests | PASS | player/admin-content |
| 18 | Reading/video/MCQ render | tests | PASS | reading/youtube/player |
| 19 | MCQ scoring server-side | tests | PASS | mcq suite |
| 20 | Correct answers not exposed | tests | PASS | mcq suite |
| 21 | Assessment attempts recorded | tests | PASS | mcq/cert suites |
| 22 | Progress records update | tests | PASS | progress/mcq |
| 23 | OLX smoke exists | smoke | PASS | `olx:smoke` |
| 24 | Certificate issuing works | tests | PASS | 174 cert checks |
| 25 | Certificate issuing idempotent | tests | PASS | cert suite |
| 26 | Public certificate verification works without login | tests/source | PASS | no production cert row to recheck |
| 27 | `/account/certificates` works | tests/source/build | PASS | cert suite |
| 28 | Public cert page avoids private data | source/tests | PASS | production RSC not re-run with live cert |
| 29 | Admin can create Project | integration | PASS | 172 checks |
| 30 | Learner cannot create Project | integration | PASS | zero side-effect test |
| 31 | Anonymous cannot create Project | integration | PASS | zero side-effect test |
| 32 | Admin can edit Project | integration | PASS | 172 checks |
| 33 | Admin can create Credential draft | integration | PASS | draft/hidden |
| 34 | Credential required fields | unit/integration | PASS | validators |
| 35 | Admin can edit Credential context | integration | PASS | 172 checks |
| 36 | Credential can link to Project | integration | PASS | contains edge |
| 37 | Admin can upload Credential banner | integration/runtime route | PASS | storage route checked |
| 38 | Invalid banner type rejected | unit/integration | PASS | magic/type |
| 39 | Oversized banner rejected | unit/integration | PASS | 2 MB |
| 40 | Banner metadata stored | integration | PASS | `files` row |
| 41 | Banner appears after publish | integration/runtime route | PARTIAL | requires extra Project publish in exact new-project flow |
| 42 | Draft Credential not visible | integration/prod HTTP | PASS | exact sequence draft hidden |
| 43 | Admin can publish Credential | integration | PASS | state changes |
| 44 | Published Credential appears to learner | reproduction | FAIL | exact sequence remains hidden by draft Project |
| 45 | Admin can hide Credential | integration | PASS | state action |
| 46 | Hidden Credential disappears | integration | PASS | with published ancestor |
| 47 | Admin can unhide Credential | integration | PASS | state action |
| 48 | Unhidden Credential reappears | integration | PARTIAL | works only when parent Project is published |
| 49 | Hiding Credential does not delete enrolments | integration | PASS | 172 checks |
| 50 | Hiding Credential does not delete certificates | integration | PASS | 172 checks |
| 51 | Admin can create Programme draft | integration | PASS | draft/hidden |
| 52 | Admin can link existing Credentials | integration | PASS | replacement path |
| 53 | Programme link order preserved | integration | PASS | positions checked |
| 54 | Draft Programme not visible | integration/prod HTTP | PASS | 404 |
| 55 | Admin can publish Programme | integration | PASS | readiness enforced |
| 56 | Published Programme appears | integration/prod HTTP | PASS | 200 |
| 57 | Admin can hide/unhide Programme | integration | PASS | state action |
| 58 | Programme registration only eligible linked Credentials | integration | PASS | fan-out |
| 59 | Admin actions call server-side `requireAdmin()` | source/integration | PASS | action deps called first |
| 60 | Audit events recorded | integration | PASS | 17 actions checked |
| 61 | No secrets committed or printed | git/source/audit metadata | PARTIAL | committed scope checked; cannot prove historic terminal output |

Counts: PASS 57, PARTIAL 3, FAIL 1, NOT RUN 0.

## 16. Demo steps 1-32 matrix

| # | Step summary | Evidence | Result | Notes |
| --- | --- | --- | --- | --- |
| 1 | Start PostgreSQL | `npm.cmd run db:up` | PASS | escalated Docker access |
| 2 | Run migrations | `npm.cmd run migrate` | PASS | no pending migrations |
| 3 | Run seed | `npm.cmd run seed:all` | PASS | completed |
| 4 | Start app | build + production smoke | PASS | same-command `next start` smoke |
| 5 | `/courses` previous catalogue | prod HTTP | PASS | 200 |
| 6 | Switch to local admin | source/tests | PASS | local auth dev-only; production fail-closed |
| 7 | Open `/admin` | source/tests/build | PASS | admin allowed in dev/local tests |
| 8 | Open Admin Projects | source/build | PASS | route compiles, guarded |
| 9 | Create Project | integration/reproduction | PASS | creates draft/hidden |
| 10 | Open Admin Credentials | source/build | PASS | route compiles, guarded |
| 11 | Create Credential under Project | integration/reproduction | PASS | contains edge |
| 12 | Add fields | integration | PASS | fields persisted |
| 13 | Upload banner | integration/runtime route | PASS | public route verified |
| 14 | Save as draft | integration | PASS | draft/hidden |
| 15 | Draft not visible | reproduction/integration | PASS | not visible |
| 16 | Publish Credential | reproduction/integration | PASS | Credential state published/visible |
| 17 | Credential now visible | reproduction | FAIL | remains hidden by draft/hidden Project |
| 18 | Hide Credential | integration | PASS | state action |
| 19 | Learner sees it disappear | integration | PARTIAL | works after extra Project publish; exact flow already invisible |
| 20 | Unhide/reappears | integration | PARTIAL | works after extra Project publish; exact flow does not reappear |
| 21 | Open Admin Programmes | source/build | PASS | route compiles, guarded |
| 22 | Create Programme | integration | PASS | draft/hidden |
| 23 | Link Credential | integration | PASS | includes link |
| 24 | Upload/select Programme banner | integration/runtime route | PASS | banner service route checked |
| 25 | Save draft | integration | PASS | draft |
| 26 | Draft Programme not visible | integration/prod HTTP | PASS | 404 |
| 27 | Publish Programme | integration | PASS | readiness enforced |
| 28 | `/programs` appears | integration/prod HTTP | PASS | published seed and admin-created path tested |
| 29 | Hide/unhide Programme | integration | PASS | visible flips |
| 30 | `/admin` blocked for learner/anonymous | tests/prod HTTP | PASS | anonymous 307; learner by tests |
| 31 | Player/enrolment/certs/public verification | `verify:all` | PARTIAL | cert production HTTP with live cert not rerun |
| 32 | Learner UI direction | source/prod HTTP build | PASS | no redesign, cards/routes compile |

Counts: PASS 28, PARTIAL 3, FAIL 1, NOT RUN 0.

## 17. Documentation accuracy review

Accurate:
- Original branch/HEAD and Day 6 branch/commit.
- No migration, no lockfile, no dependency declaration change, no seed change.
- Project/Credential/Programme use `content_nodes`; programme membership uses `content_links/includes`.
- Banner metadata and storage route behavior.
- Authorization layers and audit actions.
- No Day 7+ scope detected.

Inaccurate or overstated:
- Exact Day 6 demo step 17 and "all 32 steps performed" claim: contradicted by source, integration tests, and reproduction (D6-CX-003).
- `verify:all` child-suite count phrasing is imprecise (D6-CX-004).
- Production certificate privacy was not independently reproduced by me with a live certificate row; source/tests support it, but I do not record it as production-runtime evidence.

## 18. Limitations and unverified items

- No Playwright/browser automation is installed; admin UI was reviewed by source/build/tests, not browser-clicked.
- Production certificate privacy was source/test verified but not production-HTTP verified with a live certificate, because the review/test cleanup left zero certificate rows and creating a full eligible certificate solely for RSC inspection would have added more mutable review data than needed after the blocking findings were established.
- I did not inspect every historical Day 1-4 document line-by-line; I relied on Day 5 final review docs, package scripts, source, and regression suites for the preservation surface.
- The command output in this review did not print secrets or full environment files. Database target was recorded as host `localhost`, port `5433`, database `boostmyskills_local`; credentials were redacted.

## 19. Required fixes

1. Fix D6-CX-001 so the exact authoritative Project -> Credential demo sequence makes the Credential learner-visible after publishing the Credential, without weakening ancestor visibility unexpectedly.
2. Fix D6-CX-002 so a failed Programme create with invalid initial credential links does not persist a hidden Programme row or misleading audit row.
3. Update `day6_completion_note.md` after the fixes so it accurately reports the exact demo sequence, Project default/state decision, command evidence, and `verify:all` suite count.

## 20. Re-review requirements

Codex re-review must repeat:

1. Spec marker verification and branch/HEAD/clean-tree gates.
2. Day 5 ancestry proof from `4524a351...`.
3. Diff inventory from `4524a351...` to the new correction commit.
4. Source review of Project default/publish behavior and ancestor visibility.
5. Exact Project -> Credential demo reproduction with no extra Project publish unless the spec is changed by the user.
6. Programme create invalid-link reproduction, proving no Programme/audit side effect on failure.
7. `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd run test:admin-content`, `npm.cmd run itest:admin-content`, `npm.cmd run verify:all`, `npm.cmd run build`, and `git diff --check`.
8. Production HTTP smoke for `/courses`, `/programs`, `/admin`, and `/local-storage`.

## 21. Final repository state before review-document commit

Before creating this review document, `git status --short` was clean. The only intentional repository
change for the review is this file:

`docs/ai-findings/day6_codex_review.md`

No tag was created. Nothing was pushed.
