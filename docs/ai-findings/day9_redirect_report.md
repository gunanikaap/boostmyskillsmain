# Day 9 Redirect Report

**Date:** 2026-07-16 · **Branch:** `day9-export-migration-redirects` · **Database:** local dev (`bms-local-db`, port 5433)

## 1. Audit sources inspected

All evidence comes from a **live, anonymous HTTP audit of https://boostmyskills.eu on 2026-06-30**, performed independently by two auditors:

| File | What it supplied |
|---|---|
| `audit/03_system_audit/public-pages-and-links-codex-audit.md` | **Primary source.** Per-URL HTTP status; all 80 course keys + names + orgs; all 13 programme UUIDs; alias/trailing-slash 404 probes; sitemap/robots findings |
| `audit/03_system_audit/public-pages-and-links-audit.md` | Independent cross-check; "URLs that MUST be preserved" |
| `audit/03_system_audit/current-openedx-system-data-map-codex-audit.md` §8 | Route-by-route HTTP behaviour; `/terms` → 404; `/honor` → 200 |
| `audit/03_system_audit/certificate-generation-codex-browser-audit.md` §16 | The only real issued-certificate evidence |
| `audit/03_system_audit/login-features-audit.md` | Auth route chain |
| `Scope Documents/BoostMySkills_Project_Scope_Document_Final.docx` §9 | The contractual URL-preservation requirement |

**No machine-readable redirect artifact exists** anywhere (no CSV/JSON/`_redirects`/sitemap crawl). The catalogue in `lib/redirects/redirectCatalogue.ts` was machine-extracted from the audit's Markdown tables, so no URL was retyped by hand.

**Source data-quality note:** the audit `.md` contains double-encoded UTF-8 (`UniversitÃ©` for `Université`). `organisation` values were repaired by re-interpreting the code points as latin1 bytes and decoding as UTF-8 — deterministic and lossless. **Course names were unaffected**, so the title-matching key is untouched by the repair.

## 2. Redirects detected (the catalogue — real evidence)

| Category | Count | Live status |
|---|---:|---|
| Public routes to preserve | 9 | 8 × 200, 1 × redirect (`/programs` → `/programs/`) |
| Course about URLs | **80** | 80 public, 0 protected |
| Programme UUID URLs | **13** | **all 13 login-protected** |
| Legal aliases | 2 | **both 404 on legacy** |
| Auth routes | 4 | 302 → `apps.boostmyskills.eu/authn/*` |
| Certificate verification | 1 pattern | public after logout (confirmed against a real certificate) |

### Two corrections to the brief's assumptions

1. **Programme URLs are `/dashboard/programs/<uuid>`, not `/programs/<uuid>`.** The brief assumed a public `/programs/<uuid>` route; the audit found no such route. All 13 are login-protected and 302 to the login MFE.
2. **`/terms` and `/terms-and-conditions` are 404 on the legacy site.** They are **new convenience aliases**, not preserved legacy URLs. `/terms` was already seeded on Day 2; both are authorised by Scope §9 ("Create redirects for legal aliases … where appropriate") and both target `/tos`, a real public page.

## 3. Redirects imported/seeded locally

`npm run redirects:import -- --apply` against the local dev database:

```
inserted: 5   updated: 0   unchanged: 1
```

Re-running immediately produced `inserted: 0, updated: 0, unchanged: 6` — **idempotent**, because every write is an upsert on the UNIQUE `old_path`.

Final table state, every row verified through the **live Day 2 resolver** by `npm run redirects:check` (exit 0):

| Status | Source | Target | Origin |
|---:|---|---|---|
| 301 | `/course/advanced-design-of-sustainable-cities` | `/courses/advanced-design-of-sustainable-cities` | **Day 2 seed — preserved untouched** |
| 301 | `/terms` | `/tos` | **Day 2 seed — preserved untouched** |
| 301 | `/terms-and-conditions` | `/tos` | Day 9 legal alias (B8) |
| 301 | `/dashboard/programs/a29219f6-3563-4715-bd02-29cd5ea48bdf` | `/programs/sustainable-energy-technologies` | Day 9 — **real audit evidence** |
| 302 | `/login` | `/local-auth` | Day 9 auth (provisional) |
| 302 | `/register` | `/local-auth` | Day 9 auth (provisional) |
| 302 | `/logout` | `/` | Day 9 auth |

**7 rows total. No loops, no chains, all internal, all 301/302.**

## 4. Redirects skipped / unresolved — 93

The planner **refuses to guess**. A legacy course/programme URL is mapped only when a node with an **exactly matching normalised title** exists **and** is effectively visible.

| Reason | Count | Meaning |
|---|---:|---|
| `no_matching_node` | 91 | 79 course URLs + 12 programme URLs: no exactly-matching, effectively-visible node exists here |
| `decision_required` | 1 | The test/dummy course `course-v1:Tesst+T101+1999_T1` (blocker B6) |
| `target_route_not_built` | 1 | `/reset` — no password-reset route exists; that is Clerk's job (blocker B2) |

**All 80 course-about URLs are unresolved.** None of the 80 live course names exactly matches a publicly-visible local Micro Credential, because **the legacy-course → Micro-Credential mapping decision does not exist yet** (blocker B4). This is the honest outcome, not a tooling failure: the moment that decision is made and the credentials exist, `npm run redirects:import` maps them with no code change.

### Why `code` is not used as a matching key — a real near-miss

Local fixture MP2 is titled *"Urban Mobility Transitions (Draft)"*; audit MP2 (`3a94b30f-…`) is *"Decarbonization Strategies and Social Innovation for Cities and Communities"*. **Matching on `code` alone would have produced a confidently wrong redirect.** The planner matches on exact title only, and a regression test locks this in.

Two further near-misses prove the visibility gate rather than the title gate: `Thermal Simulation of Buildings` (`course-v1:UCOI+MC12v1+2024_01`) and `Renewable Energy Investments` (`course-v1:UGA+MC37v1+2024_01`) resemble local credentials that are **hidden** and **draft** respectively. Both are rejected twice over — the titles do not match exactly, *and* the nodes never enter the visible snapshot.

## 5. Invalid entries rejected

No catalogue entry produced an unsafe row. The writer (`upsertRedirect`) re-validates every target even when the planner already did, so a future caller cannot bypass the guard. Proven rejections (integration test): `https://evil.example`, `//evil.example`, `/\evil.example`, `javascript:alert(1)`, `/%2F%2Fevil.example`, `/path\r\nSet-Cookie: x=1`, self-loops, and status `307` (only 301/302 are served).

## 6. Legal aliases covered

| From | To | Status | Note |
|---|---|---:|---|
| `/terms` | `/tos` | 301 | Day 2 seed retained |
| `/terms-and-conditions` | `/tos` | 301 | **B8** — 404 on legacy; new alias, employer confirmation recommended |

**Trailing slashes** are handled by normalisation, not by duplicate rows: `normalizeSourcePath` strips trailing slashes before lookup, so `/terms/` and `/terms` hit the same row. Verified in the integration test.

## 7. Course URL mappings

- **Mapped: 0 of 80.**
- **Unresolved: 80 of 80** (79 `no_matching_node`, 1 `decision_required`).
- Mechanism proven by test: a visible credential titled exactly *"How Sustainable is your City?"* causes `/courses/course-v1:DTU+MC27v1+2024_01/about` → `/courses/how-sustainable-is-your-city` (301), with the audit evidence recorded on the entry.

## 8. Programme UUID mappings

- **Mapped: 1 of 13** — `a29219f6-3563-4715-bd02-29cd5ea48bdf` → `/programs/sustainable-energy-technologies`. Justified by an **exact title match** on real audit evidence (*"Sustainable Energy Technologies and Strategies in Urban Environments"*, MP1 | RES4CITY) to a published+visible local Micro Programme.
- **Unresolved: 12 of 13** — no exactly-matching visible programme exists locally.
- **Every one of the 13 is still marked "Confirm with employer" by the audit** (blocker B5): whether these UUID URLs were ever shared externally cannot be answered without analytics/Search Console. The single mapping above is safe regardless (its target is the public catalogue page `/programs` already links to), but the *need* for it is unconfirmed.

## 9. Unresolved programme URLs

All 12 are reported with their UUID, title and code in the dry-run output. None is guessed at.

## 10. Certificate URL behaviour

- **Preserved, not redirected.** The legacy shape `/certificates/<uuid>` is **the same shape this application already serves** (Day 5 `app/certificates/[certificateUuid]/page.tsx`), so no redirect is needed or wanted.
- **No redirect row exists for any `/certificates` path** — asserted by an integration test, so a future import cannot silently move a valid verification URL.
- **Invalid/unknown UUID:** the Day 5 route returns a safe not-found; the redirect layer returns `null` and never invents a target.
- **`/certificates/course/<course_id>`** (protected on the legacy site) is not redirected and does not become public.
- **No certificate UUID exists anywhere in this repository.** The audit masked every real UUID for learner privacy, and the certificate UUID dataset remains a **P0 blocker (B3)** for real migration.

## 11. Auth redirect behaviour

| Source | Target | Status | Note |
|---|---|---:|---|
| `/login` | `/local-auth` | 302 | `?next=` preserved when safe |
| `/register` | `/local-auth` | 302 | `?next=` preserved when safe |
| `/logout` | `/` | 302 | **Destination only — does NOT sign anyone out** |
| `/reset` | — | — | Unresolved: no reset route (Clerk, B2) |

Three deliberate decisions:

1. **302, not 301.** `/local-auth` is the Day 2 dev-only switcher (it 404s in production and when `AUTH_PROVIDER≠local`). The mapping is **provisional until Clerk is connected**; a 301 would be cached permanently by browsers and would be wrong the day Clerk lands.
2. **The external legacy target is never written.** `apps.boostmyskills.eu/authn/*` is recorded in the catalogue as evidence only; the Day 2 guard rejects external targets, and a test asserts no planned target contains that host.
3. **`/logout` does not clear a session.** Clearing state from a plain GET on a URL any third party can link to would be CSRF-able. The route only preserves the legacy destination.

### `next` / `return` safety

The `redirects` table is static and cannot express a dynamic query parameter, so return-path handling lives in `lib/redirects/authReturnPath.ts` and is applied by the route handler. It **adds no new trust** — every decision is delegated to the Day 2 guard. It additionally: drops any query/fragment on the return value, rejects a return path that points back at an auth route (loop), and **fails closed** if a *present* `next` is unsafe (it does not fall through to `return`, which could otherwise smuggle a payload past a future change).

Rejected in tests: `https://evil.example`, `//evil.example`, `///evil.example`, `\\evil.example`, `/\evil.example`, `javascript:`, `data:`, `/%2F%2Fevil.example`, `/%5C%5Cevil.example`, `/%252F%252Fevil.example` (double-encoded), CRLF header-injection payloads, whitespace-padded externals, non-strings, and `/local-auth` itself.

## 12. Target-visibility checks

The snapshot the planner resolves against is built **only** from effectively-visible nodes, using the shared `VISIBLE_CTE` from `lib/content/visibility.ts` — byte-for-byte the same ancestor rule `/courses` uses. It therefore cannot disagree with the catalogue about what a learner may see.

Proven by integration test against real fixtures: a **draft** credential, a **hidden** credential, and a **published+visible credential whose only structural parent is hidden** are all absent from the snapshot and therefore unmappable. This is how *"no redirects exposing draft or hidden content"* is enforced — structurally, not by a check someone could forget.

## 13. Open-redirect protections

Layered, with the Day 2 guard as the single authority:

1. **Planner** — validates every target it produces; drops loops.
2. **`dedupeAndCollapse`** — enforces UNIQUE(old_path), collapses `A→B→C` to `A→C`, drops cycles.
3. **Writer (`upsertRedirect`)** — re-validates target, status and loop *at the database boundary*.
4. **Resolver (Day 2, untouched)** — re-validates on every read; serves only 301/302 and active rows.
5. **Route handler** — never builds a target; fails closed to 404 on any database error, so an outage cannot produce an unvalidated redirect.

`lib/redirects/validateRedirectTarget.ts` was **not modified**.

## 14. Route integration — and why not middleware or a root catch-all

**Not middleware:** the resolver queries Postgres and `pg` is Node-only. Day 7 already established this (maintenance mode uses layout gates for the same reason).

**Not a root catch-all:** `app/[...path]` would take over *every* unmatched URL site-wide, replacing Next's styled 404 with a bare response and running a database query on every 404.

**Chosen:** narrow route handlers mounted only on the legacy prefixes the audit actually found. Unknown paths keep their existing 404 behaviour untouched — which is also the brief's rule that *"unknown paths must not redirect unexpectedly"*.

| Route | Covers |
|---|---|
| `app/courses/[slug]/[...legacyRest]/route.ts` | `/courses/<course-key>/about` (deeper than `/courses/<slug>`, so it cannot shadow the catalogue) |
| `app/dashboard/[...legacyRest]/route.ts` | `/dashboard/programs/<uuid>` |
| `app/login/route.ts`, `app/register/route.ts`, `app/logout/route.ts` | auth |
| `app/terms-and-conditions/route.ts` | legal alias |
| `app/terms/route.ts` | **Day 2 — untouched** |

A route handler (not a page) is required because a Server Component's `redirect()` can only emit 307/308, whereas the table stores an exact 301/302.

## 15. Tests

| Suite | Checks | Command |
|---|---:|---|
| `tests/redirect-planner.check.mts` | **88** (pure, no DB) | `npm run test:redirect-planner` |
| `tests/integration/redirects-import.itest.mts` | **37** (real DB) | `npm run itest:redirects-import` |
| `tests/redirects.check.mjs` (Day 2) | unchanged, still passing | `npm run test:redirects` |

Both new suites are wired into `npm run verify:all`.

Coverage maps to every case the brief lists: `/terms`→`/tos`; trailing-slash normalisation; known **and** unknown course URL; known **and** unknown programme UUID; certificate preservation; invalid certificate UUID; safe **and** unsafe auth `next`; unsafe target rejection; draft/hidden target rejection; loop, cycle, chain and duplicate handling; unknown-route behaviour; determinism; and report honesty.

## 16. Blockers and decisions required

| # | Blocker | Blocks | Needs |
|---|---|---|---|
| **B4** | Legacy-course → Micro-Credential mapping decision does not exist | **All 80 course URLs** | Employer/content-team decision |
| **B5** | "Were the programme UUID URLs shared externally?" unanswerable — no analytics/Search Console | The *need* for all 13 programme redirects | Analytics access or employer decision |
| **B2** | Clerk not connected; `/local-auth` 404s in production | Auth redirects are provisional; `/reset` impossible | Clerk decision + approval |
| **B3** | No certificate UUID dataset | Cannot prove preservation against real UUIDs | Approved DB/admin export |
| **B6** | Test/dummy course `course-v1:Tesst+T101+1999_T1` | 1 course URL | Employer confirmation |
| **B7** | `/honor` live (200) but absent from Scope §9 | Possible missed preservation | Employer confirmation |
| **B8** | `/terms-and-conditions` is 404 on legacy | Alias is new, not preserved | Employer confirmation |

### Route gaps — live on legacy, not built here

`/about`, `/contact`, `/privacy`, `/cookie_policy`, `/honor` all return **200 on the legacy site** but have **no equivalent page in this application**. They are reported as gaps and **deliberately not redirected anywhere** — inventing a target would send a real visitor to the wrong page. Scope §9 requires `/about`, `/contact`, `/privacy` and `/cookie_policy` to be preserved, so **these pages must be built before go-live**. This is a content deliverable, not a redirect one.

## 17. Explicit confirmations

- Only the **local dev database** was touched. No UAT/Production endpoint was contacted.
- The Day 2 resolver, guard, seed and tests are **unmodified**; Day 2's two seeded rows survive untouched.
- **No schema change.** The Day 1 `redirects` table was sufficient.
- No secret value appears in this report or in any tool output.
