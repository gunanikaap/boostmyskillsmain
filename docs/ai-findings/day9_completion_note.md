# Day 9 Completion Note — Export, Migration Dry-Run, Redirects, SEO

**Date:** 2026-07-16 · **Branch:** `day9-export-migration-redirects` · **Base:** `ca48f6b` (Day 8 accepted) · **Status:** UNCOMMITTED, ready for Codex review

> **US-L-04 remains blocked/post-Day-10. Day 9 proves dry-run tooling and mapping design only.**
>
> **Day 9 proves local OLX export/re-import mechanism only. Full UAT-to-PROD promotion requires UAT export, PROD import, and verification after environment access is available.**

## 1. Objective

Build the Day 9 readiness layer: expand URL/certificate redirect preservation; add deterministic read-only migration dry-run tooling; add a narrow OLX export for supported Micro Credentials and verify it locally by re-import; add `sitemap.xml` and `robots.txt`; and document every blocker requiring real source data, Clerk approval, or UAT/Production access.

Mechanism proof and readiness only — **not** production migration, **not** UAT→PROD acceptance, **not** a real learner migration.

## 2. Baseline state (measured before any change)

- **Repository-root correction:** the brief names `D:\boostmyskillsmain` as the repo root. **That is not a git repository.** The actual repo — and the only implementation target — is `D:\boostmyskillsmain\Application`. All sibling folders are read-only reference.
- **Initial working tree: CLEAN** (`git status --short` empty). Verified independently; the user's statement matched.
- **Day 8 verdict: GO** (`day8_codex_rereview.md`: *"GO WITH NON-BLOCKING FOLLOW-UPS… no Critical or High issue"*). Verified: `refs/tags/day8-olx-safe-import-reviewed^{commit}` = `9e429a7`; `git diff --stat 9e429a7..ca48f6b` touches **documentation only**, so the code at HEAD is exactly the reviewed code.
- **No stop condition triggered.**

| Check | Baseline | Final |
|---|---|---|
| `npm run typecheck` | PASS (exit 0) | **PASS (exit 0)** |
| `npm run lint` | PASS (exit 0) | **PASS (exit 0)** |
| `npm run verify:all` | PASS — exit 0, **1642 assertions** | **PASS — exit 0, 2213 assertions** |
| `npm run build` | (deferred) | **PASS (exit 0)** |

**+571 new checks, zero regressions.**

*(Figures below are the FINAL post-Codex-review numbers, re-measured at closeout. The pre-review handoff reported 49 files / +6894 / −2 / 2171 assertions; Codex's fixes and its review report account for the difference.)*

## 3. Files changed

**51 files, +7375 / −7** (plus `day9_codex_review.md` and this note, which were untracked at review time — 53 paths committed in total).

**Four** existing tracked files were modified:

| File | Change |
|---|---|
| `lib/admin/content/audit.ts` | **+4 lines.** Additively extended the `AuditAction` union with `olx_export_succeeded` / `olx_export_failed`. No Day 8 action altered. |
| `package.json` | **+11 lines.** New scripts; new suites appended to `verify:all`. No existing script changed. |
| `lib/olx/import/courseParser.ts` | **PRIOR-DAY compatibility fix (D9-FIX-001).** One XML-entity decode pass for user-visible text/attributes. The only Day 1–8 source change in this commit. |
| `tests/olx-course-parser.check.mts` | Day 8 regression coverage for the entity fix (49 checks). |

**New (47):** `lib/redirects/*` (7) · `lib/migration/*` (5) · `lib/olx/export/*` (6) · `lib/seo/*` (3) · `app/*` route handlers (8) · `scripts/*` (4) · `tests/*` (6) · `docs/ai-findings/*` (8, plus the 2 review-time docs).

**Day 1–8 logic is otherwise untouched.** `validateRedirectTarget.ts`, `resolveRedirect.ts`, `app/terms/route.ts`, `day2_redirects_seed.sql`, `archiveSafety.ts`, `guard.ts`, `visibility.ts` and all Day 1–8 migrations/seeds are unchanged. The single deliberate exception is `courseParser.ts` (D9-FIX-001), which is documented above and in `day9_codex_review.md`.

## 4. Schema changes

**NONE. No migration was added.** The existing schema was sufficient:

| Need | Existing thing reused |
|---|---|
| Redirects | `redirects` (old_path UNIQUE, redirect_type CHECK 301/302/307/308) |
| Export jobs | `admin_jobs` + a **new `job_type` value** `'olx_export'`; summary in `result` jsonb |
| Export archive | `files` via the storage adapter, under the **existing** `olx_archive` file class (already `private`, already accepts gzip) |
| Audit | `audit_events` |
| Source identity | `content_nodes.metadata.source` (the convention Day 8 established) |

**Documented prerequisite for a future real migration (deliberately NOT added):** `metadata->'source'->>'source_id'` has no unique index. A real migration needs one additive migration creating a partial UNIQUE index on that expression. Day 9 does not add it — no migration is being performed and the index would be dead weight until one is.

## 5. Package / dependency changes

**No dependency added or removed.** The tar writer uses `node:zlib` only; XML is built with a hand-rolled, fully-tested escaper (the project's only XML dependency, `fast-xml-parser`, is a *parser*; its builder is unused).

New scripts: `redirects:import`, `redirects:check`, `migration:dry-run`, `olx:export`, `test:redirect-planner`, `itest:redirects-import`, `test:migration-dry-run`, `test:olx-export`, `itest:olx-export`, `itest:seo`.

## 6. Redirect implementation

Extends — never replaces — the Day 2 resolver.

- `redirectCatalogue.ts` — **real evidence**, machine-extracted from the 2026-06-30 live audit: 80 course keys, 13 programme UUIDs, 9 public routes, legal aliases, auth routes. Nothing retyped by hand, nothing invented.
- `redirectPlanner.ts` — **pure**; resolves against an injected snapshot of effectively-visible nodes. Handles loops, cycles, chains (`A→B→C` ⇒ `A→C`), duplicates.
- `redirectRepository.ts` — writer that **re-validates** target/status/loop at the DB boundary, so the planner cannot be bypassed. Visible-node queries reuse the shared `VISIBLE_CTE`.
- `redirectImporter.ts` — `buildRedirectPlan()` is read-only; `applyRedirectPlan()` is the only writer.
- `legacyRedirectHandler.ts` + 6 thin route files.

**Applied locally:** `inserted: 5, updated: 0, unchanged: 1`; re-run ⇒ `0/0/6` (**idempotent**). `npm run redirects:check` — all **7** rows resolve safely, no loops, no chains.

**6 planned / 93 unresolved** — and the unresolved number is the point:

| Category | Mapped | Unresolved |
|---|---:|---|
| Legal aliases | 2 | 0 |
| Programme UUID | **1 of 13** (exact title match, real evidence) | 12 |
| Auth | 3 | 1 (`/reset` — Clerk) |
| **Course about** | **0 of 80** | **80** |

**All 80 course URLs are unresolved because the legacy-course → Micro-Credential mapping decision does not exist (B4).** That is the honest outcome, not a tooling gap: the moment the decision exists, `npm run redirects:import` maps them with no code change.

**Why `code` is not a matching key — a real near-miss caught:** local MP2 is *"Urban Mobility Transitions (Draft)"*; audit MP2 is *"Decarbonization Strategies and Social Innovation for Cities and Communities"*. Matching on code alone would have produced a **confidently wrong** redirect. A test locks this in.

**Two corrections to the brief's assumptions:** programme URLs are `/dashboard/programs/<uuid>` (login-protected), **not** a public `/programs/<uuid>`; and `/terms` + `/terms-and-conditions` are **404 on the legacy site** — new aliases, not preserved URLs.

**Why narrow route handlers, not middleware or a root catch-all:** `pg` is Node-only (Day 7 settled this); a Server Component's `redirect()` can only emit 307/308 whereas the table stores an exact **301/302**; and a root catch-all would replace Next's styled 404 for the whole site and run a DB query on every 404. Narrow prefixes keep unknown paths behaving exactly as before.

## 7. Verified over real HTTP (dev server, port 3099)

| Request | Result |
|---|---|
| `/terms`, `/terms-and-conditions` | **301** → `/tos` |
| `/login`, `/register` | **302** → `/local-auth` |
| `/logout` | **302** → `/` |
| `/dashboard/programs/a29219f6-…` | **301** → `/programs/sustainable-energy-technologies` |
| `/login?next=%2Fcourses` | 302 → `/local-auth?next=%2Fcourses` ✅ preserved |
| `/login?return=%2Fcourses` | 302 → `/local-auth?next=%2Fcourses` ✅ |
| `next=https://evil.example`, `//evil.example`, `/\\evil.example`, `/%252F%252Fevil.example`, `javascript:` | **all → bare `/local-auth`** ✅ rejected |
| `next=<evil>&return=%2Fcourses` | → bare `/local-auth` ✅ **fails closed** |
| `/courses/course-v1:DTU+MC27v1+2024_01/about` | **404** ✅ (unresolved, not guessed) |
| `/dashboard`, `/dashboard/programs/<unknown>`, `/nonexistent-page` | **404** ✅ |
| `/`, `/courses`, `/programs`, `/tos`, `/courses/<slug>`, `/programs/<slug>` | **200** ✅ Days 1–8 intact |
| `/robots.txt`, `/sitemap.xml` | **200**, correct content |

The exact stored status codes (301 vs 302) survive to the wire — the reason a route handler was required.

## 8. Migration dry-run implementation

`lib/migration/*` + `scripts/migration-dry-run.mts` + `npm run migration:dry-run`. **Read-only by construction.**

**Non-mutation is structural, not promised:** the module imports **no** `db/pool`, **no** `db/tx`, **no** Clerk client, **no** mail client, and contains no SQL write verb. A test reads the real import graph of `lib/migration/*.ts` and fails if anyone adds one. A module that cannot reach a client cannot call it.

**The central rule:** `UNAVAILABLE` (null) means no approved source data is available — **never `0`**. A `0` would read as "we looked and found none", a claim we cannot make about enrolments when no relational dump exists at all.

**What is genuinely real:** the 3 OLX archives are validated by the **Day 8 gate** and parsed by the **Day 8 parser** — derived counts, not quoted:

| Archive | Full course key | Sections/Subs/Units | R/V/M/Unsup | Live audit? |
|---|---|---|---|---|
| MC03 | `course-v1:UNIGE+SC-MC03+2026-T2` | 3/9/76 | 6/18/52/0 | **NO** |
| MC10_RESSKILL | `course-v1:UPV+MC10_RESSKILL+2026_T2` | 6/15/90 | 0/31/59/0 | YES |
| MC36 | `course-v1:UGA+MC36v1+2024_01` | 4/15/67 | 10/12/23/22 | YES |

*(MC36 reproduces the known Day 8 demo figures — a useful cross-check.)*

**Everything learner-side is `UNAVAILABLE`.** `analysis_outputs/integrated` holds **7 prose `.md` files and zero data files**; the 3.14 GiB Mongo archive is content-only and was **only `stat()`ed**, never read.

**A real defect found and fixed during this work:** the first implementation used the OLX `<course course="…">` attribute as the source id (`SC-MC03`) — only a course *number*, not unique across orgs/runs, and it does not join to the audited URLs. It now composes the full `course-v1:ORG+CODE+RUN` and returns `null` when any part is missing. Two of three archives now cross-reference to real live URLs — the check that exposed the bug.

**A finding for the employer:** MC03's OLX corresponds to **no live course**. Worth confirming before it is treated as migration scope.

## 9. OLX export implementation

`lib/olx/export/*` + `scripts/olx-export.mts` + `npm run olx:export -- <id-or-slug> [--dry-run]`.

- **`.tar.gz`, not `.zip`** — the Day 8 importer accepts only `.tar.gz`/`.tgz`; a ZIP could not be re-imported and the export would be unverifiable. The brief's ZIP path rules are applied to tar entries.
- **Own strict tar writer** — `tests/helpers/targz.mts` builds *hostile* archives by design, so production got a writer whose unsafe cases are **impossible**: only typeflags `0`/`5`, `linkname` always empty, and rejection of absolute paths, `..`, backslashes, drive letters, ADS `:`, control chars (by **codepoint**, per the repo's known gotcha), reserved names, and case-insensitive duplicates.
- **Deterministic** — fixed mtime/uid/gid, sorted entries ⇒ byte-identical archives.
- **Self-check** — every archive is re-validated through the **real Day 8 gate + parser before storage**, so the export cannot drift from the importer without a job failing loudly.
- **Privacy is structural** — the export path never joins to `users`, `enrollments`, `progress_records`, `assessment_attempts` or `certificates`. Tests assert against **raw decompressed bytes**.
- **Identity preserved** — a Day 8-imported credential re-exports under its original course key.
- Admin-only; private `olx_archive` storage; `admin_jobs` (`job_type='olx_export'`, invisible to Day 8 import queries); audit event.

**Live CLI demo:** `advanced-design-of-sustainable-cities` → succeeded, 1817 bytes, sha256 `8847875f…`, private file id, self-check passed, with **two correct real warnings** (a genuine 2-question MCQ truncated; a genuinely empty reading).

## 10. Export/re-import verification (Phase 5)

The **preferred** path was achievable, so the parser-only fallback was not needed: export → **re-import through the real Day 8 importer** → field-by-field comparison. **90 checks.**

Preserved: titles, section/subsection/unit counts, **order**, unit types, reading payload, video payload, MCQ prompt/options, and — the one that matters — **the correct answer still resolves to the right option text**.

The re-imported copy is **draft + hidden**, **not effectively visible** (independent recursive ancestor query returns 0), and both archives are **private** (`public_url` null).

Fixtures are isolated and removed in `finally`, deleting stored objects **through the storage provider** (adopting Day 8's D8-RR-004 point).

## 11. sitemap / robots

`app/sitemap.ts` + `app/robots.ts` (Next native conventions, thin wrappers over `lib/seo/buildSitemap.ts`). The legacy site's sitemap is a **`www.example.com` placeholder** and its robots.txt **404s** — both Scope §9 requirements.

- Content comes from `listPublishedCredentials()`/`listPublishedProgrammes()` — **the same functions `/courses` and `/programs` use**, so the ancestor-visibility rule cannot diverge. Draft, hidden, and hidden-ancestor nodes are excluded **structurally**.
- **`NEXT_PUBLIC_SITE_URL`, not `SITE_URL`** — it already exists, is already used by `verificationUrl.ts`; a second base-URL variable would let the certificate URL and the sitemap advertise **different origins**. **No `.env.example` change needed.**
- **Certificate URLs are disallowed from indexing** — the brief's *"unless explicitly approved"* resolved as **NOT approved**: a certificate names a real learner, and indexing would make their credential discoverable by name search. Verification links keep working for anyone holding them.
- Sitemap and robots share one disallow list and cannot contradict each other.

## 12. Test commands and exact outcomes

| Command | Result |
|---|---|
| `npm run typecheck` | **PASS** exit 0 |
| `npm run lint` | **PASS** exit 0 |
| `npm run build` | **PASS** exit 0 — `/robots.txt`, `/sitemap.xml`, `/login`, `/logout`, `/register`, `/terms-and-conditions`, `/dashboard/[…]`, `/courses/[slug]/[…]` all registered |
| `npm run verify:all` | **PASS** exit 0 — **2213 assertions** (baseline 1642) |
| `npm run test:redirect-planner` | **PASS** — 98 |
| `npm run itest:redirects-import` | **PASS** — 37 |
| `npm run test:migration-dry-run` | **PASS** — 141 |
| `npm run test:olx-export` | **PASS** — 100 |
| `npm run itest:olx-export` | **PASS** — 92 |
| `npm run itest:seo` | **PASS** — 75 |
| `npm run test:olx-course` | **PASS** — 49 (Day 8 parser, incl. the D9-FIX-001 entity regressions) |
| `npm run redirects:import` (dry-run) | 6 planned / 93 unresolved, no DB change |
| `npm run redirects:import -- --apply` | inserted 5 / updated 0 / unchanged 1; re-run 0/0/6 |
| `npm run redirects:check` | **PASS** exit 0 — 7 rows, no loops, no chains |
| `npm run migration:dry-run` | Ran. Verdict: learner migration **NO**; US-L-04 blocked |
| `npm run olx:export -- advanced-design-of-sustainable-cities` | **succeeded**, private archive |
| `git diff --check` | **No errors** (only Windows CRLF warnings) |
| Real HTTP smoke (dev :3099) | All redirects/sitemap/robots/404s verified — §7 |

### Not run / not applicable

| Check | Status | Reason |
|---|---|---|
| Playwright smoke | **NOT RUN — not configured** | The brief forbids adding Playwright solely for Day 9. The same behaviours were verified over real HTTP (§7). No browser rendering assertion — a fair gap. |
| S3/B2 storage path | **NOT RUN — environment unavailable** | `STORAGE_PROVIDER=local` locally; the B2 seam needs credentials nobody approved. |
| UAT→PROD promotion | **BLOCKED — no access** | No UAT/Production access exists. |
| Real learner migration | **BLOCKED — no approved data** | No approved LMS/Credentials learner dataset was available for Day 9 validation; therefore no real learner migration was attempted. |
| Certificate URL preservation vs real UUIDs | **BLOCKED — no data** | No certificate UUID dataset (B3). |
| 80 course redirects end-to-end | **PARTIAL** | Mechanism proven by test; real mapping blocked on B4. |
| `npm run migrate` / seed | **NOT RUN** | No migration was added; DB already migrated+seeded. Re-seeding would have been a needless destructive action. |

## 13. Regressions found and fixes made

**No Day 1–8 regression was found.** `verify:all` went 1642 → 2213 with zero failures; every pre-existing suite still passes; Day 2's two seeded redirect rows survive untouched.

Defects found **in my own Day 9 work** and fixed during it: the bare-course-number source id (§8); literal control bytes written into `tarArchive.ts` (the repo's known Write gotcha) repaired to codepoint logic; a teardown bug that stranded 4 test users (fixed, users removed, DB verified clean, teardown made resilient).

## 14. Security / privacy checks

- **No secrets printed or committed.** `.env` never printed (only variable *names* from `.env.example`). No `.env.example` change was needed.
- **Reports carry aggregate/sanitised data only.** The dry-run CLI runs a leak detector over its own output and **refuses to print** if a forbidden field appears.
- **No private learner data in any report or archive** — asserted against raw decompressed bytes.
- **No unsafe redirects** — layered validation (planner → dedupe → writer → Day 2 resolver → handler), with real-HTTP proof that every open-redirect payload lands internally.
- **No path traversal** — impossible by construction in the tar writer.
- **Fail-closed everywhere** — a DB error in the redirect handler yields 404, never an unvalidated redirect; an unsafe `next` yields the bare auth page.
- **No certificate UUID exists anywhere in this repository.**

## 15. Blockers

| # | Blocker | Blocks |
|---|---|---|
| **B1** | No LMS relational dump | **US-L-04**; every learner-side count |
| **B2** | No Clerk strategy; password-hasher distribution unknown | Identity migration; `/reset`; auth redirects are provisional |
| **B3** | No certificate UUID dataset | Certificate URL preservation proof |
| **B4** | Course → Micro Credential mapping decision does not exist | **All 80 course redirects** |
| **B5** | "Were programme UUID URLs shared externally?" unanswerable | 12 of 13 programme redirects |
| **B6** | Test/dummy course `course-v1:Tesst+T101+1999_T1` | 1 course URL |
| **B7** | `/honor` live but absent from Scope §9 | Possible missed preservation |
| **B8** | `/terms-and-conditions` 404 on legacy | Alias is new, not preserved |
| **B9** | Only 3 of 86 courses' OLX; GridFS unextracted | Content migration coverage |
| **B10** | No UAT/Production access | UAT→PROD promotion |

**Content gap (blocks go-live, not a Day 9 deliverable):** `/about`, `/contact`, `/privacy`, `/cookie_policy` are **live on legacy (200)** and required by Scope §9 but **do not exist here**. Reported as gaps, deliberately **not** redirected — inventing a target would send real visitors to the wrong page. **These pages must be built before go-live.**

## 16. Cut items

See `day9_cut_items.md`. Summary: **admin export UI** (Phase 6) — CLI+service+tests instead; the hard part is an admin-guarded private download, not UI polish. **Analytics CSV** (Phase 9, P4) — cut, as on Day 7; highest privacy surface, deserves its own scoped work. **Playwright** — not configured; forbidden to add for Day 9.

**Codex review update: D9-FIX-001** — the disclosed Day 8 XML-entity parser defect was reproduced and fixed narrowly in `lib/olx/import/courseParser.ts`. The parser now decodes one XML-entity pass for user-visible text and attributes while still rejecting DTD/ENTITY declarations at the XML gate. Day 8 and Day 9 regression tests now assert semantic round-trip text.

## 17. Explicit UAT / Production exclusions

- **No UAT or Production migration was performed.** No UAT/Production endpoint was contacted.
- **No real learner migration was performed.** No approved LMS/Credentials learner dataset was available for Day 9 validation; therefore no real learner migration was attempted.
- **No Clerk write. No email sent. No DNS, AWS, RDS, or B2 change.**
- Only the **local dev database** (`bms-local-db`, port 5433) and local `.local-storage` were touched.

## 18. Codex review handoff

Suggested focus:

1. **The anti-guessing rule** — is exact-normalised-title + effective-visibility the right bar? Is the 1 programme mapping (`a29219f6…`) justified? Are the 80 unresolved course URLs the correct call?
2. **The redirect route surface** — narrow prefixes vs a root catch-all; does `app/courses/[slug]/[...legacyRest]` shadow anything? Does any new route change existing 404 behaviour?
3. **`authReturnPath.ts`** — the fail-closed rule and query/fragment truncation. Does re-validating the truncated form close the gap it intends to?
4. **`tarArchive.ts`** — the security-critical new writer. Are the path rules complete against the Day 8 extractor's rules?
5. **The export self-check** — sufficient to guarantee export/import cannot drift?
6. **Export non-atomicity** (`day9_olx_export_notes.md` §14.5) — acceptable, or must it be reworked?
7. **The migration structural guarantee** — is import-graph assertion adequate proof of "no Clerk write / no mail / no DB"?
8. **`UNAVAILABLE` vs `0`** — is the distinction carried correctly everywhere?
9. **D9-FIX-001** — verify the XML entity parser compatibility fix remains safe and does not enable DTD/ENTITY processing or unsafe double-decoding.
10. **Deviations** (`day9_start_review.md` §11a) — `.tar.gz` over ZIP; `NEXT_PUBLIC_SITE_URL` over `SITE_URL`; `lib/` over `src/server/`.
11. **Certificate non-indexing** — agree it should not be indexed?

## 19. Git closeout — PERFORMED after the Codex GO AFTER FIXES verdict

Day 9 was committed, tagged and pushed at closeout, after the Codex review (`day9_codex_review.md`) returned **GO AFTER FIXES** and after every claim in it was independently re-verified at closeout (all six fixes confirmed in source; `verify:all` 2213 assertions exit 0; build/lint/typecheck green; CLIs and HTTP smoke re-run).

Commit message (as required by the closeout brief):

```
Day 9 OLX export migration dry-run redirects and SEO
```

Tag (as required by the closeout brief):

```
day9-export-migration-redirects
```

**Naming note.** Earlier days used a distinct `-reviewed` suffix to avoid a tag/branch name collision (the repository already has one such trap: `day8-olx-safe-import-review` exists as **both** a branch at `ca48f6b` and a tag at `c27c2c4`). The Day 9 closeout brief mandates the exact tag `day9-export-migration-redirects`, which is identical to the branch name, so the same ambiguity now exists for Day 9. This was done deliberately to satisfy the required tag name. **Always use fully-qualified refs for Day 9:** `refs/tags/day9-export-migration-redirects` vs `refs/heads/day9-export-migration-redirects`; a bare `git rev-parse day9-export-migration-redirects` is ambiguous and resolves to the **tag**.

**Confirmed at closeout: no force push, no `--force-with-lease`, no history rewrite, no amend, no reset, no clean, no stash, no rebase, no branch/tag deletion, no tag overwrite, no `git push --tags`, and nothing pushed to `main`.** The branch and the single exact tag were pushed to `origin` only.
