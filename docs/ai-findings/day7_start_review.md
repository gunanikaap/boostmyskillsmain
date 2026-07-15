# Day 7 — Start Review (Native Builder, Publish Readiness, Maintenance Mode)

> **SUPERSEDED BASELINE NOTE (2026-07-15):** this start review describes the ORIGINAL Day 7 session, which
> branched from the sample-content lineage (`af5dbf0`/`1c7ff99`). Codex rejected that candidate (NO-GO,
> D7-CX-002) precisely because those unreviewed sample-content commits were inside the release range. The
> remediation branch `day7-native-builder-maintenance-remediation` is instead based directly on the reviewed
> Day 6 tag `70939dc` with the sample-content commits excluded. See
> `day7_completion_note.md` §9 for the authoritative remediation account.

Read-only safety review completed **before** any repository file was modified.

---

## 1. Safety gate

| Item | Value |
|---|---|
| Branch at session start | `sample-content-sustainability-v1` |
| HEAD at session start | `1c7ff99b7a39a01027c7780b5153a0fa64e6f07e` |
| Working tree at session start | **DIRTY** — 17 untracked files under `admin-import/sustainability-v1/` |
| `git diff --check` | clean (no whitespace errors, no conflict markers) |
| Remote | `origin` → `https://github.com/gunanikaap/boostmyskillsmain.git` (no credentials in the URL) |

### The blocker, and how it was resolved

`git status --untracked-files=all` showed 17 untracked Markdown files
(`admin-import/sustainability-v1/{README.md,00-projects/,01-credentials/,02-programmes/}`) — hand-authored
admin data-entry sheets, not gitignored, not committed, and not duplicated anywhere in tracked history
(the committed sample content lives in `data/sample-content/sustainability-v1/*.ts`, a different artefact).

Per the mandatory safety rule this is **untracked work that could belong to the user**, so implementation
STOPPED and the user was asked. Nothing was reset, cleaned, stashed, restored, or overwritten at any point.

**User decision:** commit the sheets on the current branch, then branch Day 7 from that commit.

- Secret scan over `admin-import/` before committing: **no matches** for password/secret/api-key/token/
  connection-string/private-key patterns. The files contain only course metadata and form-field values.
- Commit created: `af5dbf0` — "Add admin dashboard input sheets for sustainability catalogue v1".
- Working tree verified **clean** immediately afterwards.

### Baseline chosen

| Item | Value |
|---|---|
| Day 7 branch | `day7-native-builder-maintenance` |
| Branched from | `af5dbf0` (user-selected: current HEAD lineage) |
| Tree after branch creation | clean |

`af5dbf0` = `day6-admin-content-crud-publish-reviewed` (`70939dc`) + `1c7ff99` (sample content) + `af5dbf0`
(the input sheets). The user explicitly chose this lineage over the bare Day 6 tag so the Day 7 builder has
real sustainability content to author against during the runtime demo.

**Caveat recorded honestly:** the sample-content commit `1c7ff99` carries a completion note but was never
Codex-reviewed. It is additive (new `data/`, `scripts/`, `tests/` files + `package.json` scripts) and its
tests pass in the baseline below, but it is not a reviewed milestone. Day 7 does not depend on it.

---

## 2. Final Day 6 verdict used as the baseline

`docs/ai-findings/day6_codex_rereview.md` → **§2 Final verdict: GO.**

No unresolved must-fix findings. No Day 6 repair work was required before starting Day 7.

Milestone tags present locally: `day1-local-db-foundation`, `day2-auth-admin-redirects-ready`,
`day3-enrolment-progress-storage`, `day4-player-mcq-olx-smoke`, `day4-player-mcq-olx-smoke-reviewed`,
`day5-certificates-verification-reviewed`, `day6-admin-content-crud-publish-reviewed`.

> **Known git trap (carried forward from the Day 5/6 notes):** `day4-player-mcq-olx-smoke` is BOTH a branch
> and a tag pointing at different commits. Day 7 introduces no same-named branch/tag collision: the branch is
> `day7-native-builder-maintenance` and the tag will be distinct per §12.

---

## 3. Day 1–6 completion assessment (evidence, not assertion)

Every command below was actually run on the Day 7 branch point (`af5dbf0`). The database was first verified
to be the intended local dev target (§5).

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | **PASS** (exit 0, no diagnostics) |
| Lint | `npm run lint` | **PASS** (exit 0, no findings) |
| Migrations | `npm run migrate` | **PASS** — 001–004 all already applied; "Nothing to migrate. Schema up to date." |
| Full aggregate suite | `npm run verify:all` | **PASS** (exit 0 — the entire chain) |
| Production build | `npm run build` | **PASS** (exit 0) |

`verify:all` is the strongest existing aggregate and chains: `test:all` (visibility, admin-guard, redirects,
hierarchy, enrollment, progress, storage, admin-content) → `test:reading` → `test:youtube` → `test:olx-map` →
`test:olx-parser` → `test:sample-content` → `itest` (enroll, progress, storage, action, profile, migrate) →
`itest:player` → `itest:mcq` → `itest:binding` → `itest:seed-day4` → `itest:certificates` →
`itest:admin-content` → `olx:smoke` → `storage:smoke`.

Per-day evidence observed in that run:

- **Day 1** — catalogue/programme DB queries, draft + hidden filtering, and the recursive ancestor rule all
  assert green (`visibility.check.mjs`: "published child under hidden project MC90 does NOT appear (ancestor
  rule)", "MP1 excludes its hidden credential MC03").
- **Day 2** — auth adapter, local-auth fallback, server-side admin guard, and redirect/open-redirect
  rejection green (`admin-guard.check.mjs` incl. "forged 'admin' claim for a learner is still denied (DB role
  wins)"; `redirects.check.mjs` — 45 checks covering `//evil`, `javascript:`, `data:`, CRLF, double-encoding).
- **Day 3** — enrolment, programme fan-out, idempotency, progress summaries, local storage provider green
  (`enrollment.check.mjs`, `progress.check.mjs`, `storage.check.mjs`, `itest:enroll`, `itest:progress`,
  `itest:storage`).
- **Day 4** — player authorization, Reading sanitisation, YouTube parsing, learner-safe MCQ payload,
  server-side grading, attempt persistence, progress update, OLX + storage smoke green (`itest:player`,
  `itest:mcq`, `itest:binding`, `olx:smoke`, `storage:smoke`).
- **Day 5** — eligibility, idempotent issuance, public lookup, privacy, account list green
  (`itest:certificates`).
- **Day 6** — Project/Credential/Programme CRUD, transactions, banners, publish/hide/unhide, learner
  visibility response, audit atomicity green (`test:admin-content`, `itest:admin-content`).

**No baseline failures. No regression repair was needed.** Nothing was labelled "passed" that was not run.

---

## 4. Architecture and schema review

### 4.1 Hierarchy representation — the decisive fact

`content_nodes` has **no `parent_id` column**. Hierarchy is **`content_links` rows only**, and there is
exactly one representation — no dual model to keep in sync.

```sql
CREATE TABLE content_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id  uuid NOT NULL REFERENCES content_nodes(id) ON DELETE CASCADE,
  child_id   uuid NOT NULL REFERENCES content_nodes(id) ON DELETE CASCADE,
  relation   text NOT NULL DEFAULT 'contains',
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_links_no_self CHECK (parent_id <> child_id),
  CONSTRAINT content_links_relation_ck CHECK (relation IN ('contains', 'includes'))
);
CREATE UNIQUE INDEX content_links_edge_uidx ON content_links (parent_id, child_id, relation);
```

- `relation='contains'` = the structural tree (drives ancestor visibility).
- `relation='includes'` = programme → credential membership (does **not** affect visibility).
- **Ordering is `content_links.position`, tie-broken by `child.title`.** There are two `position` columns in
  the schema and only the *link* one orders children. `content_nodes.position` orders top-level catalogue
  lists only (`/courses`, `/programs`).
- **There is no unique constraint on `(parent_id, position)`** — duplicate positions are legal and silently
  resolved by the title tiebreak. Gapless ordering is the application's job. This is the single most
  important thing for reorder to get right.

The learner player's tree walker (`lib/player/playerData.ts`) is the order authority Day 7 must match:

```sql
SELECT child.id, child.title, child.metadata
  FROM content_links cl
  JOIN content_nodes child ON child.id = cl.child_id
  JOIN effective_visibility ev ON ev.node_id = child.id
 WHERE cl.parent_id = $1 AND cl.relation = 'contains' AND child.node_type = $2
 ORDER BY cl.position, child.title
```

### 4.2 Legal edges are already encoded — reuse, do not re-derive

`lib/content/validators.ts` already pins the exact hierarchy Day 7 needs, and already exports
`validateHierarchyEdge(parentType, childType, relation)` + `edgeWouldCycle(...)`:

```ts
const CONTAINS_RULES: Readonly<Record<NodeType, readonly NodeType[]>> = {
  project:    ["credential", "programme"],
  programme:  [],                 // groups credentials via 'includes', not 'contains'
  credential: ["section"],
  section:    ["subsection"],
  subsection: ["unit"],
  unit:       [],
};
```

This rejects every pair the brief requires rejecting (`project→unit`, `programme→section/subsection/unit`,
`section→section`, `subsection→credential`, `unit→anything`) for free. **Day 7 adds no second hierarchy
validator.**

### 4.3 Existing DB tables and migrations

`db/migrations/` (note: `db/migrations/`, **not** `migrations/`): `001_core_schema.sql`,
`002_day3_enrolment_progress.sql`, `003_day4_assessment.sql`, `004_day5_certificates.sql`.

Tables: `users`, `content_nodes`, `content_links`, `enrollments`, `progress_records`,
`assessment_attempts`, `certificates`, `files`, `settings`, `audit_events`, `redirects`, `admin_jobs`,
`schema_migrations`.

`content_nodes` state is **two orthogonal columns**, not one status field:
`publication_status ∈ {draft, published, archived}` × `visibility ∈ {visible, hidden}`.
`node_type ∈ {project, programme, credential, section, subsection, unit}` (a PG enum — parameters must be
cast `$n::node_type`). Soft delete via `deleted_at`.

### 4.4 Existing unit payload shapes (the contract Day 7 must write to)

There is **no unit table and no body column**. Typed unit content lives in `content_nodes.metadata` (jsonb),
**snake_case**, parsed by `lib/player/unitContent.ts`. Day 7 writes exactly these shapes and invents nothing:

```jsonc
// video — only `youtube_id` (legacy fallback `youtube`) and `title` are ever read
{ "unit_type": "video",
  "video": { "provider": "youtube", "youtube_id": "80oaiSnybPc", "title": "…" } }

// reading — fields are `title`, `html`, `assets[].label`, `assets[].static_ref`
{ "unit_type": "reading",
  "reading": { "title": "…", "html": "<h2>…</h2><p>…</p>", "assets": [] } }

// mcq — the answer key `correct_option_ids` is SERVER-ONLY
{ "unit_type": "mcq",
  "mcq": { "pass_mark": 50, "attempt_limit": 1,
           "questions": [ { "id": "q1", "prompt": "…",
                            "options": [ {"id":"a","text":"…"}, {"id":"b","text":"…"} ],
                            "correct_option_ids": ["b"] } ] } }
```

### 4.5 Existing content validators / helpers to reuse

| Concern | Module | Reused for |
|---|---|---|
| Hierarchy edges | `lib/content/validators.ts` → `validateHierarchyEdge`, `edgeWouldCycle`, `isUnitType` | parent/child pair validation |
| YouTube | `lib/player/youtube.ts` → `extractYouTubeId`, `isValidYouTube` | Video payload normalisation |
| Reading HTML | `lib/player/sanitizeHtml.ts` → `sanitizeReadingHtml`, `isSafeUrl` | Reading payload safety |
| MCQ parse / safe view / grading | `lib/player/unitContent.ts` → `readMcqContent`, `toLearnerSafeMcq`; `lib/player/grade.ts` | MCQ payload validation must agree with the grader |
| Admin field validation | `lib/admin/content/validators.ts` → `slugify`, `isValidSlug`, `isUuid`, `checkPublishReadiness` | shared with Day 6 |
| Admin authz (service layer) | `lib/admin/content/guard.ts` → `requireAdminActor` | every Day 7 service |
| Admin authz (route layer) | `lib/auth/requireAdmin.ts` → `requireAdmin` | every Day 7 page + action |
| Audit | `lib/admin/content/audit.ts` → `recordAuditEvent` | every Day 7 mutation |
| Transactions | `lib/db/tx.ts` → `withTransaction`, `Queryable` | all multi-step writes |

**Critical grader invariant discovered (drives MCQ validation):** `lib/player/grade.ts` is **single-select
only** —

```ts
const correct = typeof selected === "string" &&
  q.correctOptionIds.length > 0 &&
  q.correctOptionIds.length === 1 &&          // <-- EXACTLY ONE
  q.correctOptionIds[0] === selected;
```

A question with 0 or ≥2 `correct_option_ids` is graded **wrong for every learner, always**. The Day 7 MCQ
validator must therefore require exactly one correct option per question, matching an existing option id.
`readMcqContent` also *silently drops* questions with an empty `id` or zero valid options — the builder must
reject those at write time rather than let them vanish.

### 4.6 Course-player dependencies on structure/order

`lib/player/playerData.ts` (`getCredentialPlayer`) walks credential → section → subsection → unit via three
`visibleChildren()` calls ordered by `cl.position, child.title`, gated by the shared `VISIBLE_CTE`
(`lib/content/visibility.ts`) — the single ancestor-visibility authority. `lib/player/getUnitForLearner.ts`
additionally binds the unit to the credential in the route slug (`credential_mismatch`) and requires an
active enrolment.

**Consequence:** builder-created content needs no player adapter at all. Writing `content_links` rows with
correct `position` values *is* the integration. Day 7 must not duplicate `VISIBLE_CTE`.

### 4.7 Certificate eligibility / rule behaviour today

`lib/certificates/eligibility.ts` → `resolveCredentialPassMark(metadata)` resolves, in order:

1. `metadata.certificate.pass_mark`
2. `metadata.pass_mark`
3. `DEFAULT_PASS_MARK` (50, from `lib/player/types.ts`)

honouring a value only when it is finite and within 0–100. So the Day 7 certification-rule editor writes
**`content_nodes.metadata.certificate.pass_mark`** — the field the existing service already reads. No second
eligibility engine, no compatibility adapter needed. Issued certificates freeze `rule_snapshot` +
`pass_mark_snapshot` at issue time and are unaffected by later rule edits; idempotency is guaranteed by the
partial unique index `certificates_one_active_per_user_node_uidx`.

### 4.8 Current settings / maintenance infrastructure

The `settings` table **already exists** (001) and the `maintenance_mode` key is **already seeded**:

```sql
INSERT INTO settings (key, value, description) VALUES
  ('site_name', '"BoostMySkills"'::jsonb, 'Public site name'),
  ('maintenance_mode', '{"enabled": false}'::jsonb, 'Maintenance banner toggle')
ON CONFLICT (key) DO UPDATE …
```

**Nothing in `lib/` or `app/` reads or writes it today.** Day 7 is its first consumer. `app/admin/page.tsx`
already advertises a Settings card with no href ("Platform configuration (later).").

### 4.9 Existing admin + builder routes

Admin (all `dynamic = "force-dynamic"`, all gated by `requireAdmin()` in `app/admin/layout.tsx` *and* again
per page): `/admin`, `/admin/content`, `/admin/projects{,/new,/[id]}`, `/admin/credentials{,/new,/[id]}`,
`/admin/programmes{,/new,/[id]}`.

**There is no builder route today, and `AdminNodeType` is `project | credential | programme` only — nothing
in the admin console can create a section, subsection or unit.** Those rows exist only via SQL seeds and
`scripts/seed-sample-content.mts`. That gap *is* Day 7.

### 4.10 Available scripts

`dev`, `build`, `start`, `lint`, `typecheck`, `db:up/down/wait`, `migrate`, `seed`, `seed:redirects`,
`seed:day3`, `seed:day4`, `seed:all`, `seed:sample-content`, `verify:sample-content`, `test` + `test:auth|
redirects|hierarchy|enroll|progress|storage|admin-content|reading|youtube|olx-map|olx-parser|sample-content`,
`test:all`, `itest:*` (11), `itest`, `olx:smoke`, `storage:smoke`, `verify:all`, `check`.

---

## 5. Database target verification

| Item | Value |
|---|---|
| Container | `bms-local-db` (postgres:16), status `Up (healthy)` |
| Host port | **5433** → 5432 in-container (5432 is taken by a native PG on this machine) |
| Database | `boostmyskills_local` |
| Source of truth | `docker-compose.yml` + `.env.local` (git-ignored) |

Verified as the intended **local development** database: a disposable Docker container on a non-default port
with a local-only volume. Not shared, not production-like. **No credential values are printed anywhere in
this document or in any Day 7 output** — only variable names were inspected.

---

## 6. Files and behaviour that MUST NOT be touched

- `db/migrations/001–004` — historical, never edited.
- `db/seeds/*` — historical, never edited.
- `lib/content/visibility.ts` (`VISIBLE_CTE`) — the single ancestor-visibility authority.
- `lib/player/grade.ts`, `lib/player/mcq.ts` — server-side grading + attempt persistence.
- `lib/player/unitContent.ts` (`toLearnerSafeMcq`) — the answer-key trust boundary.
- `lib/player/sanitizeHtml.ts`, `lib/player/youtube.ts` — reused, not modified.
- `lib/certificates/*` — the Day 5 engine; Day 7 configures its input, never replaces it.
- `lib/auth/*` — Day 2 guards.
- Day 1–6 tests — extended only by addition.

---

## 7. Proposed Day 7 files

**New services**
- `lib/admin/builder/types.ts` — structure node types, inputs, tree/readiness shapes.
- `lib/admin/builder/validators.ts` — kind/pair/payload validators + certification-rule validation.
- `lib/admin/builder/structure.ts` — `listCredentialStructure` + section/subsection/unit create/update/archive.
- `lib/admin/builder/reorder.ts` — sibling-scoped Up/Down + deterministic position normalisation.
- `lib/admin/builder/publishReadiness.ts` — structure-aware readiness report.
- `lib/admin/builder/certificationRule.ts` — get/update `metadata.certificate`.
- `lib/admin/builder/builderActions.ts` — framework-free `perform*` action logic (deps-injected, testable).
- `lib/settings/settings.ts` — first `settings` read/write helper.
- `lib/settings/maintenance.ts` — maintenance state + admin-bypass guard.

**New UI**
- `app/admin/credentials/[id]/builder/{page.tsx,actions.ts}` — the builder (single page).
- `app/admin/settings/{page.tsx,actions.ts}` — maintenance toggle.
- `app/maintenance/page.tsx` — the learner-facing maintenance page.
- `app/{courses,programs,learn,account,certificates}/layout.tsx` — maintenance gates (see §9).
- `components/admin/builder/*` — plain server-rendered forms.

**Changed (compatibility, all documented in the completion note)**
- `lib/admin/content/audit.ts` — widen the closed `AuditAction` / `AuditEntityType` unions for Day 7 entities.
- `lib/admin/content/publishing.ts` — `readinessFor()` gains the structure facts for credentials.
- `lib/admin/content/nodes.ts` — widen `generateUniqueSlug`'s node-type parameter to `NodeType`.
- `components/admin/AdminUi.tsx` — new `?ok=` / error message keys.
- `app/admin/credentials/[id]/page.tsx` — link to the builder.
- `app/admin/{page.tsx,layout.tsx}` — activate the Settings card + nav entry.
- `package.json` — register the new test scripts.

**New tests**
- `tests/builder.check.mts`, `tests/maintenance.check.mts` (pure, under `tsx`).
- `tests/integration/builder.itest.mts`, `tests/integration/maintenance.itest.mts`.

---

## 8. Migration decision

**No Day 7 migration.** The existing schema already supports every mandatory feature:

| Day 7 need | Already satisfied by |
|---|---|
| section/subsection/unit rows | `content_nodes.node_type` enum already contains all three |
| hierarchy + ordering | `content_links (parent_id, child_id, relation, position)` |
| typed unit payloads | `content_nodes.metadata` jsonb |
| certification rule | `content_nodes.metadata.certificate.pass_mark` (already read by Day 5) |
| maintenance mode | `settings` table + the already-seeded `maintenance_mode` key |
| audit | `audit_events` + its `(entity_type, entity_id)` index |

Adding a `UNIQUE (parent_id, relation, position)` index was considered and **rejected**: reorder swaps two
sibling positions, and a unique constraint would make the intermediate state of any swap illegal, forcing a
three-step dance or deferred constraints for no correctness gain. Ordering is instead normalised
deterministically inside a transaction (1..N, gapless), which the tests assert directly.

If none of this held, the next migration number would be `005`.

---

## 9. Maintenance-mode architecture decision

`middleware.ts` **does not exist**, and `lib/db/pool.ts` imports `pg` (Node-only: net/tls). Next middleware
defaults to the Edge runtime, so **a middleware cannot query the `settings` table.** Forcing it would mean
either experimental Node-runtime middleware or an internal fetch hop — both riskier than the alternative.

**Chosen architecture: per-segment server layouts.** A small `maintenanceGate()` server helper is called from
new `layout.tsx` files at `/courses`, `/programs`, `/learn`, `/account`, `/certificates`, plus explicit guards
inside the learner mutating server actions. It reads the setting uncached (every learner page is already
`dynamic = "force-dynamic"`, so an admin toggle takes effect immediately — no stale caching), resolves the
current user, lets admins through, and redirects everyone else to `/maintenance`.

Why this is the safest fit:

- **`/` stays viewable** because the root layout is untouched.
- **Static assets stay available by construction** — no middleware means `/_next/*` and the
  `/local-storage/[...key]` handler are never in the request path of the gate. (Home-page banners keep
  rendering during maintenance.)
- **The admin can never be locked out** — `/admin/*`, `/local-auth`, `/forbidden` and `/maintenance` have no
  gate at all, so the emergency local-auth recovery route stays usable even if the toggle is on.
- No new dependency, no runtime gymnastics, no second auth path.

**Public certificate route (`/certificates/[uuid]`):** the Day 7 brief says non-home application pages show
the maintenance page to anonymous/learner users, and no Day 1–6 document grants public certificate
verification an explicit stronger availability exemption. It is therefore **gated** like other public
application pages. Privacy is unaffected (the gate only ever *withholds* the page; it never widens access).
This is a deliberate, reversible call and is called out again in the completion note.

---

## 10. Blockers

**None outstanding.** The one safety blocker (untracked work + baseline ambiguity) was raised before any file
was touched and resolved by explicit user decision (§1). Day 6's verdict is GO. The baseline is fully green.

---

## 11. Analytics / CSV

Optional and explicitly cuttable (`US-A-19–22`, "cuttable before builder completeness"). It will be attempted
only if every mandatory Day 7 feature and regression check is complete, and documented in
`docs/ai-findings/day7_cut_items.md` otherwise.

## 12. Planned tag

`day7-native-builder-maintenance` — distinct from the branch name only by having no collision risk with an
existing tag; per the Day 5 note, a `-reviewed` tag would be added later by a review pass, not by this work.
