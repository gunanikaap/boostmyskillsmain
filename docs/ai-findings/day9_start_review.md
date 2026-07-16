# Day 9 Start Review — Export, Migration Dry-Run, Redirects

## 1. Audit metadata

- **Audit date:** 2026-07-16
- **Auditor:** Claude (implementation agent)
- **Repository:** `D:\boostmyskillsmain\Application`
- **Remote:** `origin  https://github.com/gunanikaap/boostmyskillsmain.git`
- **Branch at audit start:** `day8-olx-safe-import-review`
- **Branch created for Day 9:** `day9-export-migration-redirects` (branched from `ca48f6b`)
- **Initial working tree:** **CLEAN** (`git status --short` produced no output). Independently verified; the user's statement matched reality.

### 1a. Repository-root correction (important for the reviewer)

The Day 9 brief names the repository root as `D:\boostmyskillsmain`. **That directory is not a git repository.** The actual git repository — and the only implementation target — is:

```
D:\boostmyskillsmain\Application
```

`git status` at `D:\boostmyskillsmain` fails with `fatal: not a git repository`. All sibling folders (`audit`, `Existing Code Repo`, `olx_samples`, `openedx_mongo_prod`, `Scope Documents`, `Code Review Outputs`, `database`, root `docs`) are **read-only reference** and were treated as such. All Day 9 work is inside `Application/`.

## 2. Day 1–8 status

| Day | Tag | Status |
|---|---|---|
| Day 1 | `day1-local-db-foundation` | Complete |
| Day 2 | `day2-auth-admin-redirects-ready` | Complete |
| Day 3 | `day3-enrolment-progress-storage` | Complete |
| Day 4 | `day4-player-mcq-olx-smoke-reviewed` (`8d22db2`) | Complete (GO) |
| Day 5 | `day5-certificates-verification-reviewed` (`4524a35`) | Complete (GO) |
| Day 6 | `day6-admin-content-crud-publish-reviewed` | Complete (GO) |
| Day 7 | `day7-native-builder-maintenance-reviewed` (`125dab8`) | Complete (GO) |
| Day 8 | `day8-olx-safe-import-reviewed` (`9e429a7`) | Complete (GO) |

`git log --oneline -25` and `git tag --list` confirm the above. Note the known repository trap: `day4-player-mcq-olx-smoke` exists as **both** a branch and a tag pointing at different commits; the reviewed base is the tag `day4-player-mcq-olx-smoke-reviewed`.

## 3. Day 8 Codex verdict — GO

From `docs/ai-findings/day8_codex_rereview.md` §1:

> **GO WITH NON-BLOCKING FOLLOW-UPS.**
> The original Day 8 blockers are resolved at commit `9e429a77d48eafcfa0ebc44da9dfeadff31814f4`. I found no Critical or High issue.

Verified independently:

- `refs/tags/day8-olx-safe-import-reviewed^{commit}` = `9e429a7` — the reviewed **code** commit.
- `HEAD` at audit start = `ca48f6b`.
- `git diff --stat 9e429a7..ca48f6b` touches **documentation only** (`day8_codex_rereview.md`, `day8_completion_note.md`). Therefore **the code at HEAD is exactly the code Codex reviewed and passed.**

**No stop condition is triggered. Day 9 proceeds.**

### 3a. Day 8 non-blocking follow-ups (NOT addressed in Day 9 unless asked)

D8-RR-001 (`OLX_MAX_COMPRESSED_BYTES` upper bound / digit-only parse), D8-RR-002 (justify the 16 MB multipart overhead), D8-RR-003 (guard secondary `finishJob` failure), D8-RR-004 (tests should delete `.local-storage` objects via the storage provider). These remain open and out of Day 9 scope.

## 4. Baseline test/build state (measured, not assumed)

Run against the **local development** database only (see §5).

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **PASS** (exit 0, no output) |
| Lint | `npm run lint` | **PASS** (exit 0, no output) |
| Full suite | `npm run verify:all` | **PASS** — exit 0, **1642 `PASS` assertions**, zero failures |

The full baseline log is retained outside the repo (scratchpad). The only line matching `/FAIL/` is prose inside a maintenance-mode test description (`FAIL SAFE — anything that is not exactly true leaves the site OPEN`), not a failing assertion.

`npm run build` is deferred to Phase 11 final validation.

## 5. Environment safety — local only

- Database: Docker container **`bms-local-db`**, host port **5433** (a native PostgreSQL occupies 5432 on this machine). Healthy at audit time.
- `DATABASE_URL` is read from `.env.local` via `node --env-file`. **No secret value is printed in this document or any Day 9 report.**
- Storage: `STORAGE_PROVIDER` unset → `LocalStorageProvider` under `.local-storage`.
- **This is local development/test infrastructure. It is NOT UAT and NOT Production.** No UAT or Production endpoint was contacted, and none will be.

## 6. Redirect files/services already present (Day 2 — to extend, not replace)

| File | Role |
|---|---|
| `lib/redirects/validateRedirectTarget.ts` | **Security core.** `normalizeSourcePath`, `validateRedirectTarget` (open-redirect guard: rejects external schemes, protocol-relative `//host`, backslashes, control chars/CRLF, whitespace, and every percent-decoded form up to 3 passes), `toResolvedRedirect` (301/302 only, `is_active`, target re-validated). Pure — no value imports. |
| `lib/redirects/resolveRedirect.ts` | Thin DB layer: `getRedirectBySourcePath`, `resolveRedirect`. |
| `app/terms/route.ts` | Single demo integration point. Its own comment says: *"A broader catch-all for ALL legacy paths is intentionally deferred to Day 9."* |
| `db/seeds/day2_redirects_seed.sql` | 2 demo rows (`/terms`→`/tos`, `/course/advanced-…`→`/courses/advanced-…`). |
| `scripts/seed-redirects.mjs` + `npm run seed:redirects` | Seed runner. |
| `tests/redirects.check.mjs` + `npm run test:redirects` | Existing Day 2 redirect tests — **must keep passing.** |

**Schema:** `redirects (id, old_path UNIQUE, new_path, redirect_type CHECK IN (301,302,307,308), is_active, created_at)`. Adequate for Day 9 — **no migration needed for redirects.**

**No `middleware.ts` exists.** Day 7 established that middleware cannot be used for DB-backed gating because `pg` is Node-only (maintenance mode uses per-segment `layout.tsx` gates instead). Day 9 must therefore integrate redirects through a **Node-runtime route**, not middleware.

## 7. Migration analysis files found + real data availability

### 7a. URL / redirect audit evidence — REAL and strong

Source: `D:\boostmyskillsmain\audit\03_system_audit\` — 21 Markdown files, **no machine-readable artifact** (no CSV/JSON/sitemap/crawl). Two independent auditors (Claude + Codex) performed **live anonymous HTTP fetches on 2026-06-30**.

| Evidence | Finding |
|---|---|
| Public routes | `/`, `/about`, `/contact`, `/courses`, `/programs/`, `/privacy`, `/cookie_policy`, `/tos` all **200 public**. `/programs` → redirects to `/programs/`. `/honor` also live (200) but absent from the Scope Document preserve list. |
| `/terms` | **404 on the legacy site — does not exist.** |
| `/terms-and-conditions` | **404 on the legacy site — does not exist.** Codex marks it "confirm whether to redirect to `/tos`". |
| Course about URLs | Pattern `https://boostmyskills.eu/courses/<course_id>/about`. **80** checked, **80** public, 0 protected. All 80 course keys + names + orgs are listed. (Stale "77" appears in the older Claude file; authoritative `pagination.count` = **80**.) |
| Programme UUID URLs | Pattern is **`/dashboard/programs/<uuid>`** — **NOT** `/programs/<uuid>`. All 13 are **protected** (302 → `apps.boostmyskills.eu/authn/login?next=…`). 13 concrete UUIDs recorded. |
| Certificate URLs | `/certificates/<certificate_uuid>` — **confirmed public after logout against a real issued certificate**. Unknown UUID → 404, no login redirect. Per-course `/certificates/course/<course_id>` stays protected. |
| Auth routes | `/login`, `/register` → `apps.boostmyskills.eu/authn/{login,register}`, preserving `?next=`. `/logout` → `/`. Reset at `/authn/reset`. |
| Sitemap / robots | Live `sitemap.xml` returns a **placeholder `www.example.com`** entry; **`robots.txt` returns 404**. Both are flagged SEO issues. |

**Contractual requirement** — `Scope Documents/BoostMySkills_Project_Scope_Document_Final.docx` §9 "URL Preservation and SEO Scope" — requires exactly this work, including "Create redirects for legal aliases/trailing-slash variants where appropriate" and "Generate a correct sitemap.xml and add robots.txt".

**Not available anywhere:** no redirect map artifact, no analytics/Search Console/server logs. Therefore **"was this URL shared externally?" cannot be answered** — it gates the programme-UUID decision. No concrete certificate UUID exists in the evidence (privacy-masked by design).

### 7b. LMS relational / learner data — ABSENT (this is the Day 9 headline blocker)

Source: `D:\boostmyskillsmain\openedx_mongo_prod\`.

- `analysis_outputs/integrated/` contains **7 Markdown prose files and ZERO data files** — no JSON/CSV/JSONL/BSON. The whole `analysis_outputs` tree is 21 `.md` files.
- `openedx_mongo_prod.archive` (~3.14 GiB) is a **MongoDB modulestore dump — course content only**.
- The only **real counts** available are Mongo namespace document counts: `active_versions` 86, `definitions` 13,088, `structures` 4,016, `fs.files` 1,062, `fs.chunks` 12,512. These are **content/asset counts, not learner counts**.
- The subtask docs are explicitly **repo-inferred schema maps**, not production-data-confirmed, and subtasks 7.2–7.5 are marked **Blocked** pending a relational dump.

| Category | Availability |
|---|---|
| Learners / users / Open edX user IDs | **ABSENT** (`auth_user` not present) |
| Enrolments | **ABSENT** |
| Progress / completion | **ABSENT** |
| Grades / pass status | **Policy only** (real `grading_policy.json` in OLX; zero learner scores) |
| Certificates | **ABSENT** |
| Certificate verification UUIDs | **ABSENT** (format documented: `verify_uuid`, 32-char hex; zero values) |
| Programme UUIDs (in Mongo analysis) | **ABSENT** (0 regex matches; the 13 real UUIDs come from the *URL audit*, §7a) |
| Course/content mappings | **PRESENT** (modulestore + 3 OLX trees) |
| Static assets / PDFs | **PRESENT but unextracted** (~3.1 GB GridFS) |
| Raw OLX | **PARTIAL — 3 of 86 courses** |
| Clerk strategy / user-ID mapping | **ABSENT** — no Clerk model or mapping logic in the repo snapshot; password-hasher distribution unknown |
| PII | **None present** in the analysis docs (schema-only method). Caveat: unreviewed GridFS filenames may incidentally contain names. |

**Consequence:** every learner-side migration count must be emitted as `UNAVAILABLE — no relational source`, **never `0`** (a `0` would be misread as a verified count). **US-L-04 remains blocked.**

### 7c. Raw OLX samples

`D:\boostmyskillsmain\olx_samples\`: `MC03.tar.gz` (40 MB, 166 entries), `MC10_RESSKILL.tar.gz` (0.68 MB, 189 entries), `MC36.tar.gz` (11 MB, 147 entries — the Day 8 demo archive). Real course keys: `course-v1:UNIGE+SC-MC03+2026-T2`, `course-v1:UPV+MC10_RESSKILL+2026_T2`, `course-v1:UGA+MC36v1+2024_01`.

## 8. Local database inventory (the Day 9 fixture reality)

| Type | Code | State | Title | Slug |
|---|---|---|---|---|
| programme | MP1 | published/visible | Sustainable Energy Technologies and Strategies in Urban Environments | `sustainable-energy-technologies` |
| programme | MP2 | draft/hidden | Urban Mobility Transitions (Draft) | `draft-urban-mobility-programme` |
| credential | MC01 | published/visible | Advanced Design of Sustainable Cities | `advanced-design-of-sustainable-cities` |
| credential | MC02 | draft/visible | Renewable Energy Investments (Draft) | `renewable-energy-investments-draft` |
| credential | MC03 | published/**hidden** | Thermal Simulation of Buildings (Hidden) | `hidden-thermal-simulation` |
| credential | MC90 | published/visible **under hidden project** | Orphan Course Under Hidden Project | `orphan-under-hidden-project` |

Two decisive facts for redirect mapping:

1. **Local MP1's title exactly matches audit UUID `a29219f6-3563-4715-bd02-29cd5ea48bdf`** ("Sustainable Energy Technologies and Strategies in Urban Environments", MP1 | RES4CITY) → this single programme UUID **can be resolved from real evidence**.
2. **Local MP2 is titled "Urban Mobility Transitions (Draft)" while audit MP2 is "Decarbonization Strategies and Social Innovation for Cities and Communities"** → **matching on `code` alone would produce a WRONG mapping.** Day 9 therefore matches on exact normalised **title** and additionally requires the target to be effectively visible.
3. None of the 80 live course names exactly matches a *publicly visible* local credential. (`Thermal Simulation of Buildings` and `Renewable Energy Investments` resemble the hidden/draft fixtures, but do not match exactly and would be visibility-rejected regardless.) → **all 80 course-about URLs are expected to report as UNRESOLVED**, which is the honest outcome.

## 9. Public vs private routes

**Public (sitemap candidates):** `/`, `/courses`, `/courses/[slug]`, `/programs`, `/programs/[slug]`, `/tos`, `/certificates/[certificateUuid]` (public verification — **excluded from sitemap**, see below), `/local-auth` (dev fallback), `/maintenance`, `/forbidden`.

Note `/about`, `/contact`, `/privacy`, `/cookie_policy` **do not exist in this application yet** — they are live on the legacy site. The sitemap must only list pages that actually exist.

**Private / excluded:** `/admin/**` (incl. `/admin/imports/**`, `/admin/credentials/[id]/builder`, `/admin/settings`), `/account/**`, `/learn/**`, `/local-storage/[...key]`, and all server actions.

## 10. Protected files that must NOT be touched

`lib/redirects/validateRedirectTarget.ts` (extend by addition only — it is the open-redirect guard), `lib/olx/import/archiveSafety.ts` (Day 8 hardened parser; also has a watcher gotcha — use Write/Edit tools only), `lib/olx/import/courseParser.ts`, `lib/admin/content/guard.ts`, `lib/auth/*`, `lib/content/visibility.ts` (`VISIBLE_CTE`), `db/migrations/001–004` (historical — never modify), all Day 1–8 seeds and tests.

## 11. Proposed Day 9 changes

**Redirects (P1)** — extend, never replace, the Day 2 resolver:
- `lib/redirects/redirectCatalogue.ts` — evidence-derived catalogue (80 course keys, 13 programme UUIDs, legal aliases, auth routes) sourced from §7a, each entry carrying its audit provenance.
- `lib/redirects/redirectRepository.ts`, `redirectImporter.ts` (DB-resolving: import only when the target exists **and** is effectively visible; otherwise record unresolved), `redirectReport.ts`.
- `scripts/import-redirects.ts` (dry-run by default) and `scripts/redirect-check.ts`.
- Route integration via a **root catch-all** (`app/[...legacyPath]/page.tsx`) on the Node runtime: real routes always win; unknown paths consult the redirects table and otherwise `notFound()`. Day 2's `app/terms/route.ts` stays untouched.

**Migration dry-run (P1)** — `lib/migration/*` + `scripts/migration-dry-run.ts` + `npm run migration:dry-run`; read-only, deterministic, emits `UNAVAILABLE` (never `0`) for absent categories.

**OLX export (P2)** — `lib/olx/export/*` + `scripts/olx-export.mts` + `npm run olx:export`; admin-only, private archive via the existing storage adapter (`olx_archive` file class already exists and is private), `admin_jobs` record (`job_type='olx_export'`), audit event.

**SEO (P3)** — `app/sitemap.ts` + `app/robots.ts` (Next.js native conventions), reusing `listPublishedCredentials()` / `listPublishedProgrammes()` so ancestor-visibility rules cannot diverge.

**Schema:** **no migration is planned.** `redirects`, `admin_jobs` (jsonb `payload`/`result`), `files` + `filePolicy` (`olx_archive` private class already present), `audit_events` and `content_nodes.metadata` cover every Day 9 requirement.

### 11a. Deliberate deviations from the brief's suggestions (repo conventions win)

| Brief suggests | Day 9 uses | Why |
|---|---|---|
| ZIP archive, "safe normalized ZIP paths" | **`.tar.gz`** | The Day 8 importer accepts **only** `.tar.gz`/`.tgz`. Exporting ZIP would make the Phase 5 re-import verification impossible. Path-safety rules are applied to tar entries instead. |
| `SITE_URL` | **`NEXT_PUBLIC_SITE_URL`** | Already exists in `.env.example` and is already used by `lib/certificates/verificationUrl.ts` with a safe origin-parsing helper. Adding `SITE_URL` would create two competing base-URL variables. |
| `src/server/...` paths | `lib/...` | The repository has no `src/`; all services live under `lib/`. |
| `.ts` scripts | `.mts` (via `tsx`) | Existing convention (`scripts/olx-import.mts`). |
| middleware redirect integration | root catch-all route | `pg` is Node-only; Day 7 already rejected middleware for DB-backed gating. |

## 12. Blockers and unresolved decisions

| # | Blocker | Impact | Needs |
|---|---|---|---|
| B1 | **No LMS relational dump** (no `auth_user`, enrolments, progress, grades, certificates) | **US-L-04 blocked.** All learner counts unreportable | Approved production DB export |
| B2 | **No Clerk migration strategy**; no user-ID mapping logic; password-hasher distribution unknown | Identity migration undesignable | Clerk decision + approval |
| B3 | **No certificate UUID dataset** (pattern confirmed, values absent) | Certificate URL preservation cannot be proven against real UUIDs | DB/admin export |
| B4 | **Course → Micro Credential mapping decision does not exist** | All 80 course-about URLs unresolved | Employer/content-team decision |
| B5 | **"Were programme UUID URLs shared externally?"** unanswerable (no analytics/Search Console) | 12 of 13 programme redirects undecided | Analytics access or employer decision |
| B6 | **Test/dummy course** `course-v1:Tesst+T101+1999_T1` | Preserve or drop? | Employer confirmation |
| B7 | **`/honor`** live (200) but absent from the Scope Document preserve list | Possible missed preservation | Employer confirmation |
| B8 | **`/terms-and-conditions`** is 404 on legacy | It would be a *new* alias, not a preserved URL | Employer confirmation |
| B9 | Only **3 of 86** courses' OLX available; GridFS assets unextracted | Content migration coverage unproven | Full OLX/asset export |
| B10 | No UAT/Production access | UAT→PROD promotion unprovable | Environment access |

## 13. Explicit confirmation

- **No Production or UAT migration will be performed.** No UAT/Production endpoint will be contacted.
- **No real learner migration will be performed.** No approved LMS/Credentials learner dataset is available for Day 9 validation (§7b).
- **No Clerk write, no email send, no DNS/AWS/RDS/B2 change.**
- The migration dry-run is **read-only by default** and performs **no application-data mutation**.
- **No secret value** appears in this or any Day 9 document; `.env` was never printed (only variable *names* from `.env.example`).
- **No commit, tag, or push** will be made. All Day 9 work is left uncommitted for independent Codex review.
