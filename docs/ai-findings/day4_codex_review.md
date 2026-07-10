# Day 4 Codex Independent Review

## 1. Review metadata
- Date/time: 2026-07-10 21:43:03 +01:00.
- Repository path: `D:\boostmyskillsmain\Application`.
- Branch: `day4-player-mcq-olx-smoke`.
- Base SHA: `a623680004f1824b0fcac635d45b369750c65e4c`.
- HEAD SHA: `261c40c1a3f3f9db44db065dd989477f62d68469`.
- Implementation commit: `d193e08dbe4fac13c8e8728c266004758f0685c1`.
- Documentation commit: `261c40c1a3f3f9db44db065dd989477f62d68469`.
- Tag type and peeled target: `refs/tags/day4-player-mcq-olx-smoke` is an annotated tag object `4c24ee2e963ed825bb2140a2f4a28588693bc610`; peeled target is `261c40c1a3f3f9db44db065dd989477f62d68469`.
- Initial working-tree state: clean (`git status --short` empty) before review.
- Reviewer scope: independent senior engineering/security review of `a623680004f1824b0fcac635d45b369750c65e4c..261c40c1a3f3f9db44db065dd989477f62d68469`, source, SQL, tests, docs, generated output, database behavior, and live local route behavior. No implementation code was modified.

## 2. Executive verdict
- Verdict: NO-GO.
- Rationale: The main MCQ grading, answer-key secrecy, attempt-limit/concurrency, progress, migration, normal seed path, live player pages, and Day 1-3 regressions were independently verified and mostly work. However, three release-blocking P2 issues remain: the player composes credential-slug authorization and unit authorization without proving the unit belongs to the requested credential, the Day 4 seed can falsely succeed when its Day 3 target units are absent, and the OLX smoke parser reports malformed XML as a successful MCQ parse. These are acceptance and integrity gaps for Day 4 and block a GO.
- Finding counts: P0=0, P1=0, P2=3, P3=2.

## 3. Repository and commit verification
- Repository provenance: `git rev-parse --show-toplevel` returned `D:/boostmyskillsmain/Application`.
- Branch: `day4-player-mcq-olx-smoke`.
- Clean/dirty state before review: clean.
- Actual HEAD: `261c40c1a3f3f9db44db065dd989477f62d68469`.
- Base ancestry: `a623680004f1824b0fcac635d45b369750c65e4c` is an ancestor of HEAD.
- Commit order: `d193e08 Day 4 learner player MCQ scoring and OLX smoke` followed by `261c40c Document Day 4 completion`.
- Tag verification: tag is annotated; peeled target equals final HEAD. The branch and tag share the same name, so tag checks used explicit `refs/tags/day4-player-mcq-olx-smoke` where needed.
- Diff scope: 35 files changed in the implementation commit; the documentation commit changes only `docs/ai-findings/day4_completion_note.md`.
- Historical migrations: `001_core_schema.sql` and `002_day3_enrolment_progress.sql` were not modified in the Day 4 diff.
- Generated/secret artifacts: no generated build output, `.local-storage`, dependency directory, database dump, or secret file is committed in the Day 4 range.
- Claude Git claims: accurate for path, branch, base, implementation commit, documentation commit, final HEAD, annotated tag, and peeled target.

## 4. Commands executed
| Command | Result | Exit status | Assertion count | Notes/environment details |
| --- | --- | ---: | ---: | --- |
| `git rev-parse --show-toplevel` | PASS | 0 | n/a | Confirmed expected checkout. |
| `git status --short` | PASS | 0 | n/a | Initially clean. |
| `git branch --show-current` | PASS | 0 | n/a | `day4-player-mcq-olx-smoke`. |
| `git rev-parse HEAD` | PASS | 0 | n/a | `261c40c1a3f3f9db44db065dd989477f62d68469`. |
| `git show-ref --tags day4-player-mcq-olx-smoke` | PASS | 0 | n/a | Tag object exists. |
| `git cat-file -t refs/tags/day4-player-mcq-olx-smoke` | PASS | 0 | n/a | `tag`. |
| `git rev-parse "day4-player-mcq-olx-smoke^{}"` | PASS | 0 | n/a | Peeled to HEAD; Git warned about branch/tag name ambiguity. |
| `git merge-base --is-ancestor a623680... HEAD` | PASS | 0 | n/a | Base is ancestor. |
| `git diff --check a623680...HEAD` | PASS | 0 | n/a | No whitespace errors. |
| `npm run migrate` | PASS | 0 | n/a | 001/002/003 skipped as already applied. |
| `npm run seed:all` | PASS | 0 | n/a | Day 1, redirects, Day 3, Day 4 seeds ran; DB query verified 3 Day 4 payload units. |
| Direct DB query after seed | PASS | 0 | n/a | MC01 reading/video/MCQ payloads present; MCQ has 2 questions and 2 server-side key entries; `answers` is JSONB. |
| `npm run typecheck` | PASS | 0 | n/a | `tsc --noEmit`. |
| `npm run lint` | PASS | 0 | n/a | `eslint .`. |
| `npm run test:all` | PASS after sandbox rerun | 0 | 13 + 9 + 47 + 21 + 19 + 17 + 25 | First sandboxed run was blocked by EPERM creating `.local-storage/__test__`; escalated rerun passed. |
| `npm run itest` | PASS | 0 | 35 + 21 + 33 + 17 + 10 + 16 | Enrolment, progress, storage, action, profile, migration integration suites. |
| `npm run test:reading` | PASS | 0 | 23 | Sanitizer checks. |
| `npm run test:youtube` | PASS | 0 | 18 | Existing tests do not cover playlist/channel with unrelated `v`. |
| `npm run test:olx-map` | PASS | 0 | 13 | Storage key mapping checks. |
| `npm run itest:player` | PASS | 0 | 20 | Player service integration. Does not cover mismatched slug/unit when enrolled in both credentials. |
| `npm run itest:mcq` | PASS | 0 | 23 | Server grading, attempt persistence, limit, concurrency. |
| `npm run olx:smoke` | PASS | 0 | 5 | MC03, MC10_RESSKILL, MC36; report rewrite produced no Git diff. |
| `npm run storage:smoke` | PASS | 0 | 17 | Local provider and private PDF mapping. |
| `npm run build` | PASS | 0 | n/a | Next build emitted `/learn/[credentialSlug]` and `/learn/[credentialSlug]/[unitId]`; production local-auth fail-closed warnings expected. |
| `npm run verify:all` | PASS | 0 | aggregate | Re-ran aggregate verification successfully. |
| Isolated fresh DB schema check | PASS | 0 | n/a | Applied 001/002/003 then all seeds in a temp schema; got 3 Day 4 payload units and 8 Day 4 assessment columns. |
| Isolated upgrade DB schema check | PASS | 0 | n/a | Applied 001/002 + Day 1-3 seeds, then 003 + Day 4 seed in a temp schema; same results. |
| Missing-Day-3 seed check | FAIL behavior reproduced | 0 | n/a | Day 4 seed SQL committed with 0 payload units when target Day 3 units were absent. |
| Targeted YouTube checks | PARTIAL | 0 | n/a | Evil subdomain/userinfo rejected; `/channel?...&v=` and `/playlist?...&v=` accepted. |
| Targeted OLX malformed XML check | FAIL behavior reproduced | 0 | n/a | Malformed problem XML returned `ok:true` and counted as MCQ. |
| Built artifact answer-key search | PASS | 0/1 | n/a | `.next/static` had no answer-key markers; `.next/server/app/learn` contains server-only grading code as expected. |
| Live dev-server route checks on port 3124 | PASS/PARTIAL | 0 | n/a | Anonymous -> `/local-auth`; learner entry -> first unit; non-enrolled admin -> course detail; reading/video/MCQ pages render without answer-key markers. |

## 5. Claude claim reconciliation
| Claim | Status | Evidence | Notes |
| --- | --- | --- | --- |
| Course player exists at `/learn/[credentialSlug]/[unitId]`. | VERIFIED | Build route table and live dev request. | Dynamic route emitted and served. |
| Access requires active enrolment. | VERIFIED | `getCredentialPlayer`, `getUnitForLearner`, `itest:player`, live non-enrolled redirect. | Unit access checks active enrolment in the unit's credential. |
| Anonymous users go to `/local-auth`. | VERIFIED | Live `/learn/...` anonymous returned 307 `/local-auth`. | `/admin` anonymous returns `/forbidden`, consistent with Day 2 admin guard. |
| Non-enrolled users go to `/courses/[slug]`. | VERIFIED | Live admin cookie without enrolment returned 307 `/courses/advanced-design-of-sustainable-cities`. | |
| Full credential/project/section/subsection/unit visibility is enforced. | PARTIALLY VERIFIED | Visibility CTE, `itest:player`, `itest:progress`. | Route slug-to-unit ancestry is not enforced; see D4-CODEX-001. |
| Reading HTML uses allow-list sanitization. | VERIFIED | `sanitizeHtml.ts`, `test:reading`, live reading HTML. | Custom regex sanitizer remains future hardening risk but passed tested payloads. |
| YouTube embeds are generated from validated IDs. | PARTIALLY VERIFIED | `youtube.ts`, `test:youtube`, live video page. | Playlist/channel URLs with unrelated `v` are accepted; see D4-CODEX-004. |
| Arbitrary iframe and non-YouTube URLs are rejected. | VERIFIED | Existing and targeted YouTube tests. | Evil subdomain/userinfo rejected. |
| MCQ answer keys never reach learner. | VERIFIED | Safe serializer, build static search, live HTML/RSC checks, `itest:mcq`. | Server bundle contains answer-key code as expected, not browser-delivered static. |
| Grading occurs only on server. | VERIFIED | `submitMcqAttempt`, `gradeMcqAttemptOnServer`, client component only submits selected ids. | |
| Unexpected client fields are discarded. | VERIFIED | `normaliseSubmittedAnswers`, `itest:mcq` wrong answers plus client `passed:true` still failed. | Unknown question/option are dropped safely rather than accepted. |
| Attempt enforcement uses transaction, advisory lock, unique index. | VERIFIED | `mcq.ts`, migration, `itest:mcq`. | |
| Concurrent double submission creates exactly one attempt. | VERIFIED | `itest:mcq` `Promise.all` and post-query. | Uses actual DB operations through pooled clients. |
| Assessment attempts are stored. | VERIFIED | `itest:mcq` and migration. | Stored `answers` exclude key. |
| Progress updates reuse Day 3 services. | VERIFIED | `markUnitProgress` used for passing MCQ and reading/video completion; tests passed. | Failed attempts use guarded upsert directly in same transaction. |
| Programme progress remains correct. | VERIFIED | `test:progress`, `itest:progress`, aggregate verify. | |
| Migration 003 is additive and idempotent. | VERIFIED | Source, rerun skip, isolated fresh/upgrade schema checks. | |
| Day 4 seed is additive and idempotent. | PARTIALLY VERIFIED | Normal `seed:all` and isolated fresh/upgrade paths pass. | Missing Day 3 target rows cause false success; see D4-CODEX-003. |
| OLX smoke uses MC10, MC03, and MC36. | VERIFIED | `olx:smoke` output and `day4_olx_smoke_report.md`. | |
| OLX smoke runs without extraction or DB import. | VERIFIED | Source and smoke run. | Parser is in-memory. |
| Storage/static mapping is traversal-safe and private by default. | VERIFIED | `test:olx-map`, `storage:smoke`, source. | |
| Day 1-3 tests still pass. | VERIFIED | `test:all`, `itest`, `verify:all`. | |
| Typecheck, lint, build, migrations, seed, OLX smoke, storage smoke pass. | VERIFIED | Commands above. | |
| Manual route behavior matches report. | PARTIALLY VERIFIED | Live route checks reproduced core behavior. | Completion note claims are broadly accurate, but it omits the route slug/unit mismatch. |
| No secrets or generated artifacts were committed. | VERIFIED | Diff scope, status, secret/path scan by review. | `.next` and `.local-storage` ignored/untracked only. |
| No Day 5+ work was added. | VERIFIED | Diff review. | No certificate/admin-builder/upload/deployment scope creep found. |

## 6. Findings
### P0 findings
None.

### P1 findings
None.

### P2 findings
#### D4-CODEX-001 - P2 - Player route does not bind the requested unit to the requested credential slug
- Affected requirement: player authorization, credential-to-unit ancestry, IDOR review.
- Affected files/lines: `app/learn/[credentialSlug]/[unitId]/page.tsx:35-50`, `app/learn/[credentialSlug]/actions.ts:16-26`, `app/learn/[credentialSlug]/actions.ts:36-56`, `lib/player/getUnitForLearner.ts:91-95`, `lib/player/playerData.ts:78-100`.
- Technical explanation: the unit page first authorizes the URL credential by calling `getCredentialPlayer(user.id, credentialSlug)`, then separately authorizes the supplied `unitId` by calling `getUnitForLearner(user.id, unitId)`. `getUnitForLearner` checks visibility/enrolment against the unit's own nearest credential, but it does not know or verify the URL credential slug. If a learner is enrolled in credential A and credential B, `/learn/<slug-A>/<unit-from-B>` passes both independent checks. The page then renders credential A's sidebar/breadcrumb and B's unit content, and `markUnitOpened`/attempt lookups operate on B's unit.
- Security/data/correctness impact: no cross-learner or non-enrolled data leak was found, but the Day 4 route fails the required credential-to-unit ancestry boundary. It can mix content/progress from one credential into another credential's player context and server actions can redirect/revalidate under the spoofed slug while writing progress/attempts for the unit's real credential.
- Reproduction/evidence: targeted fixture check enrolled one learner in two credentials. `getCredentialPlayer(learner, slugA)` returned true; `getUnitForLearner(learner, unitB)` returned true with `unitCredentialMatchesRequested:false` and `unitActualCredentialIsB:true`. Existing `itest:player` does not cover this case.
- Why existing tests did not catch it: tests only verify not-enrolled denial and hidden ancestor denial for one fixture credential. They do not create two accessible credentials and request a unit from B under A's slug.
- Minimum safe remediation: require an expected credential id/slug in unit read/write services, or after `getUnitForLearner` verify `access.unit.credentialId === player.credential.id` before rendering, marking opened, reading attempts, or accepting actions. Server actions should resolve `credentialSlug` server-side and reject when `unitId` is not a descendant of that credential before invoking `markReadingOrVideoComplete` or `submitMcqAttempt`.
- Regression test to add: integration test with learner enrolled in A and B: `/learn/A/<unitB>` and direct `submitMcqAction`/`markCompleteAction` with `credentialSlug=A, unitId=unitB` must reject and must not write progress/attempts for B under A context. Also test enrolled-in-A-only with unitB remains denied.
- Blocks Day 4 GO: yes.

#### D4-CODEX-002 - P2 - OLX parser reports malformed XML as a successful MCQ parse
- Affected requirement: OLX smoke review, malformed XML must fail non-zero or explicit failure.
- Affected files/lines: `lib/olx/parser.ts:156-166`, `lib/olx/parser.ts:273-296`, `scripts/olx-smoke.mts:132-147`.
- Technical explanation: `parseProblem` uses regexes to count response and choice tags. `parseOlx` sets `result.ok = true` after iterating entries and does not validate XML well-formedness. A malformed problem XML such as `<problem><multiplechoiceresponse><choice correct="true">A` returns `ok:true`, `problems:1`, `mcqProblems:1`, and no error.
- Security/data/correctness impact: the Day 4 OLX smoke can produce misleading success for malformed XML and count invalid content as MCQ coverage. This weakens the early OLX evidence required for the milestone. This is not a full import-pipeline RCE/XXE issue because the parser does not execute XML and does not import to DB.
- Reproduction/evidence: targeted check called `parseOlx('malformed', [{ path: 'sample/course/problem/bad.xml', bytes: '<problem><multiplechoiceresponse><choice correct="true">A' }])`; output was `ok:true`, `problems:1`, `mcqProblems:1`, `error:null`.
- Why existing tests did not catch it: `olx:smoke` only uses the provided valid archives and asserts positive counts. No malformed XML fixture is exercised.
- Minimum safe remediation: use a non-networking XML parser that reports parse errors, or add a strict well-formedness gate for XML entries before regex summarization. Treat malformed XML as `ok:false` for that sample and make `olx:smoke` exit non-zero when a malformed expected sample is supplied.
- Regression test to add: a unit test with malformed `problem/*.xml` and malformed `course/*.xml` must assert `ok:false` or explicit sample error, and `olx:smoke` must fail when a required representative archive cannot be parsed correctly.
- Blocks Day 4 GO: yes.

#### D4-CODEX-003 - P2 - Day 4 seed can falsely succeed when Day 3 target units are missing
- Affected requirement: Day 4 seed review, missing existing Day 3 unit must cause detectable failure rather than false success.
- Affected files/lines: `db/seeds/day4_unit_content_seed.sql:27-45`, `db/seeds/day4_unit_content_seed.sql:49-57`, `db/seeds/day4_unit_content_seed.sql:61-92`, `scripts/seed-day4.mjs:30-45`.
- Technical explanation: the seed SQL performs three `UPDATE content_nodes ... WHERE id = ...` statements and commits regardless of affected row count. The runner queries the three ids afterward and prints whatever rows exist, but it never asserts that all three rows were found and populated.
- Security/data/correctness impact: `npm run seed:day4` can exit successfully while attaching zero Day 4 content if Day 3 units are missing or malformed. The supported full `seed:all` path works, but the Day 4 seed command itself can produce a false green result.
- Reproduction/evidence: isolated temp schema with migrations 001/002/003 and only the Day 1 seed, then `day4_unit_content_seed.sql`, completed without SQL error and produced `payload_units:0`.
- Why existing tests did not catch it: normal `seed:all` includes Day 3 first; no negative seed-prerequisite test exists.
- Minimum safe remediation: make `seed-day4.mjs` verify exactly three target rows after execution and fail non-zero if any are missing or lack the expected payload. Prefer SQL `RETURNING`/row-count assertions or a post-seed validation query that checks reading/video/MCQ payload shape.
- Regression test to add: isolated schema test where Day 4 seed is run before Day 3 units; it must fail non-zero and leave no misleading success output. Add a positive test for the normal Day 1-3 to Day 4 upgrade path.
- Blocks Day 4 GO: yes.

### P3 findings
#### D4-CODEX-004 - P3 - YouTube parser accepts channel/playlist URLs when a `v` parameter is present
- Affected requirement: YouTube validation review.
- Affected files/lines: `lib/player/youtube.ts:51-55`, `tests/youtube.check.mjs:31-39`.
- Technical explanation: after host allow-listing, the parser accepts any `v` query parameter before checking path kind. This means `https://www.youtube.com/channel/UCabcdef?v=80oaiSnybPc` and `https://www.youtube.com/playlist?list=PL12345678901&v=80oaiSnybPc` resolve to `80oaiSnybPc` even though the route is not a watch URL.
- Impact: limited content-correctness and validation strictness issue. It does not allow arbitrary iframe HTML or non-YouTube hosts, and the embed URL is still built from a validated 11-character ID.
- Evidence: targeted checks returned `80oaiSnybPc` for both channel-with-v and playlist-with-v URLs; evil subdomain/userinfo returned null.
- Minimum safe remediation: only read `v` when `url.pathname === '/watch'` (or another explicitly supported video path). Add rejection tests for `/channel`, `/playlist`, and unrelated paths with `v`.
- Blocks Day 4 GO: no by itself, but should be fixed with the P2 items.

#### D4-CODEX-005 - P3 - Completion note uses self-referential documentation commit/tag text instead of the actual SHA
- Affected requirement: documentation accuracy.
- Affected files/lines: `docs/ai-findings/day4_completion_note.md:8-9`, `docs/ai-findings/day4_completion_note.md:252-253`.
- Technical explanation: the note records the implementation SHA accurately but describes the documentation follow-up commit and tag target as `this documentation commit` / `the documentation follow-up commit` rather than the actual SHA `261c40c1a3f3f9db44db065dd989477f62d68469`.
- Impact: small documentation precision issue. Git reality is correct and the tag peels to HEAD.
- Evidence: `git show -s` confirms the documentation commit SHA; `rg` shows the self-referential text.
- Minimum safe remediation: replace the self-referential text with `261c40c1a3f3f9db44db065dd989477f62d68469` and state the annotated tag target explicitly.
- Blocks Day 4 GO: no.

## 7. Acceptance-criteria matrix
| Area | Result | Evidence/notes |
| --- | --- | --- |
| Day 1 regression | PASS | `test:all`, live `/courses`, visibility checks. |
| Day 2 regression | PASS | Admin guard, redirects, live `/terms` 301 to `/tos`, `/admin` anonymous/learner denial. |
| Day 3 regression | PASS | Enrolment/progress/storage unit and integration suites. |
| Player authorization | FAIL | Enrolment gating works, but slug-to-unit ancestry fails; D4-CODEX-001. |
| Ancestor visibility | PASS | Shared CTE and integration tests for hidden credential/project. |
| Reading safety | PASS | Sanitizer tests and live HTML check; no script/alert in rendered output. |
| Video safety | PARTIAL | Safe embed generation works; path-specific URL validation gap D4-CODEX-004. |
| MCQ answer secrecy | PASS | Safe serializer, static bundle search, live HTML/RSC checks, stored attempts check. |
| Server-side grading | PASS | Service code and `itest:mcq`. |
| Attempt persistence | PASS | `assessment_attempts` rows verified by integration tests. |
| Concurrency and limits | PASS | Advisory lock, transaction, unique index, and concurrent test passed. |
| Progress | PASS | Reading/video completion, MCQ pass/fail semantics, Day 3 rollups. |
| OLX smoke | FAIL | Representative samples pass, but malformed XML false-success blocks trust; D4-CODEX-002. |
| Storage/static mapping | PASS | Private PDF planned keys, traversal neutralization, local storage smoke. |
| Documentation | PARTIAL | Completion note broadly accurate but omits actual doc SHA and does not mention blocking gaps. |
| Out-of-scope compliance | PASS | No Day 5+ certificate/admin builder/upload/deployment features added. |

## 8. Security review
- Authentication: server-derived through `getCurrentUser`; local auth fails closed in production; live anonymous `/learn` redirects to `/local-auth`.
- Enrolment: active enrolment is checked for player tree and unit service access.
- IDOR: non-enrolled access and hidden ancestor access are denied. Cross-credential slug/unit binding is incomplete when a learner is enrolled in both credentials (D4-CODEX-001).
- Visibility: `VISIBLE_CTE` enforces published/visible/not-deleted for node and `contains` ancestors; tested in Day 1/3 and Day 4 suites.
- HTML/XSS: sanitizer removes active elements/attributes and tested representative payloads; live reading body had no script/alert and used rel-protected external link.
- YouTube/embed validation: arbitrary iframe, non-YouTube, evil subdomain, and userinfo hosts rejected; channel/playlist with `v` accepted too broadly (D4-CODEX-004).
- Answer leakage: no learner-delivered static bundle markers; live MCQ HTML/RSC contained question/options but no key markers; server bundle contains server-only grading code as expected.
- Grading trust boundary: browser submits selected option ids only; server normalizes and grades against DB-held answer key; client `score`/`passed` ignored.
- Attempt race handling: transaction, advisory xact lock, count/insert inside transaction, unique `(user_id,node_id,attempt_number)` backstop; concurrent test passed.
- Learner isolation: attempts/progress queries are scoped by server-derived user id; tests prove another learner sees 0% and cannot mutate progress without enrolment.
- Storage privacy: PDFs private by default; `getPublicUrl` rejects private local keys; no real B2/AWS credential required.
- Secret scanning: no secret files or values committed in Day 4 diff; `.env` values were not printed.

## 9. Database review
- Migration: `003_day4_assessment.sql` is additive, uses `ADD COLUMN IF NOT EXISTS`, adds coherent grading columns, trigger, and indexes, and preserves existing unique attempt constraint.
- Seed: normal and isolated fresh/upgrade paths work; missing Day 3 target rows are not detected (D4-CODEX-003).
- Transaction boundaries: migration runner strips outer migration transaction wrappers and applies body plus `schema_migrations` atomically; integration test covers rollback.
- Constraints/indexes: existing assessment unique constraint supports attempt numbering; Day 4 adds user/node and credential indexes.
- Fresh path: isolated schema `001 -> 002 -> 003 -> all seeds` passed.
- Upgrade path: isolated schema `001/002 + Day 1-3 seeds -> 003 + Day 4 seed` passed.

## 10. OLX and storage smoke review
- Exact sample results: `MC03` 3 chapters, 9 sequentials, 33 verticals, 18 video, 6 html, 52 MCQ, 6 PDF refs; `MC10_RESSKILL` 6 chapters, 15 sequentials, 47 verticals, 31 video, 59 MCQ; `MC36` 4 chapters, 15 sequentials, 26 verticals, 12 video, 10 html, 23 MCQ, 23 unsupported, 10 PDF refs.
- Parser safety: archives are read in memory and path validation rejects traversal during extraction; no DB import occurs.
- Unsupported-content behavior: MC36 discussion/tabs are preserved as unsupported placeholders in the smoke report.
- Static-key mapping: `/static/*.pdf` maps to `courses/<slug>/assets/<name>-<hash>.pdf`, private policy.
- Private/public behavior: storage smoke proved public banner URL, private PDF no public URL, signed local read URL, deterministic keys, and temp-root cleanup.
- Blocking caveat: malformed XML can still be counted as successful MCQ smoke coverage (D4-CODEX-002).

## 11. Documentation accuracy
- Start review: repository path, base branch/commit, baseline state, Day 3 state, and OLX sample availability are consistent with Git/source reality. Some proposed test filenames differ from final names, but that section is explicitly proposed Day 4 work.
- Completion note: broadly accurate for implementation summary, commands, normal seed path, answer-key secrecy, live route behavior, and known limitations. It is incomplete because it does not mention D4-CODEX-001/002/003 and uses self-referential text for the documentation SHA/tag target.
- OLX report: matches the rerun `olx:smoke` output for MC03, MC10_RESSKILL, and MC36. It overstates parser failure behavior by not distinguishing malformed XML from malformed/unreadable archives.
- Contradicted/material claims: Day 4 seed robustness and OLX malformed XML behavior are materially weaker than claimed/required.

## 12. Must-fix items before GO
1. Bind every player read/write to the requested credential slug/id, and add mismatch tests for learner enrolled in both credentials.
2. Make OLX XML malformed-input handling explicit and failing, and add malformed XML smoke/unit coverage.
3. Make `seed:day4` fail non-zero when the three expected Day 3 units are absent or not populated after the seed.

## 13. Non-blocking recommendations
1. Tighten YouTube URL parsing so `v` is accepted only on supported video paths such as `/watch`, not `/channel` or `/playlist`.
2. Replace self-referential completion-note commit/tag text with the concrete documentation commit SHA.
3. Consider replacing the custom HTML sanitizer with a well-maintained parser/sanitizer library before broadening authored-content trust, even though current representative XSS checks pass.

## 14. Re-review instructions
If NO-GO:
- Expected files to change: `app/learn/[credentialSlug]/[unitId]/page.tsx`, `app/learn/[credentialSlug]/actions.ts`, likely `lib/player/getUnitForLearner.ts` or a new ancestry helper, `lib/player/youtube.ts`, `lib/olx/parser.ts`, `scripts/olx-smoke.mts`, `db/seeds/day4_unit_content_seed.sql` and/or `scripts/seed-day4.mjs`, tests under `tests/` and `tests/integration/`, and `docs/ai-findings/day4_completion_note.md`.
- Commands to rerun: `npm run migrate`, `npm run seed:all`, `npm run typecheck`, `npm run lint`, `npm run test:all`, `npm run itest`, `npm run test:reading`, `npm run test:youtube`, `npm run test:olx-map`, `npm run itest:player`, `npm run itest:mcq`, `npm run olx:smoke`, `npm run storage:smoke`, `npm run build`, `npm run verify:all`.
- Adversarial checks to repeat: two-credential slug/unit mismatch for page and actions; malformed XML `problem/*.xml`; `seed:day4` without Day 3 unit rows; YouTube `/channel?...&v=` and `/playlist?...&v=`; `.next/static` and live HTML/RSC answer-key searches.
- Suggested re-review diff range: `261c40c1a3f3f9db44db065dd989477f62d68469..HEAD` after fixes, while preserving the original Day 4 review range context.
