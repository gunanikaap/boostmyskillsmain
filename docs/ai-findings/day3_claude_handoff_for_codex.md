# Day 3 — Claude → Codex Review Packet

> **REMEDIATION UPDATE (after Codex "GO AFTER FIXES").** The first Codex review
> returned GO AFTER FIXES; all five findings are remediated. The authoritative
> current record is `docs/ai-findings/day3_claude_remediation_after_codex.md`.
> **Correction:** this packet originally presented the `.mjs` SQL checks as the
> principal Day 3 evidence and noted DB verification was blocked. That is
> superseded — the local DB (Docker, `localhost:5433`) is up, and the production
> TypeScript services, server-action boundary, storage providers, profile
> persistence and migration atomicity are now proven by
> `tests/integration/*.itest.mts` (`npm run itest`, 132 checks). The `.mjs`
> enrolment/progress files are **secondary SQL contract checks**, relabelled as
> such. Re-review focus and per-finding proof are in the remediation doc §9/§2.

## Review objective

Independently verify Day 3 (learner enrolment, Micro-Programme registration
fan-out, progress records + rollups, stronger ancestor visibility, storage
adapter foundation, minimal learner UI) **without regressing Day 1 catalogue or
Day 2 auth/admin/redirect work**. This is a **read-only first pass** — see the
final instruction. Please return a verdict: **GO / GO AFTER FIXES / NO-GO**.

## Branch / baseline / state

- **Repo:** `D:\boostmyskillsmain\Application` (root `D:\boostmyskillsmain` is not a repo).
- **Branch:** `day3-enrolment-progress-storage`.
- **Baseline commit (branch base & current HEAD):** `b4ee73a`
  ("Fix redirect target validation hardening", tag `day2-auth-admin-redirects-ready`).
- **No Day 3 commit/tag/push.** The full Day 3 diff is the **uncommitted working tree**.
- `git status --short`: 7 modified (tracked), 26 untracked Day 3 files (+ 3 Day 3
  docs). `git diff --check`: clean (LF→CRLF notices only).

## Changed-file list

**Modified (Day 1/Day 2 compatibility — all additive/minimal):**
`.env.example`, `.gitignore`, `package.json`, `app/globals.css`,
`app/courses/[slug]/page.tsx`, `components/learner/ProgramCard.tsx`,
`components/learner/SiteHeader.tsx`.

**Added — DB/seed:** `db/migrations/002_day3_enrolment_progress.sql`,
`db/seeds/day3_units_seed.sql`, `scripts/seed-day3.mjs`.

**Added — server:** `lib/db/tx.ts`, `lib/content/{validators,visibility}.ts`,
`lib/enrollments/{types,enrollInCredential,enrollInProgramme,getEnrollments}.ts`,
`lib/progress/{types,progress,learningSummary}.ts`,
`lib/storage/{types,filePolicy,localStorage,fileMetadata,s3Storage,index}.ts`.

**Added — UI:** `app/programs/[slug]/page.tsx`, `app/account/learning/page.tsx`,
`app/courses/[slug]/actions.ts`.

**Added — tests:** `tests/{hierarchy,enrollment,progress,storage}.check.mjs`.

**Added — docs:** `docs/ai-findings/day3_start_review.md`,
`docs/ai-findings/day3_completion_note.md`, this file.

## Migration / schema summary

- One additive, forward-only, idempotent migration (`002`): indexes only
  (`enrollments(node_id)`, `progress_records(node_id)`, `content_nodes(slug)`).
  **No** new tables/columns/enums; **`001` not edited.**
- Idempotency uses existing `UNIQUE (user_id, node_id)` on enrollments &
  progress_records, and `UNIQUE (parent_id, child_id, relation)` on content_links.
- Enrolment **source** in `enrollments.metadata` (`{source, programme_id}`); unit
  type in `content_nodes.metadata` (`unit_type`). No column added.

## Key implementation decisions

1. **Single visibility authority** — `lib/content/visibility.ts` reuses the exact
   Day 1 `VISIBLE_CTE` (kept byte-for-byte in sync, as `visibility.check.mjs`
   already does). Enrolment, fan-out, progress all gate on it.
2. **Constraint-backed idempotency** — `ON CONFLICT … DO UPDATE … RETURNING (xmax=0)`
   (no read-then-write). Verified with two racing pg clients → one row.
3. **Fan-out in one transaction** (`lib/db/tx.ts` `withTransaction`); ineligible
   linked credentials reported as `skippedCredentialIds`, never enrolled.
4. **Zero-eligible-credentials** → programme registration still **succeeds**
   (creates the programme enrolment, fans out to zero). Documented + tested.
5. **Storage testability** — security-critical key/policy logic in pure
   `filePolicy.ts` (no relative value imports) so the node runner imports it as
   real code; providers compose it and are covered by typecheck/build.
6. **Server-derived identity** — actions carry only a public slug; user id comes
   from `getCurrentUser()`; targets re-resolved through visibility-enforcing
   catalogue queries before the service (which re-validates again).

## Exact progress formula

- node % = completed eligible descendant units / total eligible descendant units × 100.
- programme % = completed eligible units across linked eligible credentials / total × 100 (units deduped by `Set`).
- 0 eligible units → 0% (no NaN/divide-by-zero). Draft/hidden/deleted/
  ancestor-hidden units excluded from numerator **and** denominator.
- `computeSummary` clamps to 0..100 and bounds `completed ≤ total`.

## Programme fan-out rules

Programme must be published+visible+not-deleted (ancestors too). Eligible
credentials = `content_links.relation='includes'` children that are
`credential` **and** effectively visible, ordered by `content_links.position`,
de-duplicated. One programme enrolment + one credential enrolment per eligible
credential, all in one transaction. Ineligible (draft/hidden/deleted/
ancestor-hidden) never enrolled. Idempotent; concurrent runs create no dup rows.

## Hierarchy / visibility rules

`contains`: project→credential, project→programme, credential→section,
section→subsection, subsection→unit. `includes`: programme→credential. Unit
types: video/reading/mcq. Effective visibility = node **and every `contains`
ancestor** published+visible+not deleted. Enforced in services, not components.

## Auth boundary / server-side user derivation

`app/courses/[slug]/actions.ts` (`"use server"`): `getCurrentUser()` →
`redirect('/local-auth')` if anon → re-resolve target by slug
(`getPublished{Credential,Programme}BySlug`, visibility-enforcing) → call service
with `user.id`. No hidden user-id fields trusted. Admin guard unchanged (Day 2).

## Idempotency & transaction implementation

`upsertCredentialEnrollment` (single `ON CONFLICT` upsert, returns `created` via
`xmax=0`); `markUnitProgress` (single `ON CONFLICT` upsert on progress_records);
`withTransaction` wraps a pooled client in BEGIN/COMMIT with ROLLBACK on throw.

## Storage architecture

`filePolicy.ts` (pure: file-class content-type + size rules, `sanitizeFilename`,
`buildObjectKey` = `policy/class/uuid-name`, `assertSafeKey`, `resolveObjectPath`/
`isWithinRoot`) · `localStorage.ts` `LocalStorageProvider` (FS under
`LOCAL_STORAGE_ROOT`, injected metadata store) · `fileMetadata.ts`
`DbFileMetadataStore` (existing `files` table) · `s3Storage.ts`
`S3StorageProvider` (B2 seam, `not_configured` stub) · `index.ts`
`getStorageProvider()`. Interface: putObject/getPublicUrl/getSignedReadUrl/
deleteObject/getFileMetadata. Typed `StorageError` (no fs paths/secrets leak).

## UI routes changed

`/courses/[slug]` (enrol CTA/states), `/programs/[slug]` (new detail+register),
`/account/learning` (new summary), `ProgramCard` (link to detail), `SiteHeader`
(My learning link), `globals.css` (styles).

## Commands executed — exact results

| Command | Result |
|---|---|
| `npm run migrate` | PASS — "Applied 1 migration(s)" (002); re-run no-op. |
| `npm run seed` / `seed:day3` / `seed:redirects` | PASS. |
| `npm run test` (Day 1 visibility) | PASS 13/13. |
| `npm run test:auth` / `test:redirects` | PASS. |
| `npm run test:hierarchy` | PASS (23 checks). |
| `npm run test:enroll` | PASS (18 checks incl. concurrency + fan-out). |
| `npm run test:progress` | PASS (17 checks incl. isolation + empty→0%). |
| `npm run test:storage` | PASS (26 checks incl. traversal + FS round-trip). |
| `npm run test:all` | PASS, exit 0. |
| `npm run typecheck` | PASS, exit 0. |
| `npm run lint` | PASS, 0 errors/0 warnings. |
| `npm run build` | PASS (all routes). |
| Live HTTP smoke (dev :3007) | PASS — anon/learner/admin states, enrol read-path, 67% rollup, `/admin` 307/200 (see completion note §6). |
| `git diff --check` / secret scan / control-byte scan | PASS / no matches / none. |

## Tests added

`tests/hierarchy.check.mjs` (pure validators as real code),
`tests/enrollment.check.mjs`, `tests/progress.check.mjs` (mirror service SQL
against seeded data — the established Day 1/Day 2 pattern), `tests/storage.check.mjs`
(pure filePolicy + real FS round-trip, no DB).

## Tests NOT run / why

- **Server-action click enrol/register via HTTP** — Next encrypts server-action
  references; not curl-able. Write path proven by `test:enroll` (identical SQL);
  read path proven live after DB-seeding an enrolment.
- **S3/B2 seam as a `.mjs` unit test** — `s3Storage.ts` uses relative value
  imports the node runner can't resolve; "compiles + fails clearly" covered by
  typecheck/build + `StorageError('not_configured')` in code.
- **No Playwright** in the repo — not introduced on Day 3.

## Uncertain decisions (please scrutinise)

- **Day 2 Codex review file MISSING** — treated as GO-AFTER-FIXES (resolved) from
  `day2_completion_note.md` (CONDITIONAL PASS, blocking fix at HEAD). Not fabricated.
- **Zero-eligible-credentials programme** → allowed (documented).
- **Enrolment source/updated_at in metadata** (no column) — acceptable, or prefer a migration?
- **Mirrored-SQL tests** for DB services vs importing the real modules (blocked by
  `@/` alias in the node runner) — is the mirror + live smoke sufficient evidence?

## High-risk files to inspect first

1. `lib/content/visibility.ts` — the shared ancestor CTE (correctness of all gating).
2. `lib/enrollments/enrollInProgramme.ts` — transaction + fan-out eligibility + skip logic.
3. `lib/enrollments/enrollInCredential.ts` — upsert / `xmax=0` created flag.
4. `lib/progress/progress.ts` — rollup math, enrolment requirement, per-user scoping.
5. `lib/storage/filePolicy.ts` — traversal/key safety.
6. `app/courses/[slug]/actions.ts` — server-side identity boundary.
7. `db/migrations/002_*.sql` + `db/seeds/day3_units_seed.sql` — additive/idempotent.

## Explicit regression asks

- **Day 1:** `/courses`, `/programs`, `/courses/[slug]` still DB-backed; draft/
  hidden/ancestor-hidden still excluded (`npm run test`).
- **Day 2:** admin guard denies anon/learner, allows admin; redirect resolver +
  open-redirect rejection intact (`npm run test:auth`, `npm run test:redirects`).
- Confirm no Day 1/Day 2 migration/seed/data-access/auth/redirect/admin/test file
  was modified (`git diff --name-only b4ee73a -- <paths>` → empty).

## Verdict requested

Please return **GO**, **GO AFTER FIXES** (with the exact must-fix list), or
**NO-GO**. **Do not modify code during this first review pass** — report findings
only; fixes follow after the verdict.
