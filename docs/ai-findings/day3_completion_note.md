# Day 3 — Completion Note

> **REMEDIATION UPDATE (after Codex "GO AFTER FIXES").** This note predates the
> Codex review. The five findings were remediated — see
> `docs/ai-findings/day3_claude_remediation_after_codex.md` for the authoritative
> current evidence. **Correction to this note:** where earlier text implied the
> `.mjs` SQL checks "prove" the production enrolment/fan-out/progress services,
> that is no longer the claim. Those `.mjs` files are **secondary SQL contract /
> regression checks**. The production TypeScript services, the server-action
> boundary, storage providers, profile persistence, and migration atomicity are
> now behaviourally proven by `tests/integration/*.itest.mts` (run via
> `npm run itest`, 132 checks) against the local database, plus a live-runtime
> `/account/learning` visibility proof. Additional fixes since this note:
> learning-summary effective visibility (P1), fail-closed `STORAGE_PROVIDER` (P2),
> `getPublicUrl` private-key rejection (P3), minimal trusted profile persistence
> (P2, no editor), and runner-owned atomic migrations (P2). No commit/tag/push.

**Mission:** learner enrolment, Micro-Programme registration fan-out, progress
records + rollups, stronger ancestor visibility, and a storage adapter
foundation — without breaking Day 1 catalogue or Day 2 auth/admin/redirect work.

## 1. Status

- **Implementation candidate — READY for Codex review.**
- **Not** finally approved. No final commit, tag, or push has been made. The
  completed Day 3 diff is left uncommitted on branch
  `day3-enrolment-progress-storage` for an independent Codex pass.

## 2. Baseline

- **Repo:** `D:\boostmyskillsmain\Application` (root is not a repo).
- **Starting branch:** `day2-auth-admin-redirects`.
- **Starting commit:** `b4ee73a` — tag `day2-auth-admin-redirects-ready`.
- **Day 1 evidence:** tag `day1-local-db-foundation` (`a1e8d1e`); visibility
  regression **13/13 PASS**; `/courses`, `/programs`, `/courses/[slug]` DB-backed
  and 200 live.
- **Day 2 evidence:** `test:auth`, `test:redirects` PASS; `/admin` denies
  anon/learner (307 → `/forbidden`), allows admin (200); `/terms` → 301 `/tos`.
- **Day 2 Codex verdict:** standalone `day2_codex_review.md` is **MISSING**
  (not fabricated). `day2_completion_note.md` records **CONDITIONAL PASS** with
  the one blocking finding (encoded open-redirect) fixed at HEAD `b4ee73a`.
  Treated as **GO AFTER FIXES, resolved**.

## 3. Day 3 branch

- **Branch:** `day3-enrolment-progress-storage`, based on `b4ee73a` (Day 2 tip).
- **Current state:** working tree modified/untracked (see §3 file list); **HEAD
  still `b4ee73a`** — no Day 3 commit created.
- **Nothing pushed. No tag created.**

## 4. Implementation

### Database
- **Migration added:** `db/migrations/002_day3_enrolment_progress.sql` —
  additive, forward-only, idempotent (`CREATE INDEX IF NOT EXISTS`). Adds
  reverse-lookup indexes only: `enrollments(node_id)`, `progress_records(node_id)`,
  `content_nodes(slug)`. **No** new tables/columns/enums; **no** edit to `001`.
- **Schema decisions:** reused the lean Day 1 schema. Idempotency/concurrency
  rely on the existing `enrollments`/`progress_records` **UNIQUE (user_id, node_id)**
  and `content_links` **UNIQUE (parent_id, child_id, relation)** via `ON CONFLICT`.
  Enrolment **source** (`direct` | `programme`, plus `programme_id`) is stored in
  `enrollments.metadata` jsonb because the shipped schema has no `source`/`updated_at`
  column — avoiding a column migration. Unit type (`video`/`reading`/`mcq`) is
  stored in `content_nodes.metadata` (`unit_type`); no dedicated column.
- **Seed extension:** `db/seeds/day3_units_seed.sql` (+ `scripts/seed-day3.mjs`),
  additive & idempotent (fixed UUIDs, `ON CONFLICT DO NOTHING`). Adds under MC01
  §1: Subsection 1.1 → Unit 1 reading / Unit 2 video / Unit 3 mcq (published) +
  a draft/hidden Unit 4 to prove rollups exclude ineligible units. The Day 1
  seed is untouched.

### Services
- **Visibility (single authority):** `lib/content/visibility.ts` reuses the exact
  Day 1 ancestor `VISIBLE_CTE` (byte-for-byte). `isNodeEffectivelyVisible`,
  `getEligibleProgrammeCredentialIds`, `getEligibleUnitIdsUnder`,
  `getCredentialAncestorId`, `getNodeBasics`. Enrolment, fan-out and progress all
  gate on this — no conflicting rules.
- **Hierarchy validators (pure):** `lib/content/validators.ts` — legal
  parent→child edges (`contains`: project→credential/programme,
  credential→section→subsection→unit; `includes`: programme→credential), allowed
  unit types, self/cycle guard. Zero value imports → imported by tests as real code.
- **Credential enrolment:** `lib/enrollments/enrollInCredential.ts` —
  `enrollUserInCredential(userId, credentialId)` rejects non-credential,
  draft/hidden/deleted, and ancestor-hidden targets; `upsertCredentialEnrollment`
  is the constraint-backed idempotent upsert (`ON CONFLICT … RETURNING (xmax=0)`).
- **Programme fan-out:** `lib/enrollments/enrollInProgramme.ts` —
  `enrollUserInProgramme(userId, programmeId)` validates the programme, resolves
  **eligible** included credentials (published+visible+ancestors), and in **one
  transaction** (`lib/db/tx.ts`) creates the programme enrolment + one credential
  enrolment per eligible credential. Ineligible linked credentials are reported
  as `skippedCredentialIds`, never enrolled. Idempotent; rolls back on write failure.
- **Reads:** `lib/enrollments/getEnrollments.ts` — `isUserEnrolledInCredential`,
  `listUserEnrollments` (per-user only).
- **Progress:** `lib/progress/progress.ts` — `markUnitProgress` (valid+visible
  unit, requires active enrolment in the unit's credential, idempotent upsert),
  `getNodeProgress`/`getCredentialProgress`, `getProgrammeProgress` (deduped
  units across eligible credentials), `computeSummary` (bounded 0–100, 0 on empty).
  `lib/progress/learningSummary.ts` — `listUserLearningProgress`.

### Visibility behaviour
A learner may list/enrol/register/progress **only** when the target and **every
`contains` ancestor** are published + visible + not deleted. Blocked (proven):
published credential under draft/hidden project, published unit under
draft/hidden credential, direct slug/ID access, registration in draft/hidden
programme, and programme fan-out into draft/hidden/deleted/ancestor-hidden
credentials.

### Progress formula (documented fallback; scope docs are silent)
- node % = completed eligible descendant units / total eligible descendant units × 100.
- programme % = completed eligible units across linked eligible credentials / total × 100 (units deduped).
- zero eligible units → 0% (never NaN / divide-by-zero). Draft/hidden/deleted/
  ancestor-hidden units excluded from both numerator and denominator.

### Zero-eligible-credentials fan-out decision (documented)
Registering for a valid published+visible programme **succeeds** even with zero
eligible linked credentials (creates the programme enrolment, fans out to zero).
Deterministic, never bad data; covered by a test.

### Storage foundation
`lib/storage/`: `filePolicy.ts` (pure key/policy/traversal core — content-type +
size rules per file class, `sanitizeFilename`, `buildObjectKey`, `assertSafeKey`,
`resolveObjectPath`/`isWithinRoot`), `localStorage.ts` (`LocalStorageProvider`
under `LOCAL_STORAGE_ROOT`, metadata via injected store), `fileMetadata.ts`
(`DbFileMetadataStore` → existing `files` table), `s3Storage.ts` (Backblaze B2
S3 seam — compiling stub, fails with `StorageError('not_configured')`),
`index.ts` (`getStorageProvider()` on `STORAGE_PROVIDER`). Interface:
`putObject`, `getPublicUrl`, `getSignedReadUrl`, `deleteObject`, `getFileMetadata`.

### UI routes/components
- `app/courses/[slug]/page.tsx` — server-side enrol CTA: anon → "Sign in to
  register"; learner → "Register for free" (server action); enrolled → "You're
  enrolled" + link to My learning; safe error banner. No player/certificate.
- `app/programs/[slug]/page.tsx` — **new**: title, context, code/org, ordered
  linked credentials, register/registered/anon states.
- `app/account/learning/page.tsx` — **new**: enrolled credentials + programmes
  with status + progress bar + empty states; anon sign-in prompt.
- `app/courses/[slug]/actions.ts` — **new** server actions (identity derived
  server-side; forms carry only a public slug; targets re-resolved through
  visibility-enforcing queries).
- `components/learner/ProgramCard.tsx` — programme cards link to detail.
- `components/learner/SiteHeader.tsx` — "My learning" nav link.
- `app/globals.css` — appended CTA + My-learning styles.

## 5. Compatibility changes (every Day 1/Day 2 file changed)

| File | Why | Why minimal/safe |
|------|-----|------------------|
| `app/courses/[slug]/page.tsx` | Day 3 enrol CTA + enrolled state | Adds server-derived state + CTA branch only; existing markup/queries intact; visibility still via `getPublishedCredentialBySlug`. |
| `components/learner/ProgramCard.tsx` | Make programmes clickable → `/programs/[slug]` | Wrapped title/image in `Link`, changed dead `#` to detail link. No data changes. |
| `components/learner/SiteHeader.tsx` | "My learning" entry point | One nav link added. |
| `app/globals.css` | Style new CTA/progress elements | Appended a scoped block; no existing rules edited. |
| `.env.example` | Storage vars (`STORAGE_PROVIDER`, `LOCAL_STORAGE_ROOT`, blank `B2_*`) | Additive, placeholders only, no secrets. |
| `.gitignore` | Ignore `/.local-storage/` | Additive one line. |
| `package.json` | Day 3 scripts (`seed:day3`, `test:hierarchy/enroll/progress/storage`, extend `test:all`) | Scripts only; deps unchanged. |

**No** Day 1/Day 2 migration, seed, data-access, auth, redirect, admin, or
existing-test file was modified. Confirmed via
`git diff --name-only b4ee73a -- <those paths>` → empty.

## 6. Verification table

All commands run in `Application/` (npm, Node 24, Postgres on 5433, `AUTH_PROVIDER=local`).

| Command / check | Result | Evidence |
|---|---|---|
| `npm run migrate` (applies `002`) | **PASS** | "Applied 1 migration(s)"; re-run → "Nothing to migrate". |
| `npm run seed` (Day 1) | **PASS** | project 2 / programme 2 / credential 4 / section 5. |
| `npm run seed:day3` | **PASS** | subsection 1 / unit 4 (3 published + 1 draft). |
| `npm run seed:redirects` | **PASS** | 2 rows. |
| `npm run test` (Day 1 visibility) | **PASS** | 13/13. |
| `npm run test:auth` | **PASS** | admin allowed; learner/anon/forged-role/inactive denied. |
| `npm run test:redirects` | **PASS** | `/terms`→`/tos`; open-redirect + encoded payloads rejected. |
| `npm run test:hierarchy` | **PASS** | valid/invalid edges, unknown kinds/relations/unit types, self/cycle. |
| `npm run test:enroll` | **PASS** | visibility gate; idempotent + **concurrent** single-row; fan-out = [MC01], skips hidden MC03; programme idempotent; source=programme. |
| `npm run test:progress` | **PASS** | eligible=3 (draft unit excluded); requires enrolment; 0%/67%/100%; empty→0%; per-learner isolation. |
| `npm run test:storage` | **PASS** | key gen, traversal/backslash/drive/NUL/control rejection, within-root, content-type/size policy, FS round-trip. |
| `npm run test:all` | **PASS** | exit 0 (all suites above). |
| `npm run typecheck` | **PASS** | exit 0. |
| `npm run lint` | **PASS** | 0 errors, 0 warnings. |
| `npm run build` | **PASS** | routes incl. `/account/learning`, `/programs/[slug]`, `/courses/[slug]`. |
| Live HTTP (dev :3007) — anon | **PASS** | `/courses` `/programs` `/account/learning` `/courses/[slug]` `/programs/[slug]` → 200; anon credential → "Sign in to register"; anon learning → sign-in prompt; anon `/admin` → 307 `/forbidden`. |
| Live HTTP — learner cookie | **PASS** | not-enrolled credential → "Register for free"; `/admin` → 307; learning empty state. |
| Live HTTP — after DB-seeded enrolment+2/3 progress | **PASS** | credential → "You're enrolled" + "Go to My learning"; learning → credential + **67% · 2 of 3 units complete**; then demo rows cleaned up. |
| Live HTTP — admin cookie | **PASS** | `/admin` → 200, "BoostMySkills Admin". |
| `git diff --check` | **PASS** | no conflict markers / whitespace errors (LF→CRLF notices only). |
| Secret scan (changed+untracked) | **PASS** | no matches; only `.env.example` tracked (placeholders). |
| Server-action click enrol/register via HTTP | **BLOCKED (MANUAL)** | Next encrypts server-action refs; cannot curl. Write path proven by `test:enroll` (same SQL) + read path proven live. Manual repro in §8. |
| S3/B2 seam runtime unit test | **NOT APPLICABLE (as a `.mjs` unit test)** | `s3Storage.ts` uses relative value imports the node runner can't resolve; "compiles + fails clearly when unconfigured" is covered by `typecheck`/`build` + code (`StorageError('not_configured')`). |

## 7. Security / integrity

- **Server-side identity:** every enrol/register/progress path derives the user
  via the Day 2 `getCurrentUser()` at the route/action boundary. Forms carry only
  a public slug; **no client-supplied user id** is ever trusted. Services take a
  trusted internal `userId`.
- **Idempotency / concurrency:** DB `UNIQUE (user_id, node_id)` + `ON CONFLICT`
  (not read-then-write). Proven with two racing clients → exactly one row.
- **Ancestor visibility:** enforced in the shared `visibility.ts` service (same
  CTE as the catalogue), not in components. Direct slug/ID access to hidden/
  ancestor-hidden nodes is blocked.
- **Transactions:** programme fan-out runs in a single `withTransaction`; rolls
  back on any write failure.
- **Storage path safety:** untrusted filenames never used verbatim; keys are
  `policy/class/uuid-sanitizedName`; traversal/absolute/backslash/drive/control
  chars rejected; every path re-checked to stay inside the root; private paths
  never exposed; typed `StorageError` (no fs paths/secrets leaked); test objects
  live only under git-ignored `.local-storage`.
- **Secret handling:** `.env`/`.env.local` remain git-ignored; only
  `.env.example` (placeholders) tracked; no secret printed.

## 8. Demo instructions

```
npm run db:up          # Postgres on 5433 (already healthy here)
npm run migrate        # applies 002 (idempotent)
npm run seed           # Day 1 content (resets)
npm run seed:day3      # MC01 section > subsection > units
npm run seed:redirects # /terms -> /tos
npm run dev            # http://localhost:3000
```
1. `/courses` and `/courses/advanced-design-of-sustainable-cities` load (Day 1).
2. `/local-auth` → choose **Leo Learner**.
3. On the credential page click **Register for free** → refresh shows **You're enrolled**.
4. `/programs` → open **Sustainable Energy Technologies…** → **Register for free**
   (fans out to its published credential MC01; hidden MC03 skipped).
5. `/account/learning` → enrolled credential + programme with progress %.
6. Try `/courses/orphan-under-hidden-project` (ancestor-hidden) → 404 / denied.
7. `/admin`: anonymous → `/forbidden`; Leo (learner) → `/forbidden`; **Ada Admin** → dashboard.
8. Redirect + storage evidence: `npm run test:redirects`, `npm run test:storage`.

## 9. Known limitations / deferred

- No course player, unit rendering, MCQ scoring/attempt UI, certificates — out of scope.
- Server-action click path not automated (Next action encryption) — proven via
  service SQL test + live read path; manual repro above.
- S3/B2 provider is a compiling stub (no SDK/network) until a later day.
- Local signed URL is a dev pseudo-signature (real signing lands with S3/B2).
- Full global redirect catch-all remains Day 9 (unchanged from Day 2).

## 10. Definition-of-done checklist

- [x] Day 1 catalogue pages still work; Postgres/migrations/seed intact.
- [x] Published-only + ancestor visibility preserved/strengthened.
- [x] Day 2 auth adapter, local-auth fallback, admin guard, redirect resolver intact.
- [x] Published visible credential enrolment works; draft/hidden/ancestor-hidden denied.
- [x] Credential enrolment idempotent (incl. concurrent).
- [x] Programme registration works; creates programme enrolment; fans out to
      eligible credentials; skips ineligible; idempotent.
- [x] Progress service + credential/programme rollups; empty → 0%; per-learner only.
- [x] Local storage provider works in a focused test; B2 seam compiles/fails clearly.
- [x] `.env.example` updated; `.local-storage` git-ignored; no secrets committed/printed.
- [x] Learner UI follows the BoostMySkills direction.
- [x] lint / typecheck / test / build all PASS.
- [x] Start review, completion note, Codex handoff written.
- [x] No final commit, tag, or push.

## 11. Suggested post-Codex commit & tag (DO NOT run until Codex GO)

- Commit: `Day 3 enrolment progress and storage foundation`
- Tag: `day3-enrolment-progress-storage`
