# Day 6 Codex Re-review - 2026-07-13

## 1. Title and date

Independent Codex re-review of Day 6 after Claude's bounded correction commit.

- Repository: `D:\boostmyskillsmain\Application`
- Specification: `D:\boostmyskillsmain\boostmyskills_day6_authoritative_spec.md`
- Review date: 2026-07-13
- Role: independent reviewer, not implementer

## 2. Final verdict

**GO**

All four initial Codex findings are resolved. The corrected implementation makes Project creation
trusted-active by default while leaving Credentials and Programmes draft by default, preserves ancestor
visibility, makes Programme create/update atomic, corrects the completion note, and documents
`verify:all` counts accurately. Full supported regression commands passed, production runtime checks
passed, certificate HTML/RSC privacy passed with synthetic data, and the final tracked worktree and
local-storage snapshot were clean.

## 3. Repository safety

| Item | Result |
| --- | --- |
| Branch | `day6-admin-content-crud-publish` |
| Starting HEAD | `a904fce50a59e9214caf3048a1574b17ddc5c857` |
| Initial status | clean; no tracked or untracked paths from `git status --short` |
| Full porcelain status | no paths; only the known user-level git-ignore warning |
| Tag status | no tag points at HEAD |
| Push/tag actions by this re-review | none |

The safety gate passed before any database mutation or file creation. The only intentional repository
change made by this re-review is this file.

## 4. Provenance

| Item | Commit | Result |
| --- | --- | --- |
| Reviewed Day 5 base | `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` | ancestor of correction HEAD |
| Original Day 6 implementation | `872f69c75a72dc9331f8bae2a2cc0c3d90357f9b` | ancestor of correction HEAD |
| Initial Codex review | `4c88ddabe447f3d8aae668fcf1b156de8e3e6bf6` | ancestor of correction HEAD |
| Claude correction under review | `a904fce50a59e9214caf3048a1574b17ddc5c857` | starting HEAD |

All three required `git merge-base --is-ancestor` checks returned success.

## 5. Initial review integrity

| Check | Result |
| --- | --- |
| Expected review-document hash | `c0909ecc61a63a3ce7e824f55ef19601fe8331ac` |
| Hash before writing this document | `c0909ecc61a63a3ce7e824f55ef19601fe8331ac` |
| Diff from initial review commit to correction commit for `day6_codex_review.md` | no path |
| Modified by this re-review | no |

## 6. Correction diff

Correction diff reviewed: `4c88ddabe447f3d8aae668fcf1b156de8e3e6bf6..a904fce50a59e9214caf3048a1574b17ddc5c857`.

| Path | Line stat | Classification |
| --- | ---: | --- |
| `docs/ai-findings/day6_completion_note.md` | +253/-0 | D6-CX-003 and D6-CX-004 documentation correction |
| `lib/admin/content/nodes.ts` | +44/-5 | D6-CX-001 trusted initial state implementation |
| `lib/admin/content/projects.ts` | +36/-6 | D6-CX-001 Project active default and accurate audit |
| `lib/admin/content/programmes.ts` | +141/-53 | D6-CX-002 atomic create/update and `RollbackSignal` |
| `lib/admin/content/validators.ts` | +15/-2 | seeded UUID compatibility fix |
| `tests/admin-content.check.mjs` | +23/-0 | focused validator/unit coverage |
| `tests/integration/admin-content.itest.mts` | +450/-23 | focused integration/runtime-path coverage |

Totals: 7 files changed, 962 insertions, 89 deletions. No migration, seed, dependency, lockfile,
environment file, generated file, or Day 7+ scope was changed. `git diff --check` on the correction
diff exited 0.

## 7. D6-CX-001 re-review

**Status: RESOLVED.**

Trust boundary:

- `InitialNodeState = "draft_hidden" | "active_visible"` is a closed internal union in
  `lib/admin/content/nodes.ts`.
- `insertNode()` defaults to `draft_hidden`.
- Only `createProject()` passes `initialState: "active_visible"`.
- `createCredential()` and `createProgramme()` do not pass `initialState`, so they remain draft/hidden.
- `adminActions.ts` does not read `publication_status`, `visibility`, `status`, `role`, `userId`,
  or `actorId` from FormData as trusted state.
- `updateNodeFields()` still cannot update `publication_status`, `visibility`, or `deleted_at`.
- Actor identity still comes from `requireAdmin()` at the action boundary and from
  `requireAdminActor()` plus database role re-check in services.

Persisted defaults:

- New Project persisted as `published`, `visible`, with `published_at` stamped.
- New Credential persisted as `draft`, `hidden`.
- New Programme persisted as `draft`, `hidden`.
- Malicious creation inputs attempting to smuggle state were ignored in integration tests.

Audit semantics:

- Project create records `project_created` with the trusted actor and true resulting state.
- It does not fabricate `project_published`.
- Audit is in the same transaction as the Project insert.

Exact runtime sequence:

- Production runtime check used `next build` output and `next start` on a temporary port.
- Created Project through the production service path and did not call Project publish.
- Created Credential under that Project, uploaded a banner, verified draft learner invisibility.
- Published only the Credential.
- Verified Project `publication_status`, `visibility`, and `updated_at` were unchanged.
- Verified no `project_published` audit existed for that Project.
- Verified `/courses`, `/courses/<slug>`, title, code, organisation, about/context, and banner
  rendering over HTTP.
- Verified Credential hide removed learner list/detail/player access, unhide restored access, Project
  hide blocked the still-published child via ancestor visibility, and Project unhide restored it.

Production runtime result: `PROD_RUNTIME_CHECKS 83`, passed.

## 8. D6-CX-002 re-review

**Status: RESOLVED.**

Create transaction:

- `createProgramme()` now performs slug generation, node insert, `programme_created` audit, child
  loading/validation, ordered link insert, and `programme_credentials_linked` audit inside one
  transaction.
- Authorization occurs before mutation; every mutation and audit uses the transaction-scoped
  `Queryable`.
- No helper in the create/update link path silently falls back to the global pool.

`RollbackSignal`:

- Safe invalid results are thrown out of the transaction callback, forcing rollback.
- The transaction helper rolls back on thrown errors.
- `RollbackSignal` is caught only after rollback and mapped to the safe result.
- PostgreSQL unique violations remain narrowly mapped to `slug_taken`.
- Unexpected DB, programming, audit, and link-insert failures are not swallowed or converted to
  `invalid_link`.

Invalid cases:

- Integration coverage proves missing Credential, non-Credential Project, Unit, soft-deleted
  Credential, learner create, forced audit failure, and forced link-insert failure leave no partial
  Programme node, links, or misleading audits.
- Independent production runtime reproduced invalid initial link rollback with no Programme node,
  links, create audit, or link audit.

Valid case:

- Valid Programme create committed node, ordered deduplicated links, contiguous positions, create audit,
  and link audit together.
- Runtime included a real seeded version-0-shaped Credential ID.

Update rollback:

- Source review confirmed `updateProgramme()` updates fields and link replacement in one transaction.
- Independent targeted script changed ordinary fields while supplying an invalid child and verified
  title, summary, links, and audit counts were unchanged.
- Production runtime repeated the invalid-update rollback check.

## 9. D6-CX-003 re-review

**Status: RESOLVED.**

The completion note now adds an authoritative correction section and explicitly states that older text
above it describes commit `872f69c`; where the new section conflicts with earlier text, the new section
is correct. It preserves the initial overstatement as historical evidence, explains why the exact demo
previously failed, reports the new active Project default, and states that final GO still required this
independent Codex re-review.

## 10. D6-CX-004 re-review

**Status: RESOLVED.**

`package.json` confirms:

- `verify:all` invokes 14 direct child commands.
- Expanding `test:all` and `itest` gives 26 leaf commands.
- These command counts are distinct from assertion/check counts such as 79 admin-content checks,
  214 admin-content integration checks, 174 certificate checks, and 17 storage/static smoke checks.

The completion note now distinguishes these correctly.

## 11. Additional `isUuid` review

Old behavior: the admin content UUID validator enforced RFC version/variant bits, rejecting seed IDs
such as `c0000000-0000-0000-0000-000000000001`.

New behavior: the validator accepts canonical UUID shape, case-insensitive, with 8-4-4-4-12 hex
groups. It still rejects non-UUID text, empty input, truncated/over-long values, non-hex characters,
and wrong grouping.

Caller assessment:

- Programme link inputs use the validator only as a safe pre-cast shape guard.
- Database row loading and node-type validation still decide whether an ID is usable.
- Missing, deleted, wrong-type, and self/cycle links remain rejected.
- Admin authorization does not depend on this validator.
- Certificate code has its own lookup UUID validation.
- Storage keys do not use this validator.

Runtime result: a real seeded version-0-shaped Credential was linked into a Programme successfully.
Security assessment: bounded and appropriate; no authorization or object-access widening found.

## 12. Storage hygiene review

| Item | Result |
| --- | --- |
| Storage provider | local default |
| Storage root | `.local-storage` default |
| Git ignore | `.gitignore` ignores `/.local-storage/` |
| Pre-review objects | 22 total, 22 public, 0 private |
| Objects created by re-review/test runs | 6 ignored banner objects from admin-content integration executions, plus transient objects from runtime checks |
| Objects cleaned by this re-review | 6 leaked test objects and all intentional runtime objects |
| Final snapshot | 22 objects, 0 new, 0 missing, 0 size-changed |
| Physical objects without metadata | six test-run objects before cleanup; zero new residue after cleanup |
| Live file metadata without physical objects | none found for review-created keys |

Compensation retest:

- Created a synthetic Credential and uploaded a valid banner.
- Forced a `banner_uploaded` audit failure on the second upload after storage succeeded.
- `uploadBanner()` returned safe `storage_failed`.
- Failed upload object was deleted and its file metadata was marked deleted.
- Pre-existing banner object and node `banner_url`/`bannerFileId` remained untouched.
- Synthetic rows and objects were then removed.

Classification: **Informational test hygiene limitation**, not a Day 6 data-integrity or security
blocker. The test suite can create ignored physical banner objects whose file rows are later removed;
this needs future storage garbage collection or test cleanup, but no review-created residue remains.

## 13. Authorization and security regression

| Area | Result |
| --- | --- |
| Anonymous mutations | refused; admin-content integration verifies zero side effects |
| Learner mutations | refused; integration verifies no role mutation and no content/audit side effects |
| Actor source | action-level `requireAdmin()` and service-level DB role re-check |
| Direct state smuggling | Project and Credential FormData smuggling tests passed |
| Public storage route | served live public banner as `200 image/png`; traversal/private/unknown keys remain blocked by source and tests |
| Certificate privacy | production HTML and `text/x-component` RSC responses with synthetic certificate returned 200 and omitted user ID, credential ID, certificate row ID, email, source IDs, private snapshots, and revocation note |
| Certificate retention after hide/unhide | synthetic certificate stayed valid after hiding and unhiding related Credential |
| Secret-scan scope | reviewed diff/source/docs and my command output did not add or print secrets; historical terminal output from other agents is not observable |

## 14. Commands

| Command | CWD | Exit | Result / count | Skips | Warnings / effects |
| --- | --- | ---: | --- | --- | --- |
| Spec marker verification script | repo parent/spec path | 0 | required Day 6 markers present | none | none |
| `git status --short` | repo | 0 | clean | n/a | none |
| `git status --porcelain=v1 -uall` | repo | 0 | no paths | n/a | user git-ignore warning only |
| `git branch --show-current` | repo | 0 | `day6-admin-content-crud-publish` | n/a | none |
| `git rev-parse HEAD` | repo | 0 | `a904fce50a59e9214caf3048a1574b17ddc5c857` | n/a | none |
| `git log --oneline --decorate -12` | repo | 0 | correction, review, original implementation, Day 5 base all present | n/a | none |
| `git tag --points-at HEAD` | repo | 0 | no tag | n/a | none |
| `git show --stat --oneline a904fce...` | repo | 0 | 7 files, +962/-89 | n/a | none |
| `git show --name-status --format=fuller a904fce...` | repo | 0 | 7 modified files | n/a | none |
| `git merge-base --is-ancestor 4524a351... a904fce...` | repo | 0 | ancestry pass | n/a | none |
| `git merge-base --is-ancestor 872f69c... a904fce...` | repo | 0 | ancestry pass | n/a | none |
| `git merge-base --is-ancestor 4c88dda... a904fce...` | repo | 0 | ancestry pass | n/a | none |
| `git hash-object docs/ai-findings/day6_codex_review.md` | repo | 0 | expected hash | n/a | none |
| `git diff --name-only 4c88dda..a904fce -- docs/ai-findings/day6_codex_review.md` | repo | 0 | no path | n/a | none |
| `git diff --stat 4c88dda..a904fce` | repo | 0 | 7 files, +962/-89 | n/a | none |
| `git diff --name-status 4c88dda..a904fce` | repo | 0 | 7 modified files | n/a | none |
| `git diff --summary 4c88dda..a904fce` | repo | 0 | no renames/modes | n/a | none |
| `git diff --check 4c88dda..a904fce` | repo | 0 | clean | n/a | none |
| `npm.cmd run db:up` | repo | 0 | DB container running | none | escalated Docker access |
| `npm.cmd run db:wait` | repo | 0 | database ready | none | none |
| `npm.cmd run migrate` | repo | 0 | all 4 migrations already applied | none | no migration changes |
| `npm.cmd run seed:all` | repo | 0 | seed completed | none | idempotent |
| `npm.cmd run typecheck` | repo | 0 | TypeScript clean | none | none |
| `npm.cmd run lint` | repo | 0 | ESLint clean | none | none |
| `npm.cmd run test:admin-content` | repo | 0 | 79 checks passed | none | `MODULE_TYPELESS_PACKAGE_JSON` warning |
| `npm.cmd run itest:admin-content` | repo | 0 | 214 checks passed | none | created ignored banner objects |
| `npm.cmd run verify:all` | repo | 0 | 14 direct/26 leaf commands all passed; includes 79 admin, 214 admin integration, 174 certificate, 17 storage/static | none | module-type warnings; created ignored banner objects |
| `npm.cmd run build` | repo | 0 | production build passed | none | local auth fail-closed messages expected in production |
| Targeted invalid `updateProgramme` rollback script | repo | 0 | fields, links, audits unchanged | none | cleanup rows 0 |
| Production Day 6 runtime script | repo | 0 | 83 assertions passed | none | cleaned synthetic DB rows/object |
| Production certificate HTML/RSC privacy script | repo | 0 | HTML 200, RSC 200 `text/x-component` | none | cleaned synthetic DB rows |
| Banner compensation script | repo | 0 | forced failure compensated object and preserved old banner | none | cleaned synthetic DB rows/objects |
| Storage snapshot cleanup script | repo | 0 | removed 6 exact review-created leaked objects | n/a | final storage matched pre-snapshot |
| DB residue query | repo | 0 | 0 review nodes/users/audits/certificates | n/a | none |
| Final `git diff --check` | repo | 0 | clean | n/a | none |

Database target was verified without printing credentials: host `localhost`, port `5433`, database
`boostmyskills_local`.

## 15. Finding-resolution matrix

| Finding | Severity | Correction files | Source evidence | Automated evidence | Integration evidence | Production evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D6-CX-001 | High | `nodes.ts`, `projects.ts`, integration tests | Project alone uses `active_visible`; children default draft | typecheck/lint/admin unit | 214 admin checks | 83 runtime checks, no Project publish | RESOLVED |
| D6-CX-002 | Medium | `programmes.ts`, integration tests | one transaction plus `RollbackSignal` | typecheck/lint | invalid/create/update/audit/link failure checks | invalid create/update runtime rollback | RESOLVED |
| D6-CX-003 | Medium | completion note | authoritative correction section | n/a | n/a | independent demo now passes | RESOLVED |
| D6-CX-004 | Low | completion note | package script count verified | `verify:all` pass | n/a | n/a | RESOLVED |

## 16. New-scope review matrix

| Scope | Evidence | Result |
| --- | --- | --- |
| `InitialNodeState` trust boundary | caller search, action parsing, runtime FormData smuggling tests | PASS |
| Shared `isUuid` change | source, unit negatives, seeded Credential runtime link | PASS |
| `updateProgramme` rollback | source, targeted script, production runtime | PASS |
| Storage/test orphan behavior | snapshots, DB metadata query, exact cleanup, compensation retest | Informational limitation only |

## 17. Tests 1-61 final summary

Final count: **PASS 60, PARTIAL 1, FAIL 0, NOT RUN 0**.

Tests 1-60 are PASS based on source inspection, full regression commands, integration tests, production
runtime checks, storage checks, and certificate privacy checks. Test 61 is PARTIAL only because the
reviewable scope can prove no secret-like value was added in the reviewed diff, no secret was printed
by my commands, and source/docs do not contain detected credentials, but cannot prove what another
agent may have printed in a historical terminal session.

## 18. Demo steps 1-32 final matrix

Final count: **PASS 32, PARTIAL 0, FAIL 0, NOT RUN 0**.

| Steps | Result | Evidence |
| --- | --- | --- |
| 1-3 DB up, migrate, seed | PASS | `db:up`, `db:wait`, `migrate`, `seed:all` |
| 4 production app start | PASS | `next build` plus temporary `next start` |
| 5-17 Project/Credential create, draft invisibility, publish-only Credential visibility | PASS | production runtime, no Project publish call |
| 18-20 Credential hide/unhide | PASS | production runtime list/detail/player gate |
| 21-29 Programme create/link/draft/publish/hide/unhide | PASS | production runtime and integration |
| 30 anonymous/learner admin blocking | PASS | integration and source/action guard review |
| 31 Day 1-5 regression, player, certificates | PASS | `verify:all`, certificate HTML/RSC production privacy |
| 32 learner UI direction preserved | PASS | build, source, production page checks |

## 19. Findings

### D6-CXR-001 - Informational - Admin-content integration leaves ignored physical banner files

- Affected item: storage hygiene and test cleanup.
- Evidence: after admin-content integration executions, local storage increased from 22 to 28 objects;
  the six new `public/banner/*.png` files had no `files` rows.
- Expected: tests clean their own physical objects or a GC exists.
- Actual: ignored physical test artifacts can remain after DB cleanup.
- Impact: local disk/test hygiene only. Public serving still requires live metadata rows, tracked git
  state is unaffected, and final re-review cleanup removed the exact six files.
- Smallest remediation: add test cleanup or a future storage garbage-collection task.
- Re-review required: no.

No Critical, High, Medium, or Low unresolved findings remain.

## 20. Limitations and unverified items

- Test 61 cannot be proven for historical terminal output from other agents; this review verified only
  the current diff/source/docs and my own command output.
- Browser-click automation was not added because dependencies may not be installed. Production evidence
  used real `next start` HTTP and production services.
- Storage garbage collection remains future work. The final local-storage snapshot has no
  review-created residue.

## 21. Required fixes

None.

Day 6 implementation corrections are accepted. No further Claude fix is required for Day 6 based on
this re-review.

## 22. Tag/push decision

No tag was created. Nothing was pushed.

Creating the reviewed Day 6 tag and pushing are separate explicit actions, outside this re-review.
