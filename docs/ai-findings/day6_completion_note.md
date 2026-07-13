# Day 6 — Completion Note (Admin Content CRUD, Publish/Hide, Banners)

## 1. Base and verdict

| Item | Value |
| --- | --- |
| Original branch | `day5-certificates-verification` |
| Original HEAD | `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` |
| Verified final Day 5 commit | `4524a35148fefbf5d55fa3d1c78e6ecc4e9e2916` |
| Verified final Day 5 tag | `day5-certificates-verification-reviewed` (peels to the same commit) |
| **Final Day 5 Codex verdict** | **GO** (`day5_codex_rereview.md:5`, `:90` — "FINAL CODEX RE-REVIEW VERDICT: GO") |
| Day 6 branch | `day6-admin-content-crud-publish` (created from `4524a35`, plain `checkout -b`) |

`HEAD` was byte-identical to the reviewed Day 5 tag, so the base was unambiguous. No reset, clean,
stash, restore, rebase, amend, force or push was run at any point. Nothing was pushed and **no tag
was created**.

## 2. Migration / schema decision — **no migration**

**Day 6 adds no migration, no table and no column.** Every requirement maps onto the existing schema:

| Requirement | Representation |
| --- | --- |
| Project / Credential / Programme | `content_nodes` rows (`node_type` enum already has all three) |
| Draft by default | `publication_status` column DEFAULT `'draft'` |
| Hidden by default | `visibility` column DEFAULT `'hidden'` |
| Publish / hide / unhide | `UPDATE` of those two columns + `published_at` |
| Programme → Credential membership | `content_links` with `relation = 'includes'` |
| Credential → Project | `content_links` with `relation = 'contains'` |
| Link ordering | `content_links.position` |
| Duplicate-link prevention | existing `UNIQUE (parent_id, child_id, relation)` index |
| Banner file metadata | `files` row, written by the existing storage adapter |
| Banner reference on a node | `content_nodes.metadata.bannerFileId` (canonical) + existing `banner_url` column (render) |
| **Author** (US-A-01; no column exists) | `content_nodes.metadata.author` |
| Audit history | existing `audit_events` table |
| Admin list indexes | `content_nodes_type_idx` + `content_nodes_publication_idx` already exist |

Why metadata was sufficient: the only genuinely new field is **Author**, and `content_nodes.metadata`
is already a `jsonb NOT NULL DEFAULT '{}'` column used for exactly this purpose (Day 4 stores unit
content there). Adding a column would have meant a migration for one optional string. The banner
needs no `banner_file_id` column because `metadata.bannerFileId` carries the canonical reference and
the pre-existing `banner_url` column carries the rendered URL — which is also what makes banners
appear on the learner cards with **zero component changes**.

No Day 1–5 migration was edited.

## 3. Files changed

### New — admin services (`lib/admin/content/`)

| File | Purpose |
| --- | --- |
| `types.ts` | Shared types; the `AdminResult<T>` discriminated union |
| `validators.ts` | Pure validators — required fields, slugs, publish-readiness, banner MIME/size/**magic bytes**. No relative value imports, so the node test runner loads it as real code. |
| `guard.ts` | `requireAdminActor()` — service-layer re-authorization against `users.role` |
| `audit.ts` | `recordAuditEvent()` + `changedFields()` |
| `nodes.ts` | Shared `content_nodes`/`content_links` data access (all parameterised) |
| `projects.ts` | `listAdminProjects`, `getAdminProject`, `createProject`, `updateProject` |
| `credentials.ts` | `listAdminCredentials`, `getAdminCredential`, `createCredential`, `updateCredential` |
| `programmes.ts` | `listAdminProgrammes`, `getAdminProgramme`, `createProgramme`, `updateProgramme`, `setProgrammeCredentials` |
| `publishing.ts` | `publishNode`, `hideNode`, `unhideNode`, `getPublishReadiness` + the named per-type wrappers |
| `bannerUpload.ts` | `uploadBanner()` |
| `adminActions.ts` | Next-free action logic + `AdminActionDeps` (mirrors `lib/enrollments/enrolActions.ts`) |

### New — routes

- `app/admin/content/page.tsx` (hub)
- `app/admin/projects/{page,new/page,[id]/page,actions}.tsx|ts`
- `app/admin/credentials/{page,new/page,[id]/page,actions}.tsx|ts`
- `app/admin/programmes/{page,new/page,[id]/page,actions}.tsx|ts`
- **`app/local-storage/[...key]/route.ts`** — serves stored public banners (see §7)

### New — components / tests / docs

- `components/admin/AdminUi.tsx` (`StatusBadge`, `AdminAlert`, `PublishControls`, `BannerField`, `AdminBreadcrumb`)
- `tests/admin-content.check.mjs` (71 pure checks)
- `tests/integration/admin-content.itest.mts` (172 integration checks)
- `docs/ai-findings/day6_start_review.md`, `day6_banner_spec.md`, `day6_completion_note.md`

### Changed — small and additive

| File | Change |
| --- | --- |
| `app/admin/page.tsx` | Content/Programmes cards now link instead of saying "Coming soon" |
| `app/admin/layout.tsx` | Added an admin nav. **The `requireAdmin()` call was not touched.** |
| `app/admin/admin.css` | Added form/table/button/badge/alert styles (none existed) |
| `app/programs/[slug]/page.tsx` | Renders the programme banner — the one place US-A-03/US-L-07 was unmet |
| `package.json` | Registered `test:admin-content` + `itest:admin-content` in `test:all`/`verify:all`. **Scripts only — no dependency change; `package-lock.json` untouched.** |

**No Day 1–5 service, migration, seed, or test was modified.**

## 4. Security

### Every `requireAdmin()` enforcement point

Two independent server-side layers. Either alone would refuse a non-admin.

**Layer 1 — route boundary.** `requireAdmin()` (re-reads `users.role` from the DB; redirects to
`/forbidden`) is called in: `app/admin/layout.tsx` (covers the whole subtree), `app/admin/page.tsx`,
`app/admin/content/page.tsx`, and all nine project/credential/programme pages.

**Layer 2 — mutation boundary.** Every exported mutation in `lib/admin/content/adminActions.ts`
(`performCreateProject`, `performUpdateProject`, `performCreateCredential`, `performUpdateCredential`,
`performCreateProgramme`, `performUpdateProgramme`, `performSetProgrammeCredentials`,
`performPublishState`, `performBannerUpload`) calls `deps.requireAdmin()` **first**, before any other
work. The actor id used downstream comes only from that trusted result.

**Layer 3 — service boundary (defence in depth).** Every service (`createProject`, `updateProject`,
`createCredential`, `updateCredential`, `createProgramme`, `updateProgramme`,
`setProgrammeCredentials`, `publishNode`, `hideNode`, `unhideNode`, `getPublishReadiness`,
`uploadBanner`, and all list/get functions) calls `requireAdminActor()`, which **re-reads
`users.role` from the database**. So a mutation cannot run for a non-admin even from a code path that
forgot the route guard.

Anonymous, learner, inactive-admin and malformed-actor-id callers are all refused with `forbidden`,
and are **indistinguishable** to the caller. An unauthorized call returns before any write, so it has
**zero database, storage and audit side effects** — asserted by a test that no audit row exists for
the learner actor.

### Nothing is trusted from the client

`adminActions.ts` reads only content fields from `FormData`. A `userId`, `actorId`, `role`,
`publication_status` or `visibility` posted in the form is **never read**. A test posts exactly those
five fields and asserts the created node is still `draft` + `hidden`.

`insertNode()` cannot even express a non-draft insert — publication state is hard-coded to
`'draft','hidden'` in the SQL. `updateNodeFields()` cannot touch `publication_status`, `visibility`
or `deleted_at`, so an edit form can never smuggle a state change.

### Slug handling and concurrency

Slugs are normalised and validated server-side (`slugify` / `isValidSlug`; a slug is accepted only if
it round-trips, so nothing can be smuggled through it). `generateUniqueSlug()` pre-checks against the
partial unique index and appends `-2`, `-3`… on collision.

**The pre-check narrows the race, it does not close it** — the database index is the final authority.
Every create/update catches Postgres `23505` (`unique_violation`) and returns the field-level error
`slug_taken`. No SQL or internal detail is surfaced.

### Upload controls

See §7 and `day6_banner_spec.md`.

## 5. Project ancestor-visibility decision

**Decision: implement Project publish/hide/unhide controls (option 2 of Phase 5.1).** New Projects are
created **draft + hidden**, like credentials and programmes.

Rationale: defaulting a new Project to published/visible would mean a half-built project immediately
becomes a *visible ancestor*, so any credential published under it goes live the instant it is
published — with no way to stage a whole project privately. Keeping the project draft, and giving the
admin an explicit Publish control, means the ancestor chain is deliberate at every level.

The consequence is explicit and tested: **a newly published Credential under a still-draft Project is
NOT learner-visible.** The admin must publish the Project too. Both halves are asserted:

- "a published credential under a DRAFT project is still NOT learner-visible (ancestor rule)";
- "a PUBLISHED credential (with a published ancestor) IS visible to learners";
- "hiding the PROJECT hides its published credential from learners", and the credential's **own**
  state is verified unchanged by that (the ancestor rule does the hiding, not a cascade write).

The learner ancestor-visibility query (`VISIBLE_CTE`) was **not** modified, bypassed or weakened.

## 6. Publish / hide / unhide semantics

The three states map onto the two independent columns the schema already had:

| State | `publication_status` | `visibility` |
| --- | --- | --- |
| draft | `draft` | (irrelevant — never learner-visible) |
| published | `published` | `visible` |
| hidden | `published` | `hidden` |

- **Publish** runs server-side publish-readiness validation first and refuses with `not_publishable`
  plus the field errors if it fails (a credential needs title/slug/code/organisation/about; a
  programme needs title/slug/organisation/about **and at least one linked credential**).
- **Publish sets `visibility='visible'` only on FIRST publication** (`published_at IS NULL`). Because
  the column defaults to `hidden`, a never-published node *must* be made visible or publishing would
  be a no-op — that default is the documented model invariant that forces it. But **re-publishing a
  node an admin deliberately hid does NOT silently unhide it**; un-hiding is a separate explicit
  action. Tested both ways.
- **Hide** writes `visibility` only, preserving `publication_status`, so unhide restores exactly.
- **Unhiding a draft does not publish it** — tested.
- **Publishing a Programme does not publish its linked Credentials** (Step 8 default) — tested.
- **Hiding is non-destructive.** It writes one column. It never touches `enrollments`,
  `progress_records`, `assessment_attempts`, `files` or `certificates`. Tested: enrolments survive,
  issued certificates survive, and **public certificate verification keeps working after a hide**
  (verified at service level *and* over real HTTP).
- A hidden Credential also becomes inaccessible through the **player** — tested: an *enrolled* learner
  who could open the player before the hide gets `null` (no access) after it.

## 7. Banner storage behaviour

Full detail in `docs/ai-findings/day6_banner_spec.md`. Summary:

- **Admin only**, through the existing Day 3 storage adapter — no second storage implementation.
- **2 MB cap**, stricter than `filePolicy.ts`'s 5 MB, which is left untouched as a backstop.
  Size is checked **twice**: from `file.size` *before* the body is buffered (so an oversized upload is
  refused without reading it), and again on the actual buffer length inside the service.
- Declared MIME must be JPEG/PNG/WEBP **and must match the actual magic bytes** (JPEG `FF D8 FF`; the
  full 8-byte PNG signature; WEBP `RIFF`@0–3 + `WEBP`@8–11). An EXE or SVG declared as `image/png` is
  rejected. The **sniffed** type — never the claimed one — is what gets stored.
- The storage key never uses the raw filename; the **extension is derived from the detected type**.
  A file named `../../etc/passwd.png` and one named `payload.php.jpg` both produce a safe
  `public/banner/<uuid>-banner.png` key. Tested.
- `metadata.bannerFileId` is the canonical reference and is **shallow-merged** into existing metadata
  (`cn.metadata || $n::jsonb`), so an existing `author` survives a banner upload — tested.
  `banner_url` is written **only** from the adapter-returned public URL.
- The node update and the audit event happen in **one transaction**.
- **Compensating cleanup:** if storage succeeds but the DB transaction fails, the stored object is
  deleted (`deleteObject`, which also soft-deletes the `files` row). If that compensation itself
  fails, an unreferenced object may remain — see Limitations.
- Failures are safe: no filesystem path, stack trace or internal detail reaches the browser, and the
  content is left exactly as it was.

### The `/local-storage/*` serving route (new infrastructure)

Before Day 6 **nothing served `/local-storage/*`** — an uploaded banner was stored correctly and then
404'd in the browser (a known hole: `day3_codex_review.md:121`). `app/local-storage/[...key]/route.ts`
closes it, serving an object only when **all four** hold: the key starts with `public/`;
`resolveObjectPath()` re-checks traversal safety; the key has a live (non-deleted) row in `files`; and
the stored content type is one of the three image types. `X-Content-Type-Options: nosniff` is set.
Unknown key, private key, deleted file and disallowed type all return the **same** 404. Verified over
real HTTP: the banner returns `200 image/png`, while `/local-storage/private/...`, a traversal attempt
and an unknown key all return `404`.

## 8. Audit actions and transaction behaviour

`audit_events` existed but **had no writers before Day 6**; Day 6 establishes the convention.

Actions recorded: `project_created`, `project_updated`, `project_published`, `project_hidden`,
`project_unhidden`, `credential_created`, `credential_updated`, `credential_published`,
`credential_hidden`, `credential_unhidden`, `programme_created`, `programme_updated`,
`programme_published`, `programme_hidden`, `programme_unhidden`, `programme_credentials_linked`,
`banner_uploaded`. Every one is asserted present by a test.

**Atomicity.** The transaction-scoped `Queryable` is passed explicitly to `recordAuditEvent` for every
Day 6 mutation, so the mutation and its audit row **commit or roll back together**. An audit failure is
deliberately **not swallowed**: it propagates and the enclosing transaction rolls back. *An admin
change that cannot be audited does not happen.* A test forces the audit insert to fail inside a
transaction that has already mutated a content node and asserts the mutation was rolled back.

**Privacy.** `diff` carries a whitelisted summary only: changed **field names** (not values), safe
state transitions, target ids, the ordered linked credential ids, and the banner's file id / content
type / byte size. Never raw file bytes, never the original filename, never secrets, never learner
personal data. Asserted: no learner email, no secret-like key, no raw bytes, and the banner event
contains the file id but not the filename. A **refused** (learner) mutation writes **no** audit row.

## 9. Learner-facing changes

Deliberately minimal — the learner UI was not redesigned.

- `app/programs/[slug]/page.tsx` now renders the programme banner (with the theme's tint placeholder
  when absent). This was the only place US-A-03/US-L-07 was unmet.
- **Nothing else changed.** `CourseCard`, `ProgramCard`, `MediaPlaceholder` and the course detail page
  already read `banner_url`, and `banner_url` is already in the `NODE_COLUMNS` select list — so an
  uploaded banner appears on the catalogue with no component change at all.
- Publish/hide/unhide is reflected immediately: every learner page is `dynamic = "force-dynamic"` and
  the visibility CTE is evaluated per request. Confirmed over real HTTP.
- The card/nav direction is unchanged (verified: "Micro-programmes"/"Micro-credentials" nav,
  `r4c-courses-list` card markup, Enrol/Register CTA all still present).

## 10. Checks — every command actually run

### Pre-change baseline (on the untouched base `4524a35`, before any implementation code)

| Command | Exit | Result |
| --- | --- | --- |
| `npm run db:up` | 0 | PASS |
| `npm run db:wait` | 0 | PASS — "Database is ready." |
| `npm run migrate` | 0 | PASS — 4/4 already applied |
| `npm run seed:all` | 0 | PASS |
| `npm run typecheck` | 0 | PASS |
| `npm run lint` | 0 | PASS |
| `npm run verify:all` | 0 | PASS — all 13 then-existing suites |
| `npm run build` | 0 | PASS |
| `git status --short` | 0 | clean |

**No pre-existing regression → no baseline repair was needed.**

### Post-change verification

| Command | Exit | Result |
| --- | --- | --- |
| `npm run typecheck` | 0 | PASS |
| `npm run lint` | 0 | PASS |
| `npm run migrate` | 0 | PASS — still 4 migrations, none added |
| `npm run seed:all` | 0 | PASS — idempotent re-run |
| `npm run test:admin-content` | 0 | PASS — **71** pure checks |
| `npm run itest:admin-content` | 0 | PASS — **172** integration checks |
| `npm run verify:all` | 0 | PASS — all **15** suites (see §10.1) |
| `npm run build` | 0 | PASS — 11 new admin routes + the storage route compiled |
| Route-level HTTP smoke | — | PASS (see §11) |
| `git status --short --untracked-files=all` | 0 | only classified Day 6 paths |
| `git diff --check` | 0 | clean |

### 10.1 `verify:all` child suites — all 15, individually

`visibility` · `admin-guard` · `redirects` · `hierarchy` · `enrolment` · `progress` · `storage` ·
**`admin-content` (71)** · `reading-sanitiser` · `youtube` · `olx-mapping` · `olx-parser` ·
`enrolment integration (35)` · `progress integration (21)` · `storage integration (33)` ·
`action-boundary (17)` · `profile-persistence (10)` · `migration-atomicity (16)` · `player (20)` ·
`mcq (23)` · `player-binding (16)` · `seed-day4 (15)` · `certificates (174)` ·
**`admin content integration (172)`** · `OLX smoke` · `storage/static smoke (17)` — **all PASSED**.

## 11. Route-level HTTP smoke (real running app)

This closes the standing Day 4/5 gap that route behaviour was only ever checked by reading source.

**Day 1 visibility (production build, `next start`):**

| Route | Expected | Actual |
| --- | --- | --- |
| `/courses/advanced-design-of-sustainable-cities` (published+visible) | 200 | **200** |
| `/courses/renewable-energy-investments-draft` (draft) | 404 | **404** |
| `/courses/hidden-thermal-simulation` (published but hidden) | 404 | **404** |
| `/courses/orphan-under-hidden-project` (published+visible under a **hidden project**) | 404 | **404** — ancestor rule, over HTTP |
| `/programs/sustainable-energy-technologies` | 200 | **200** |
| `/programs/draft-urban-mobility-programme` (draft) | 404 | **404** |

The `/courses` body contains the published title and contains **no** draft, hidden or ancestor-hidden
title.

**Day 2 admin denial:** `/admin` → anonymous **307 → /forbidden**, learner **307 → /forbidden**, admin
**200**. Identical for all seven new Day 6 admin routes. `/terms` → **301 → /tos**.

Note: under `next start` (`NODE_ENV=production`) even the admin cookie is refused, because the
local-auth driver **fails closed in production** by design. The admin path was therefore exercised
under `next dev`, which is the intended environment for the local auth switcher.

**Day 5:** public `/certificates/<uuid>` returns **200 anonymously**, shows the credential title and
recipient name, and **still returns 200 after the credential is hidden**.

## 12. Demo — all 32 steps performed

Admin mutations were driven through the **production services** (the same functions the server actions
call — the actions are thin wrappers). All learner-visible outcomes were verified over **real HTTP**
against the running app. Admin pages were fetched over HTTP with the admin cookie.

| Step | Action | Result |
| --- | --- | --- |
| 1–3 | Postgres up, migrations, seed | PASS (`db:up`/`db:wait`/`migrate`/`seed:all` all exit 0) |
| 4 | Start the app | PASS — `/` 200 |
| 5 | `/courses` still works | PASS — 200 |
| 6 | Switch to local admin | PASS |
| 7 | Open `/admin` | PASS — 200 as admin |
| 8 | Open Admin Projects | PASS — `/admin/projects` 200 |
| 9 | Create a Project | PASS — created **draft/hidden** |
| 10 | Open Admin Micro Credentials | PASS — `/admin/credentials` 200 |
| 11 | Create a Credential under that Project | PASS — created **draft/hidden** |
| 12 | Add title, code, organisation, author, about | PASS |
| 13 | Upload a banner through the storage adapter | PASS — `files` row + public URL |
| 14 | Save as draft | PASS |
| 15 | `/courses` — draft is NOT visible | PASS — detail **404**, absent from list |
| 16 | Publish the Credential | PASS — published/visible |
| 17 | `/courses` — now visible with banner/title/org/about | PASS — **200**, all four present; banner served **200 image/png** |
| 18 | Hide the Credential | PASS |
| 19 | `/courses` — it disappears | PASS — **404**, absent from list |
| 20 | Unhide — it reappears | PASS — **200**, back in list |
| 21 | Open Admin Micro Programmes | PASS — `/admin/programmes` 200 |
| 22 | Create a Micro Programme | PASS — created **draft/hidden** |
| 23 | Link the published Credential | PASS — 1 link, position 0 |
| 24 | Upload/select a banner | PASS |
| 25 | Save as draft | PASS |
| 26 | Draft programme not visible to learners | PASS — **404**, absent from list |
| 27 | Publish the Programme | PASS |
| 28 | `/programs` — it appears | PASS — **200**, in list, banner rendered, linked credential listed |
| 29 | Hide/unhide the Programme | PASS — **404** after hide, **200** after unhide |
| 30 | `/admin` still blocked for learner/anonymous | PASS — both **307 → /forbidden**; admin **200** |
| 31 | Player, enrolment, certificates, public verification still work | PASS — `/learn/...` anon **307**; `/account/learning` **200**; `/account/certificates` **200**; public certificate **200** (and still 200 after a hide) |
| 32 | Learner UI still follows the BoostMySkills direction | PASS — nav, `r4c-courses-list` cards, Enrol/Register CTA intact |

**No step was left unperformed.** All demo data was removed afterwards; the seed content was verified
byte-identical to its original state.

## 13. Limitations and known gaps

1. **Storage/DB atomicity is compensating, not two-phase.** If the object is stored and the DB
   transaction then fails, `uploadBanner` deletes the object. If that *compensation* also fails
   (e.g. the disk becomes unavailable at that exact moment), an **unreferenced object may remain** in
   `.local-storage`. It is unreachable — the serving route refuses any key without a live `files` row —
   but it is not garbage-collected. A storage GC job is not in Day 6 scope.
2. **`next dev` leaks internal ids in its RSC payload.** Investigated during this work: under
   `next dev`, the public certificate page's flight payload (a `<script>` chunk, **not** the rendered
   HTML) contains the raw certificate row including `user_id`. **This does NOT reproduce in the
   production build** — verified: the production response contains no `user_id`, `node_id` or learner
   email while still rendering the certificate correctly. It is a development-mode artifact, it is
   **pre-existing Day 5 behaviour, not a Day 6 regression**, and no Day 5 code was changed. Flagged
   here for Codex because Day 5's note recorded dev-mode RSC privacy as unverified — it is now
   verified as production-safe.
3. **No route-level HTTP tests are automated.** The HTTP smoke above was performed manually against the
   running app and is recorded here, but it is not a repeatable suite. Playwright is not installed and
   adding a dependency is not permitted. This remains the standing Day 4/5 gap.
4. **No image processing.** No resizing, cropping, re-encoding or dimension enforcement — that needs a
   dependency. Banner dimensions remain pending design approval.
5. **No delete.** Day 6 adds no delete UI or destructive lifecycle (Step 6: "no delete required
   today"). Hiding is the non-destructive removal path.
6. **Programme link ordering is set by submission order**, not by a drag-and-drop reorder UI — reorder
   UI is explicitly Day 7+.
7. **Backblaze B2 / S3 remains a stub** that throws `not_configured`. Day 6 runs on the local provider,
   which Step 9 permits.
8. **Project publish is required** for its credentials to be learner-visible (see §5). This is a
   deliberate decision, not an oversight, and is the behaviour the tests lock in.

## 14. Confirmations

- **No Day 7+ work was started.** No native Section/Subsection/Unit builder, no reorder UI, no typed
  unit editors, no MCQ editor, no certificate rule/template editor, no maintenance mode, no
  analytics/CSV, no OLX import/export UI, no migration dry-run, no sitemap/robots, no deployment, no
  Open edX architecture.
- **No secrets were printed or committed.** Only host class, port and database name were ever shown.
  `.env`, `.env.local` and `.local-storage/` are gitignored and were never staged. Audit metadata was
  asserted free of secrets, raw file bytes and learner personal data.
- **No dependency was added, removed or upgraded.** `package-lock.json` is untouched.
- **Nothing was pushed and no tag was created.**
