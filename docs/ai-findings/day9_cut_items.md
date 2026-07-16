# Day 9 — Cut Items

**Date:** 2026-07-16

Items in the Day 9 brief that were deliberately **not** built, each with the reason.

## 1. CUT — Phase 6: optional admin export UI

**Status:** Not built. CLI + service + tests only.

**Why:** The brief gates this on the core work being complete and on UI integration being *straightforward*, and explicitly permits "CLI + service + tests" when UI integration would be disproportionate. It says: *"Do not spend core Day 9 time on UI polish."*

Day 9's core (redirects, migration dry-run, export, round-trip verification, sitemap, robots) consumed the budget, and a genuine admin export UI is not a thin addition:

- an admin action + job-status page, mirroring the four Day 8 `/admin/imports/*` routes;
- **an authenticated private-download route** — the export archive is private, has no public URL, and `/local-storage/[...key]` is not an admin-guarded download surface. Building a correct admin-only download (guard, streaming, no storage-path exposure, no learner reachability) is the largest part of the work and the easiest to get wrong.

Exposing a download incorrectly is a real privacy/security risk; doing it *properly* is more than a UI-polish task. The export is fully usable today via `npm run olx:export`, and the job + summary are already recorded in `admin_jobs` for a future UI to read.

**Follow-up:** `/admin/exports` + `/admin/credentials/[id]/export` + an admin-guarded download route, reusing the existing `requireAdmin()` route guard and `requireAdminActor()` service guard. Do not expose storage keys.

## 2. CUT — Phase 9: optional admin analytics CSV

**Status:** Not built.

**Why:** The brief gates it on "all core work and regression checks are complete" and marks it **P4 — the lowest priority**. Core Day 9 work plus its evidence filled the day. It was also cut on **Day 7** for the same reason, so this is a consistent deferral rather than a new gap.

It is additionally the item with the **highest privacy surface** in the brief (learner display field, enrolment status, progress, grade, certificate status). Rushing a learner-data export at the end of a long day, without a reviewed field list, is precisely the way to leak something. It deserves its own scoped work with an explicit decision on which learner field may appear.

**Follow-up:** admin-only CSV with an agreed minimal field list. No charts, no dashboard.

## 3. CUT — Playwright smoke coverage

**Status:** Not added.

**Why:** The brief says *"Do not add Playwright solely for Day 9"* and to add focused smoke coverage **only when Playwright is already configured**. It is not configured in this repository (no Playwright dependency, no config, no `e2e` script).

**Mitigation — the same ground is covered by real HTTP evidence.** Every behaviour the brief lists for Playwright smoke was verified against a running `next dev` server with `curl`, and the results are recorded in `day9_completion_note.md` §7:

- legal alias redirect (`/terms`, `/terms-and-conditions` → `/tos`, 301);
- sitemap (`/sitemap.xml` — real XML, correct entries);
- robots (`/robots.txt` — real output);
- learner export denial (covered in `itest:olx-export`: anonymous and learner both `forbidden`);
- admin OLX export (covered by the CLI run + `itest:olx-export`).

The one thing this does not give is a *browser* rendering assertion. That is a fair gap and is recorded as such.

## 4. NOT CUT, but BLOCKED — items that cannot be built at all

These are not scope decisions; the inputs do not exist. See `day9_migration_source_data_request.md`.

| Item | Blocker |
|---|---|
| Real learner migration (US-L-04) | **B1** — no approved LMS/Credentials learner dataset is available |
| Clerk identity mapping | **B2** — no Clerk strategy; password-hasher distribution unknown |
| Certificate URL preservation against real UUIDs | **B3** — no certificate UUID dataset |
| The 80 course-about redirects | **B4** — the course → Micro Credential mapping decision does not exist |
| The 12 remaining programme UUID redirects | **B5** — "were they shared externally?" is unanswerable without analytics |
| UAT → PROD promotion | **B10** — no UAT or Production access |

## 5. NOT CUT, but out of scope — remaining prior-day follow-ups

| Ref | What | Why not fixed in Day 9 |
|---|---|---|
| **D8-RR-001..004** | Day 8's four non-blocking follow-ups (compressed-bytes upper bound; 16 MB multipart overhead; secondary `finishJob` guard; tests deleting storage objects). | Explicitly out of Day 9 scope per the brief. **D8-RR-004's spirit was adopted** in the new Day 9 export test, which deletes stored objects through the storage provider rather than only removing `files` rows. |

Codex review fixed the disclosed XML entity parser defect as **D9-FIX-001**; it is no longer a cut item.

## 6. Content gap — not a Day 9 deliverable, but it blocks go-live

`/about`, `/contact`, `/privacy`, `/cookie_policy` are **live on the legacy site (200)** and required by Scope §9, but **do not exist in this application**. They are reported as gaps and deliberately **not** redirected anywhere — inventing a target would send a real visitor to the wrong page.

`/honor` is also live (200) and missing from the Scope §9 list entirely (**B7**).

**These pages must be built before go-live.** That is a content deliverable, not a redirect one, and no amount of redirect tooling substitutes for it.
