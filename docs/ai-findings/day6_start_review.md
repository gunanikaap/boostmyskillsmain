# Day 6 — Start Review (Admin Content CRUD, Publish/Hide, Banners)

This note was written **before any implementation code was changed**. Creating this file is the
first permitted repository change of Day 6. Every command result recorded in section 12 was
actually executed against the untouched reviewed Day 5 base; nothing below is assumed.

Authoritative specification: `D:\boostmyskillsmain\boostmyskills_day6_authoritative_spec.md`
(verified complete: starts with "We are starting Day 6 of the BoostMySkills local MVP build.",
contains Steps 0–16, contains the new-test list through test 61, ends with the heading
"Day 6 main message:" and the sentence "This prepares the app for Day 7's native builder without
turning Day 6 into a full CMS.").

Note: the spec was referenced to me as `Day6_AUTHORITATIVE_SPEC.md`. No such file exists. The file
above is the only specification document in the tree and matches every required marker, so it was
treated as authoritative.

---

## 1. Repository location

- Git root / package root: `D:\boostmyskillsmain\Application`
- Package manager: npm (`package-lock.json`, lockfileVersion 3)
- Remote: `origin` → `https://github.com/gunanikaap/boostmyskillsmain.git`
- Everything outside the git root (`Scope Documents`, `audit`, `olx_samples`,
  `openedx_mongo_prod`, `Existing Code Repo`, `Code Review Outputs`) is **read-only reference
  material** and is not part of the repository.

## 2. Git state — clean-tree gate

Re-run immediately before this file was written (previous results treated as historical only):

| Command | Result |
| --- | --- |
| `git status --short` | exit 0, **no output — clean** |
| `git status --porcelain=v1 --untracked-files=all` | **0 lines** — no untracked files either |
| `git branch --show-current` | `day5-certificates-verification` |
| `git rev-parse HEAD` | `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` |
| `git rev-list -n1 day5-certificates-verification-reviewed` | `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` |

**The working tree is clean. There is no pre-existing uncommitted or untracked Day 1–5 work.**
The clean-tree gate passes. No reset, clean, stash, restore, rebase, amend, or force command was
run at any point.

### Authoritative Day 6 base

`HEAD` is byte-identical to the reviewed Day 5 tag, so the base is unambiguous:

- Base commit: `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` ("Record Day 5 Codex GO re-review")
- Base tag: `day5-certificates-verification-reviewed`
- Day 6 branch: `day6-admin-content-crud-publish`, created from this exact commit.

## 3. Day 1–5 completion status

| Day | Complete? | Tag | Final Codex verdict |
| --- | --- | --- | --- |
| 1 | Yes | `day1-local-db-foundation` | No verdict on record (no Day 1 review docs were ever written) |
| 2 | Yes | `day2-auth-admin-redirects-ready` | Conditional pass → **GO after fixes** |
| 3 | Yes | `day3-enrolment-progress-storage` | **GO** (`day3_codex_rereview.md`) |
| 4 | Yes | `day4-player-mcq-olx-smoke-reviewed` | NO-GO → **GO on re-review** (`day4_codex_rereview.md`) |
| 5 | Yes (US-L-16 PARTIAL) | `day5-certificates-verification-reviewed` | GO after fixes → **GO on re-review** |

### Day 5 Codex verdict — the gate that matters

`docs/ai-findings/day5_codex_rereview.md:5` states the verdict plainly:

> **GO**
>
> No new P0-P3 findings were found. Both prior findings are resolved by the single remediation
> commit currently at `HEAD`.

Both Day 5 findings are closed: **D5-CX-001** (P1 — certificate eligibility counted MCQ attempts
from a *different* credential that shared a unit; fixed by scoping `getBestAttemptsPerUnit` on
`user_id`, `credential_id`, `node_id`) and **D5-CX-002** (P2 — a false `git diff --check` pass
claim in the completion note; corrected). Line 90 closes with
`FINAL CODEX RE-REVIEW VERDICT: GO`.

**Day 5 is GO. The Day 6 gate passes.**

Caution carried forward: the *unreviewed* tag `day4-player-mcq-olx-smoke` deliberately still points
at the pre-fix NO-GO state. The correct Day 4 reference is
`day4-player-mcq-olx-smoke-reviewed` (`8d22db2`). Day 6 branches from Day 5, so this only matters if
anything ever diffs against Day 4.

## 4. Existing routes (before Day 6)

Learner / public:
- `app/page.tsx` — home; reuses `ProgramCard` for trending programmes
- `app/courses/page.tsx` — credential catalogue (`listPublishedCredentials`)
- `app/courses/[slug]/page.tsx` — credential detail + enrol form; renders `banner_url`
- `app/courses/[slug]/actions.ts` — `enrolInCredentialAction`, `enrolInProgrammeAction`
- `app/programs/page.tsx` — programme catalogue (`listPublishedProgrammes`)
- `app/programs/[slug]/page.tsx` — programme detail; **renders no banner today**
- `app/learn/[credentialSlug]/page.tsx` + `[unitId]/page.tsx` + `actions.ts` — the enrolment-gated player
- `app/account/learning/page.tsx`, `app/account/certificates/page.tsx`
- `app/certificates/[certificateUuid]/page.tsx` — public verification, no auth by design
- `app/terms/route.ts` — the only route handler in the repo
- `app/local-auth/page.tsx` — dev-only user switcher; `app/forbidden/page.tsx`; `app/tos/page.tsx`

Admin (the entire existing admin surface):
- `app/admin/layout.tsx` — 20 lines. `requireAdmin()` at line 18 before any markup,
  `dynamic = "force-dynamic"`, `robots: { index: false }`. Renders only `<div className="admin-shell">`.
  **There is no nav.**
- `app/admin/page.tsx` — a static grid of five placeholder cards, all badged "Coming soon".
  Two of them ("Content", "Programmes") are exactly the Day 6 targets.
- `app/admin/admin.css` — 84 lines, dark slate theme. Has `.admin-shell/.admin-main/.admin-header/
  .admin-grid/.admin-card/.admin-badge/.admin-foot`. **No form, table, input, or button styles.**

**There is no `app/api/` directory and no `middleware.ts`.** All mutations are server actions.
`app/admin/*` was on the do-not-touch list for Days 3 and 4; Day 6 is the day that lifts.

## 5. Existing migrations and tables

Migrations in `db/migrations/`, applied in filename order, tracked in `schema_migrations`:

| File | Purpose |
| --- | --- |
| `001_core_schema.sql` | 12 tables + 4 enums + `set_updated_at()` trigger |
| `002_day3_enrolment_progress.sql` | indexes only (additive, idempotent) |
| `003_day4_assessment.sql` | additive columns on `assessment_attempts` |
| `004_day5_certificates.sql` | additive columns/constraints on `certificates` |

All eight tables the spec names already exist: `users`, `content_nodes`, `content_links`, `files`,
`settings`, `audit_events`, `redirects`, `schema_migrations`.

### `content_nodes` — already models everything Day 6 needs

- `node_type` enum: `project | programme | credential | section | subsection | unit`
- `publication_status` enum: `draft | published | archived`, **DEFAULT `draft`**
- `visibility` enum: `visible | hidden`, **DEFAULT `hidden`** (a *separate* axis, not a boolean)
- `deleted_at timestamptz` — a third axis (soft delete)
- `metadata jsonb NOT NULL DEFAULT '{}'`
- `banner_url text` — **already populated and already rendered by the learner UI**
- Content columns: `slug, title, subtitle, organisation, code, project_code, summary,
  learning_objectives, duration_text, position, published_at`
- `CREATE UNIQUE INDEX content_nodes_type_slug_uidx ON content_nodes (node_type, slug)
   WHERE deleted_at IS NULL` — slug uniqueness is **per node_type**, and soft-deleted rows free the slug.

The draft/published and visible/hidden split maps exactly onto US-A-12 (publish) and US-A-13
(hide/unhide), which the user stories describe as two independent operations.

### `content_links`

`parent_id`, `child_id` (both FK `content_nodes` ON DELETE CASCADE), `relation text CHECK IN
('contains','includes')`, `position integer NOT NULL DEFAULT 0`, and
`UNIQUE (parent_id, child_id, relation)` plus `CHECK (parent_id <> child_id)`.

- `contains` = structural containment; **this is the only relation the ancestor-visibility CTE walks.**
- `includes` = programme→credential membership. Deliberately excluded from the visibility recursion,
  so a programme's visibility never gates its credentials.
- The unique edge index gives duplicate-link prevention **at the database level** (an `ON CONFLICT
  DO NOTHING` target), and `position` gives stable link ordering. Both Day 6 requirements are
  already schema-supported.

### `files` and `audit_events`

- `files`: `id, node_id (FK, ON DELETE SET NULL), kind, storage_key, public_url, content_type,
  byte_size, metadata jsonb, created_at, deleted_at`. Written **only** by
  `DbFileMetadataStore.save()` via the storage provider's `putObject`.
- `audit_events`: `id, actor_id (FK users, ON DELETE SET NULL), action text NOT NULL, entity_type,
  entity_id, summary, diff jsonb, created_at`, indexed on `(entity_type, entity_id)`.
  **Nothing writes audit events today** — there is no helper, no action-naming convention, and no
  established metadata shape. Day 6 defines them.

### Deletion behaviour (constrains "hide" semantics)

`enrollments`, `progress_records`, `assessment_attempts`, and `certificates` all FK to
`content_nodes` with **ON DELETE RESTRICT**. A hard delete of a credential that has an issued
certificate is refused by the database. This is a safety property, and it is why admin "removal"
must be soft (hide / `deleted_at`) — which is what the spec requires anyway. Day 6 adds **no delete
operation at all** (Step 6: "no delete required today").

## 6. Existing services Day 6 must reuse (not duplicate)

| Concern | Module | Note |
| --- | --- | --- |
| Admin guard | `lib/auth/requireAdmin.ts:16` | Re-reads the user from the DB and authorizes on `users.role`; never trusts a client claim. Redirects to `/forbidden`. |
| Role predicates | `lib/auth/roles.ts` | `authorizeAdmin()` — pure, no value imports |
| DB access | `lib/db/pool.ts:25` `query<T>()`, `lib/db/tx.ts:11` `withTransaction`/`Queryable` | Raw parameterised `pg`. **No ORM.** Every service takes an optional `db: Queryable = { query }` last arg so it can enlist in a caller's transaction. |
| Ancestor visibility | `lib/content/visibility.ts` (`VISIBLE_CTE`) | The single source of truth. **Do not rewrite.** |
| Learner catalogue reads | `lib/db/content.ts` | Holds a second byte-identical copy of the CTE ("keep in sync") |
| Hierarchy rules | `lib/content/validators.ts` | `CONTAINS_RULES`, `INCLUDES_RULES`, `validateHierarchyEdge()`, `edgeWouldCycle()` — **written for admin CRUD, never yet wired to a write path** |
| Storage | `lib/storage/{index,localStorage,filePolicy,fileMetadata}.ts` | `getStorageProvider()`, `putObject()`, `buildObjectKey()`, `validateUpload()` |
| Enrolment / fan-out | `lib/enrollments/*` | Programme fan-out already filters on effective visibility |

### The action convention to copy

`lib/enrollments/enrolActions.ts` is the house pattern: a thin `"use server"` wrapper in
`app/<route>/actions.ts` binds `revalidatePath`/`redirect`, and the real logic lives in a `lib/`
module that imports no `next/*` (so `tsx` can test it directly) and returns result objects. The
governing comment at `enrolActions.ts:44` is the rule Day 6 must extend to admin writes:

> Identity is ALWAYS server-derived. Any `userId` in FormData is ignored.

## 7. Existing content validators

`lib/content/validators.ts` already encodes the only legal tree shape:

```
contains:  project → [credential, programme]
           credential → [section] → [subsection] → [unit]
           programme → []            (programmes group via 'includes', not 'contains')
includes:  programme → [credential]
```

plus `isNodeType()`, `isUnitType()`, `validateHierarchyEdge(parentType, childType, relation)`, and
`edgeWouldCycle(parentId, childId, parentAncestorIds)`.

**This is the single most directly relevant open item in the whole review.**
`day3_codex_review.md:131` records:

> invalid content links can still be inserted by SQL or future writes unless future admin CRUD
> explicitly calls these validators … **Regression test:** when admin CRUD lands, content-link
> creation must call the validator through the production write path and reject invalid edges,
> self edges, and cycles.

Day 6 is that day. Programme→credential linking **must** go through `validateHierarchyEdge`.

## 8. Existing storage adapter functions

| Function | File | Behaviour |
| --- | --- | --- |
| `getStorageProvider()` | `lib/storage/index.ts:34` | Reads `STORAGE_PROVIDER`; **fails closed** (`StorageError('invalid_provider')`) on an unknown value. Caches the instance. |
| `putObject()` | `lib/storage/localStorage.ts:37` | Validates → builds key → writes under `LOCAL_STORAGE_ROOT` → persists a `files` row → returns `publicUrl` |
| `getPublicUrl()` | `lib/storage/localStorage.ts:77` | **Throws `StorageError('private_key')`** unless the key starts with `public/` |
| `buildObjectKey()` | `lib/storage/filePolicy.ts:94` | `` `${policy}/${fileClass}/${randomUUID()}-${sanitizeFilename(name)}` `` — the raw filename is **never** the key |
| `validateUpload()` | `lib/storage/filePolicy.ts:108` | Content-type allowlist + size cap + non-empty |
| `assertSafeKey()` / `isWithinRoot()` | `lib/storage/filePolicy.ts:82,126` | Reject `..`, backslashes, leading `/`, control chars, `:` — traversal defence |

A `banner` file class **already exists** and is exactly the Day 6 shape
(`lib/storage/filePolicy.ts:40`):

```ts
banner: { policy: "public", contentTypes: ["image/png","image/jpeg","image/webp"], maxBytes: 5 * MB }
```

The S3/B2 provider is a compiling **stub** that throws `not_configured` on every call. Day 6 uses
the local provider only, per Step 9 ("local storage provider is enough for Day 6 demo").

### Blocking gap: nothing serves `/local-storage/*`

`localStorage.ts:33` sets `publicBaseUrl = "/local-storage"`, but there is **no
`app/local-storage/` route, no rewrite in `next.config.mjs`, and `.local-storage/` is not under
`public/`**. An uploaded banner would be stored, would get
`public_url = /local-storage/public/banner/<uuid>-name.jpg` in `files`, and would **404 in the
browser**. This is a known hole, recorded at `day3_codex_review.md:121`
("No local serving route for public or signed URLs was found").

Day 6 cannot satisfy Step 9 ("show banner on learner catalogue/detail pages after publish")
without closing it. See section 10.

## 9. Available scripts

From `package.json`:

- Quality: `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), `build` (`next build`), `dev`, `start`
- Database: `db:up`, `db:down`, `db:wait`, `migrate`, `seed`, `seed:redirects`, `seed:day3`,
  `seed:day4`, `seed:all`
- Unit checks (`tests/*.check.mjs`, plain node): `test`, `test:auth`, `test:redirects`,
  `test:hierarchy`, `test:enroll`, `test:progress`, `test:storage`, `test:all`, `test:reading`,
  `test:youtube`, `test:olx-map`, `test:olx-parser`
- Integration (`tests/integration/*.itest.mts` under `tsx`, real DB): `itest:enroll`,
  `itest:progress`, `itest:storage`, `itest:action`, `itest:profile`, `itest:migrate` (chained as
  `itest`), plus `itest:player`, `itest:mcq`, `itest:binding`, `itest:seed-day4`,
  `itest:certificates`
- Smokes: `olx:smoke`, `storage:smoke`
- **`verify:all`** = `test:all && test:reading && test:youtube && test:olx-map && test:olx-parser &&
  itest && itest:player && itest:mcq && itest:binding && itest:seed-day4 && itest:certificates &&
  olx:smoke && storage:smoke`

Notes that shape Day 6 testing:
- `verify:all` does **not** include `typecheck`, `lint`, or `build` — those must be run separately.
- **There is no test framework** (no Jest/Vitest/node:test) and **Playwright is not installed**.
  Day 6 tests must be `tests/*.check.mjs` (pure logic) or `tests/integration/*.itest.mts` using
  `tests/integration/harness.mts`, and registered in `verify:all`. Per Step 13, Playwright will not
  be added.
- **No dependency may be added without explicit permission** — the standing rule that forced the
  Day 5 PDF Option C. Day 6 needs none.
- `verify:all` requires non-sandboxed execution: the storage smoke writes `.local-storage/__test__`
  and fails with `EPERM` under the sandbox.

## 10. Files that MUST NOT be touched

Historical migrations and seeds — **never rewritten**:
- `db/migrations/001_core_schema.sql`, `002_day3_enrolment_progress.sql`,
  `003_day4_assessment.sql`, `004_day5_certificates.sql`
- `db/seeds/day1_seed.sql`, `day2_redirects_seed.sql`, `day3_units_seed.sql`, `day4_*`
- Any Day 6 migration would have to be a new `005_*` file. **See section 11: none is required.**

Reuse, do not rewrite:
- `lib/auth/*` — the guard is correct as-is; Day 6 *calls* it, it does not change it
- `lib/content/visibility.ts` — the ancestor CTE is the visibility authority
- `lib/db/content.ts`, `lib/db/pool.ts`, `lib/db/tx.ts`
- `lib/redirects/*`, `lib/enrollments/*`, `lib/progress/*`
- `lib/player/grade.ts` (the authoritative scorer), `lib/player/unitContent.ts`,
  `lib/player/getUnitForLearner.ts` — Day 4 answer-key safety and unit↔credential binding
- `lib/certificates/*` — Day 5 issuance, eligibility scoping, and public view allowlist
- `lib/storage/*` — extend by composition; do not weaken `getPublicUrl`'s `private_key` throw or
  `getStorageProvider`'s fail-closed behaviour
- `scripts/migrate.mjs`, `scripts/migrateCore.mjs`, `scripts/seed*.mjs`
- Existing tests: `tests/visibility.check.mjs`, `tests/admin-guard.check.mjs`,
  `tests/redirects.check.mjs`, and every `tests/integration/*.itest.mts`
- `package-lock.json` — no dependency changes

Honesty constraint inherited from Day 5: `app/account/certificates/page.tsx` is covered by a test
asserting the markup contains **no** PDF download affordance (no `.pdf` href, no "Download" button,
not even a disabled-looking one). Day 6 must not reintroduce one.

## 11. Migration / schema decision

**Decision: no Day 6 migration. No schema change.**

Every Day 6 requirement is already representable:

| Requirement | Representation | Migration? |
| --- | --- | --- |
| Project / Credential / Programme records | `content_nodes` rows, `node_type` = `project`/`credential`/`programme` | no |
| Draft-by-default | `publication_status` DEFAULT `draft` (already) | no |
| Hidden-by-default | `visibility` DEFAULT `hidden` (already) | no |
| Publish / hide / unhide | `UPDATE` on those two columns + `published_at` | no |
| Programme → credential links | `content_links` with `relation = 'includes'` | no |
| Link ordering | `content_links.position` (already) | no |
| Duplicate-link prevention | `UNIQUE (parent_id, child_id, relation)` (already) | no |
| Credential → project link | `content_links` with `relation = 'contains'` | no |
| Banner file metadata | `files` row via `putObject` (already) | no |
| Banner reference on the node | `content_nodes.metadata.bannerFileId` **and** the existing `banner_url` column set to the returned public URL | no |
| Author (US-A-01, no column exists) | `content_nodes.metadata.author` | no |
| Audit events | `audit_events` (exists, unused) | no |
| Admin list indexes | `content_nodes_type_idx` and `content_nodes_publication_idx` already exist | no |

Two points worth stating explicitly, because the spec allows a migration here and I am declining it:

1. **Banner.** Step 3 says "Prefer storing banner reference in `content_nodes.metadata.bannerFileId`
   unless the existing code already uses a direct column." Both are true here, so Day 6 does **both**:
   it records `metadata.bannerFileId` (the durable link to the `files` row — provenance, content
   type, size) *and* writes the returned public URL into the existing `banner_url` column. That
   second write is what makes the banner appear on the learner catalogue with **zero changes to the
   card components**, since `CourseCard`/`ProgramCard`/`MediaPlaceholder` already render
   `banner_url`, and `banner_url` is already in the `NODE_COLUMNS` select list. No
   `banner_file_id` column is needed.
2. **Author.** US-A-01 requires an Author field on credentials and no column exists. Rather than add
   one, it goes in `metadata.author`. This keeps Day 6 to zero schema change, which the spec and the
   operating brief both prefer.

## 12. Baseline completeness

### 12.1 Runtime and environment

| Item | Value |
| --- | --- |
| Package manager | npm (`package-lock.json`, lockfileVersion 3) |
| Next.js | 15.5.20 |
| Database target | `localhost:5433`, database `boostmyskills_local` (local Docker via `docker-compose.yml`) |
| Target is local/dedicated? | **Yes** — verified: host resolves to `localhost`, non-standard local port 5433, `boostmyskills_local`. Not UAT, not Production. |
| Auth provider | `local` (dev switcher). Fails closed under `NODE_ENV=production`. |
| Storage provider | `local` (`.local-storage`, gitignored) |

No credentials, connection strings or environment values were printed at any point — only host class,
port and database name.

### 12.2 Command inventory — every suite `verify:all` invokes

`verify:all` is an aggregate of **15** child suites (13 before Day 6, plus the two Day 6 suites).
It does **not** include `typecheck`, `lint` or `build`; those were run separately.

| # | Child command | Suite |
| --- | --- | --- |
| 1 | `test` | `tests/visibility.check.mjs` |
| 2 | `test:auth` | `tests/admin-guard.check.mjs` |
| 3 | `test:redirects` | `tests/redirects.check.mjs` |
| 4 | `test:hierarchy` | `tests/hierarchy.check.mjs` |
| 5 | `test:enroll` | `tests/enrollment.check.mjs` |
| 6 | `test:progress` | `tests/progress.check.mjs` |
| 7 | `test:storage` | `tests/storage.check.mjs` |
| 8 | **`test:admin-content`** | `tests/admin-content.check.mjs` *(Day 6, new)* |
| 9 | `test:reading` / `test:youtube` / `test:olx-map` / `test:olx-parser` | unit checks |
| 10 | `itest` | `enrollment`, `progress`, `storage`, `action`, `profile`, `migrate` (6 integration suites) |
| 11 | `itest:player` / `itest:mcq` / `itest:binding` / `itest:seed-day4` | Day 4 integration |
| 12 | `itest:certificates` | Day 5 integration |
| 13 | **`itest:admin-content`** | Day 6 integration *(new)* |
| 14 | `olx:smoke` | `scripts/olx-smoke.mts` |
| 15 | `storage:smoke` | `tests/integration/storage-static.itest.mts` |

### 12.3 Pre-change baseline — run on the untouched base `4524a35`

Every command below was executed **before any implementation code existed** (only
`day6_start_review.md` was present, which is inert).

| Command | Exit | Result |
| --- | --- | --- |
| `npm run db:up` | 0 | container `bms-local-db` running |
| `npm run db:wait` | 0 | "Database is ready." |
| `npm run migrate` | 0 | all 4 migrations already applied; nothing to do |
| `npm run seed:all` | 0 | seeds applied idempotently |
| `npm run typecheck` | 0 | clean |
| `npm run lint` | 0 | clean |
| `npm run verify:all` | 0 | all 13 then-existing suites PASSED |
| `npm run build` | 0 | production build succeeded |
| `git status --short` | 0 | clean (only the start-review note untracked) |

**No pre-existing regression was found, so no baseline repair was required.**

### 12.4 Known gap in the pre-change baseline — declared, not hidden

Route-level HTTP smoke was **NOT RUN** before implementation. The repository has no route-level
HTTP/browser test tooling (Playwright is not installed and may not be added), and this has been a
standing gap since Day 4, flagged by Codex ("source-string checks are weaker than HTTP-level tests").

Rather than leave it, route-level HTTP smoke **was performed against the real running application**
during verification, covering both the Day 1–5 regression surface and the Day 6 surface. Those
results are recorded in the completion note. Where a Day 1–5 requirement is now backed by a real HTTP
response rather than by source inspection, the coverage matrix says so.

### 12.5 Post-baseline working tree

`git status --short --untracked-files=all` after the baseline showed only Day 6 paths (all
classified, all mine). `git diff --check` exits 0. `.env`, `.env.local`, `.local-storage/` and
`next-env.d.ts` are gitignored and were never staged. No tracked file was changed by any baseline
command — notably, `olx:smoke` regenerates `docs/ai-findings/day4_olx_smoke_report.md` and it
regenerated **identically**, leaving the tree clean.

### 12.6 Gate

**Baseline complete: YES. Blocker: none.**

## 13. Proposed Day 6 files

### New — admin services (`lib/admin/content/`)

| File | Contents |
| --- | --- |
| `lib/admin/content/types.ts` | Input/result types; the `AdminResult<T>` discriminated union |
| `lib/admin/content/validators.ts` | `validateProjectInput`, `validateCredentialInput`, `validateProgrammeInput`, `checkPublishReadiness`, `slugify` — pure, no value imports (so `.check.mjs` can import the real code) |
| `lib/admin/content/slug.ts` | `generateUniqueSlug(nodeType, title)` — collision-safe against the per-type partial unique index |
| `lib/admin/content/nodes.ts` | Shared `content_nodes` read/write helpers (parameterised SQL, `Queryable`) |
| `lib/admin/content/projects.ts` | `listAdminProjects`, `getAdminProject`, `createProject`, `updateProject` |
| `lib/admin/content/credentials.ts` | `listAdminCredentials`, `getAdminCredential`, `createCredential`, `updateCredential` |
| `lib/admin/content/programmes.ts` | `listAdminProgrammes`, `getAdminProgramme`, `createProgramme`, `updateProgramme`, `setProgrammeCredentials` |
| `lib/admin/content/publishing.ts` | `publishNode`, `hideNode`, `unhideNode` (+ the credential/programme-named wrappers the spec lists) |
| `lib/admin/content/bannerUpload.ts` | `uploadBanner` — 2 MB cap, MIME sniff, delegates to `getStorageProvider().putObject` |
| `lib/admin/content/audit.ts` | `recordAuditEvent(actorUserId, action, entityType, entityId, metadata, db?)` |
| `lib/admin/content/adminActions.ts` | `next/*`-free action logic + `*Deps` interfaces, mirroring `lib/enrollments/enrolActions.ts` |

### New — admin routes (`app/admin/`)

`/admin/content` (hub), and for each of projects / credentials / programmes: `list`, `/new`,
`/[id]`, `/[id]/edit`, plus one `actions.ts` per area holding the `"use server"` wrappers.

### New — banner serving route

`app/local-storage/[...key]/route.ts` — streams a **public/**-prefixed key from
`LOCAL_STORAGE_ROOT`, re-checking `assertSafeKey` + `isWithinRoot` and refusing any non-`public/`
key. This closes the gap in section 8 and is required for Step 9. It reuses the existing exported
policy helpers rather than adding new path logic.

### Changed — small, additive

- `app/admin/page.tsx` — replace the "Coming soon" badges on the Content/Programmes cards with real links
- `app/admin/layout.tsx` — add an admin nav (the guard call itself is untouched)
- `app/admin/admin.css` — add form/table/input/button/badge styles (none exist)
- `app/programs/[slug]/page.tsx` — render the banner (the one place US-A-03/US-L-07 is currently unmet)
- `package.json` — register the new Day 6 checks in `verify:all` (scripts only; **no dependency change**)

### New — tests

- `tests/admin-content.check.mjs` — pure validators, slug rules, publish-readiness, banner policy
- `tests/integration/admin-content.itest.mts` — the Day 6 service surface against a real DB:
  admin/learner/anonymous authorization, draft defaults, required fields, slug uniqueness, link
  type-checking + dedup + ordering, publish/hide/unhide, immediate learner-visibility flips,
  ancestor-hidden still blocked, banner type/size rejection, `files` metadata persistence, audit
  events, and enrolments/certificates surviving a hide.

### New — docs

- `docs/ai-findings/day6_banner_spec.md`
- `docs/ai-findings/day6_completion_note.md`

## 14. Risks and blockers before implementation

**Blocker: none.** The repository is clean, Day 5 is GO, and the base commit is unambiguous.

Risks, and how Day 6 handles each:

1. **No `/local-storage/*` serving route (section 8).** Without it, uploaded banners 404 and Step 9
   cannot be demonstrated. *Mitigation:* add the route handler above, reusing `assertSafeKey` /
   `isWithinRoot` and refusing non-public keys. This is the one genuinely new piece of
   infrastructure Day 6 needs.
2. **Banner size limit conflict.** `filePolicy.ts` says 5 MB; the spec asks for "a conservative
   limit, for example 2 MB". 5 MB is not stricter, so Day 6 enforces **2 MB in the admin banner
   service** and leaves `filePolicy.ts` untouched as a defence-in-depth backstop. Recorded in
   `day6_banner_spec.md`.
3. **MIME trust.** A client-supplied `Content-Type` is not evidence. The upload service verifies the
   declared type against the file's **magic bytes** (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WEBP
   `RIFF....WEBP`) before it reaches storage, and rejects a mismatch.
4. **`audit_events` has no existing convention.** Day 6 defines one (`entity_type` =
   `project|credential|programme`, `action` = the snake_case names from Step 12, `diff` = a
   whitelisted field summary — never secrets, file bytes, or learner data).
5. **Validators are unwired (section 7).** Programme→credential links must route through
   `validateHierarchyEdge` on the production write path, with a test proving invalid edges, self
   edges, and cycles are rejected. This closes the Day 3 Codex follow-up.
6. **Publishing must not cascade.** Publishing a programme must not auto-publish linked credentials
   (Step 8, explicit default), and programme registration must keep fanning out only to linked
   credentials that are themselves published and effectively visible.
7. **Hide must be non-destructive.** Enrolments, progress, assessment attempts, and issued
   certificates survive a hide; public certificate verification keeps working. The ON DELETE RESTRICT
   FKs enforce this at the DB level, and Day 6 adds tests asserting it.
8. **Route-level HTTP tests remain a standing gap** across Days 4–5 (Codex flagged that source-string
   checks are weaker than real HTTP tests), and admin CRUD is exactly the surface where that gap
   matters most. Day 6 tests the service layer directly — including that unauthenticated and learner
   callers are refused — but cannot add Playwright without a dependency, which is not permitted.
   This limitation is carried into the completion note rather than silently accepted.
