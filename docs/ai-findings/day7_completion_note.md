# Day 7 — Completion Note (Native Builder, Publish Readiness, Certification Rule, Maintenance Mode)

> **STATUS (2026-07-16): FOUR Codex NO-GO rounds so far; the fourth remediation is complete but unreviewed.**
> The round-3 re-review (`0f965b0`) returned NO-GO on a HIGH certificate **fail-open** (D7-RR3-001) plus
> Medium/Low findings. The fourth remediation makes certificate eligibility **FAIL CLOSED** on an invalid
> active hierarchy and is the authoritative account — see the final section
> **"Fourth Codex NO-GO remediation — certificate eligibility fail closed"**. A fifth Codex re-review is
> required; no reviewed tag exists and this candidate is NOT independently verified.
>
> **STATUS (2026-07-15): THREE Codex NO-GO rounds so far; a third remediation is in progress.**
> Round 1 rejected the first candidate (`3a7c071`) — remediated on the Day 6 baseline (§9). Round 2
> rejected the first remediation (`a7af3b1`): the nearest-owner check did not enforce the EXACT authored
> path — new Medium **D7-RX-001** (§10). Round 3 rejected the second remediation (`5e332ef`): mutations
> were exact-path safe, but publish readiness and learner DIRECT unit reads still used weaker authorities,
> so an active `Credential → Unit` shortcut published and was directly readable — new Medium
> **D7-RR2-001**. **§11 (Third Codex NO-GO remediation) is the authoritative account.** The current review
> target is branch `day7-native-builder-maintenance-remediation-3` at its HEAD, based on the second
> remediation `5e332ef` (on `a7af3b1` on the reviewed Day 6 baseline `70939dc`). This candidate is **NOT**
> independently verified — a fourth Codex re-review is required before any GO, and no reviewed tag exists.
> Where earlier sections conflict with §11, §11 is correct: D7-CX-001 / the full exact-path invariant is
> only complete across writes AND reads as of §11.

## 1. Starting point and safety gate

| Item | Value |
|---|---|
| Branch at session start | `sample-content-sustainability-v1` |
| HEAD at session start | `1c7ff99` — "Add sustainability sample course materials" |
| Working tree at session start | **dirty** — 17 untracked admin data-entry sheets under `admin-import/` |
| Safety-gate result | **STOPPED** at Phase 0 (untracked work + baseline ambiguity); resumed only after explicit user decision |
| Untracked work handling | User chose to commit the sheets → commit `af5dbf0` (secret-scanned first, none found) |
| Day 7 branch | `day7-native-builder-maintenance`, created from `af5dbf0` with a plain `git switch -c` |
| Final Day 6 verdict used as baseline | **GO** (`docs/ai-findings/day6_codex_rereview.md` §2); no unresolved must-fix items |

Nothing was reset, cleaned, stashed, restored, force-pushed, or overwritten at any point. Full detail in
`day7_start_review.md`.

**Baseline established before any Day 7 edit** (all run against the verified local dev DB `boostmyskills_local`
on port 5433): `typecheck` ✅, `lint` ✅, `migrate` (001–004 already applied) ✅, `verify:all` ✅ (every Day 1–6
suite), `build` ✅.

## 2. What was built

### Native builder (Section → Subsection → Unit)
A single-page builder at `/admin/credentials/[id]/builder` with plain forms + server actions, no client JS and
no drag-and-drop library. Create/rename/reorder/archive/delete for Sections, Subsections and Units;
per-type unit editors for Video, Reading and MCQ; Up/Down reorder; a live publish-readiness report; and the
certification-rule editor. Linked from the Micro Credential page and the admin dashboard.

### Typed unit payloads
Written to `content_nodes.metadata` in the **exact snake_case shape the Day 4 player already parses** — no
second content schema. One translation point (`lib/admin/builder/validators.ts`):
- **Video** — only a recognised YouTube URL/ID is accepted and **normalised to the bare 11-char id** via the
  existing `extractYouTubeId`; iframes, `javascript:`/`data:` URLs and non-YouTube hosts are rejected. No embed
  markup is ever stored.
- **Reading** — authored HTML is **validated then stored raw** (scripts, iframes/embeds, event handlers and
  unsafe URL protocols are rejected on write); the player's render-time `sanitizeReadingHtml` remains the trust
  boundary. Stored with **no asset references**, so an admin can never point a learner at a private storage
  path. (Rationale for reject-on-write vs sanitise-on-write is documented in the validator header:
  `sanitizeReadingHtml` is not idempotent over attribute values, so a write-time pass would double-escape URLs.)
- **MCQ** — reuses the server-held shape the Day 4 grader consumes. **Exactly one correct option per question,
  matching a real option id**, is enforced, because the grader is single-select — a 0- or 2-answer question
  would be graded wrong for every learner forever. The answer key stays server-side; `toLearnerSafeMcq` (Day 4,
  untouched) is still the only MCQ shape that reaches a learner.

### Reorder
`content_links.position` (the column the player orders by). Sibling-scoped Up/Down swaps and explicit full
reorders; positions normalised to a gapless 1..N inside a transaction under a `FOR UPDATE` row lock, so
concurrent reorders serialise. Duplicate, foreign (cross-parent) and omitted ids are rejected; a move at either
boundary is a successful no-op. Never touches `progress_records`, `assessment_attempts`, `enrollments` or
`certificates`.

### Structure-aware publish readiness
`getPublishReadinessReport` / `assertCredentialPublishReady`, and — critically — the checks are **wired into the
existing `publishNode()` via `readinessFor()`**, so the Day 6 Publish button now enforces them with no parallel
publish system. A credential is publishable only when the Day 6 catalogue metadata passes **and** it has ≥1
Section, every active Section has ≥1 active Subsection, every active Subsection has ≥1 active Unit, every active
Unit's stored payload re-validates, and the certification rule (if present) is valid. Publishing an incomplete
credential fails atomically (the readiness check runs before the UPDATE transaction opens).

### Certification-rule configuration
`get/updateCredentialCertificationRule` write `content_nodes.metadata.certificate.pass_mark` — **the exact field
`resolveCredentialPassMark` (Day 5) already reads**. No second eligibility engine, no adapter. Threshold
validated 0–100. Changing the rule affects future evaluations only; issued certificates keep their immutable
`rule_snapshot`; nothing revokes a certificate; issuance idempotency (the partial unique index) is untouched.
The UI surfaces the issued-certificate count and the "future only" caveat.

### Maintenance mode
Stored in the existing `settings` table under the already-seeded `maintenance_mode` key (no migration, no new
env var). Admin-only, audited, transactional toggle at `/admin/settings`; a learner-facing `/maintenance` page
with the required copy. Enforcement is per-segment server layouts (`/courses`, `/programs`, `/learn`,
`/account`, `/certificates`) plus explicit guards in the learner mutating actions — **not** middleware, because
`pg` is Node-only and Next middleware is Edge by default (full rationale in `day7_start_review.md` §9). Admin
bypass is decided by the DB role. Fail-safe: any non-`true` stored value leaves the site open.

### Analytics/CSV
**Cut** (optional, explicitly cuttable). See `day7_cut_items.md`.

## 3. Files

### Added
```
lib/admin/builder/types.ts               structure/unit/rule types, tree + readiness shapes
lib/admin/builder/validators.ts          kind/pair/payload/rule validation + MCQ form parsing (PURE)
lib/admin/builder/structure.ts           tree read + section/subsection/unit CRUD + deletion safety
lib/admin/builder/reorder.ts             sibling-scoped Up/Down + explicit reorder (atomic, locked)
lib/admin/builder/publishReadiness.ts    structure-aware readiness report + assertions
lib/admin/builder/certificationRule.ts   get/update metadata.certificate.pass_mark
lib/admin/builder/builderActions.ts      framework-free perform* action logic (deps-injected)
lib/settings/settings.ts                 first read/write helper for the settings table
lib/settings/maintenanceState.ts         PURE parse/validate (no imports; node-runner loadable)
lib/settings/maintenance.ts              DB read/write + audited toggle
lib/settings/maintenanceGuard.ts         the redirect gate + admin bypass + mutation guard
lib/settings/maintenanceActions.ts       framework-free maintenance action logic
app/admin/credentials/[id]/builder/page.tsx      the builder
app/admin/credentials/[id]/builder/actions.ts    "use server" wrappers
app/admin/settings/{page,actions}.tsx            maintenance toggle screen
app/maintenance/page.tsx                          learner-facing maintenance page
app/{courses,programs,learn,account,certificates}/layout.tsx   maintenance gates
components/admin/builder/BuilderForms.tsx        plain builder forms (Up/Down, unit editors)
tests/builder.check.mts                  107 pure validator checks
tests/maintenance.check.mts              24 pure maintenance-state checks
tests/integration/builder.itest.mts      99 DB checks incl. builder→player order + action layer
tests/integration/maintenance.itest.mts  30 DB checks (snapshots + restores the shared settings row)
docs/ai-findings/day7_start_review.md
docs/ai-findings/day7_completion_note.md
docs/ai-findings/day7_cut_items.md
```

### Changed (all compatibility, all documented)
```
lib/admin/content/audit.ts        widened AuditEntityType (+section/subsection/unit/setting) and
                                  AuditAction (Day 7 actions); entityId now nullable for `setting` events
lib/admin/content/nodes.ts        generateUniqueSlug param widened AdminNodeType -> NodeType (pure widening)
lib/admin/content/publishing.ts   readinessFor() now walks structure for a credential (the wiring point)
components/admin/AdminUi.tsx       new ?ok= / detail message keys for Day 7 flows
app/admin/layout.tsx              added Settings nav link
app/admin/page.tsx                activated Builder + Settings dashboard cards
app/admin/credentials/[id]/page.tsx   added "Open Builder" link
app/courses/[slug]/actions.ts     enrol actions refuse during maintenance (non-admin)
app/learn/[credentialSlug]/actions.ts   mark-complete + submit-MCQ refuse during maintenance (non-admin)
tests/integration/admin-content.itest.mts   updated for the intended stricter publish gate (see §5)
package.json                      registered 4 new test scripts; joined test:all / verify:all
```

### Migration decision
**No Day 7 migration.** The schema already supports every mandatory feature (node types, `content_links.position`,
`metadata` jsonb, `settings`, `audit_events`). A `UNIQUE (parent_id, relation, position)` index was considered
and rejected — it would make the intermediate state of a reorder swap illegal for no correctness gain; ordering
is normalised deterministically in-transaction instead. Historical migrations 001–004 and all seeds are
untouched.

## 4. Verification — commands actually run, and their results

| Command | Result |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run lint` | ✅ exit 0 |
| `npm run build` | ✅ exit 0 (every gated route rendered `ƒ` dynamic — no stale caching) |
| `npm run verify:all` | ✅ exit 0 — the full chain (see counts below) |

Suite counts from the final green `verify:all`:
visibility, admin-guard, redirects, hierarchy, enrolment, progress, storage all PASSED;
admin-content pure **79**; **builder pure 107**; **maintenance pure 24**; reading, youtube, olx-map, olx-parser
PASSED; sample-content **40**; itest enrol **35** / progress **21** / storage **33** / action **17** / profile
**10** / migrate **16**; player **20**; mcq **23**; binding **16**; seed-day4 **15**; certificates **174**;
admin-content itest **217**; OLX smoke PASSED; storage/static smoke **17**; **builder itest 99**;
**maintenance itest 30**. All PASSED, exit 0.

### Runtime demo actually exercised (dev server, real HTTP, local-auth cookies)
- `/`, `/courses`, `/programs`, `/tos` load (200) as anonymous — **Day 1–6 regression intact**.
- `/admin`: anonymous → 307 `/forbidden`, learner → 307 `/forbidden`, admin → 200. `/admin/settings` → 200.
- Builder opened on a real seeded credential (Behaviour Change and Green Communication): 200, rendered the real
  Section/Subsection/Unit tree, "This Micro Credential is complete and can be published", cert-rule editor, and
  Up/Down controls. Builder as learner/anonymous → 307 `/forbidden`.
- **Maintenance ON** (via the real service): anonymous & learner → 307 `/maintenance` on
  `/courses`, `/programs`, `/courses/[slug]`, `/account/certificates`; `/` stays 200; `/local-auth` stays 200;
  admin bypasses (all 200). Static asset `/_next/static/css/...` → 200. `/maintenance` shows the exact required
  copy ("BoostMySkills is temporarily undergoing maintenance." / "Please check back soon.").
- **Maintenance OFF**: learner routes recover to 200.
- **Builder order == player order**: verified end-to-end — all 6 units of the credential appear in the learner
  player in the exact order the builder lists them.

### Not separately exercised
- No Playwright/browser automation was added (the brief says not to install it for Day 7). UI behaviour was
  verified via HTTP status/redirect probes and by asserting rendered markup, plus the integration tests that
  drive the real services and the real action layer. Claims about the *server-rendered* builder are backed by
  the returned HTML; no claim is made about client-side interactivity beyond native `<details>`/forms, which
  require no JS.

## 5. Compatibility changes to Day 6 tests (why, and that they are faithful)

Day 7 makes credential publish **structure-aware**, which is a deliberate, brief-mandated behaviour change
(Phase 8). Three assertions in `tests/integration/admin-content.itest.mts` encoded the old contract — that a
bare credential with no structure could be published — and were updated to author a minimal valid
Section → Subsection → Unit through the Day 7 builder services before exercising the **unchanged** Day 6
publish/hide/unhide semantics. The Day 6 contract itself (publish sets published+visible, stamps `published_at`,
makes the credential learner-visible without publishing its Project; hide touches visibility only) is asserted
exactly as before. The audit-entity assertion was widened to accept the new `section`/`subsection`/`unit`
entity types. No Day 6 behaviour was weakened; only the test's precondition was made valid under the new gate.

## 6. Security and privacy checks

- **Admin authorization** — every builder/settings/rule service calls `requireAdminActor()` (DB role, never a
  client claim) first; every action calls `requireAdmin()` first; the builder page and settings page are
  gated; verified at runtime (learner/anonymous → `/forbidden`). Parent node types are read from the DB, never
  the form, so illegal-edge smuggling is impossible.
- **MCQ answer key** — never in the learner payload (`toLearnerSafeMcq` unchanged); grading stays server-side
  and single-select; the builder page loads the full payload only behind `requireAdmin()`. Integration test
  asserts no `correct` token in the learner serialization and that client-supplied score/passed/percentage are
  ignored.
- **Reading sanitisation** — dangerous constructs rejected on write; render-time sanitiser unchanged and still
  the trust boundary; no private storage URLs stored.
- **Hierarchy protection** — `validateParentChildPair` delegates to the single Day 3 authority; every illegal
  pair the brief lists is rejected at the service layer (asserted in both pure and integration tests).
- **Deletion safety** — `deleteStructureNode` refuses when the node or any descendant has progress/attempts
  (`conflict` → "archive instead"); delete is a soft delete; archive/reorder never touch learner tables.
  Asserted: a used unit cannot be deleted, its attempt survives, archiving preserves it.
- **Maintenance bypass/recovery** — admin always reaches `/admin` and `/admin/settings`; `/local-auth` stays
  open; fail-safe parsing (a corrupt/junk/string-"true" row leaves the site OPEN); gates are `force-dynamic`
  (no stale cache).
- **Public certificate privacy** — the certificates layout only *withholds* the page during maintenance; it
  never widens access and does not touch the public view's field whitelist (documented decision in the layout
  and `day7_start_review.md` §9).
- **Days 1–6 regression** — full `verify:all` green.

### Adversarial security review
An independent adversarial review swept the whole Day 7 changeset against a threat list (authz/IDOR, SQLi,
answer-key leakage, XSS incl. mutation/entity/split-tag bypasses, unsafe YouTube, destructive deletion, reorder
boundary crossing, publish bypass, maintenance lockout/fail-safe/privacy, transaction integrity, error leakage).
**Verdict at the time: no exploitable defects.** This claim was later DISPROVEN by the independent Codex
review, which found a High cross-Credential context bypass (D7-CX-001) that this in-session review missed —
see §9. The remediation adds an authoritative context gate and 41 cross-Credential regression checks. Two
Low/informational observations were also noted here at the time:

1. `deleteStructureNode` had a check-then-act window — `canDeleteStructureNode` ran outside the delete
   transaction. Harm was already negligible (learner rows survive via `ON DELETE RESTRICT`), but it was
   **fixed**: the learner-history check is now re-run **inside** the delete transaction against the exact ids
   about to be soft-deleted, so a learner write landing mid-delete rolls the whole thing back. Re-verified:
   typecheck, builder integration (99), and full `verify:all` all green after the change.
2. Next layouts are not re-executed on client-side soft navigation, so a learner already inside `/courses` when
   maintenance flips on could soft-navigate to another `/courses` page without re-hitting the gate. This only
   affects a read-only page view (never widens access), and every mutation is independently gated by
   `shouldBlockMutation`. Consistent with the documented page-gate + action-gate design; **no change needed**.

## 7. Confirmations

- **Maintenance mode is left DISABLED.** Verified directly in the DB after all tests and the runtime demo:
  `settings.maintenance_mode = {"enabled": false, ...}`. Both integration tests snapshot and restore the shared
  row and assert-off in `finally`.
- **Test data cleans up.** All builder/maintenance fixtures use random UUIDs and delete themselves in
  `finally`; a DB sweep for leftover `IT %`/`Action %`/`Structure %`/`State %`/`Bad %` nodes returned 0.
  (Two `maintenance_mode_*` audit rows from the manual runtime demo remain — they are honest, append-only audit
  records of real admin actions against the permanent seeded admin, not test pollution, and were deliberately
  not deleted.)
- **Final worktree** contains only the Day 7 changeset listed in §3 — no generated junk, no lockfile change, no
  historical migration/seed edits.

## 8. Unresolved limitations

- Analytics/CSV deferred by design (`day7_cut_items.md`).
- No browser-automation (Playwright) coverage — verified via HTTP probes, rendered-markup assertions and
  service/action integration tests instead.
- The reading editor is a raw-HTML textarea (no WYSIWYG) — the brief forbids adding a rich-text editor unless
  already installed; none is.

## 9. Codex NO-GO remediation

### Verdict and provenance
- **Initial rejected candidate:** `3a7c0711ec986ae02b6f5198eab4c5c8da8f52db` (branch + tag
  `day7-native-builder-maintenance`).
- **Codex verdict:** **NO-GO** (`Code Review Outputs/_adequacy_audit_codex/day7_codex_verification.md`).
- **Finding counts:** Critical 0, High 1, Medium 1, Low 1, Informational 1.
- **Rejected candidate preserved** unchanged at the archival branch `day7-codex-nogo-3a7c071` and at the
  existing `day7-native-builder-maintenance` tag/branch. Nothing was amended, force-moved, or deleted.
- **Clean remediation baseline:** branch `day7-native-builder-maintenance-remediation`, based on the reviewed
  Day 6 tag `day6-admin-content-crud-publish-reviewed` (`70939dc707718d63802ded59afc27493ce2f92af`).

### D7-CX-001 — HIGH — cross-Credential builder-action context bypass — PARTIALLY FIXED here; FULLY FIXED in §10
> **Correction (round 2):** the fix below stops the *normal-tree* cross-Credential exploit, but the
> `resolveOwningCredentialId` / `assertNodeInCredential` helpers proved only the *nearest* owning
> Credential, not the exact authored path. Codex round 2 showed a malformed direct `credential -> unit`
> edge (and a Section with two Credential parents) still passing. The full fix — exact kind-specific path
> validation that fails closed on ambiguity — is in **§10 (D7-RX-001)**. Treat this D7-CX-001 subsection
> as historical; the helpers it describes were replaced.

- **Issue:** builder actions carried the route `credentialId` only for redirect/revalidate; the mutating
  services validated node kind but not that the target node (or a create's parent) belonged to that
  Credential. A POST from Credential A's builder naming a Credential B node mutated B's tree and redirected
  to A with `?ok=added`. (The create-Section path was the sharpest hole: the action passed the form's
  `parentId` — not the route credential — straight through as the parent.)
- **Reproduction (Codex):** `cross_create_redirect=/admin/credentials/<credB>/builder?ok=added`,
  `cross_create_parent_is_credA=true`, `cross_update_changed_section_under_credA=true`.
- **Fix — authoritative ownership helper** `lib/admin/builder/context.ts`:
  - `resolveOwningCredentialId(nodeId)` walks `contains` edges up to the owning Credential (a Credential
    resolves to itself), bounded-depth, from `content_nodes`/`content_links` only — no second hierarchy model.
  - `assertNodeInCredential(credentialId, nodeId, expectedKind)` proves the node exists, is exactly the
    expected kind, and belongs to `credentialId`; any mismatch is a safe `not_found` that reveals nothing
    about the other Credential.
- **Wired into every builder mutation**, threaded as a required `credentialId` context and checked INSIDE the
  write transaction (so a mismatch performs no node write, no link write, no reorder, no audit row, no
  publication change):
  - Sections: create (parent = the route Credential; the form `parentId` is now ignored), update, archive,
    delete, move up/down, reorder.
  - Subsections: create (parent Section must belong to the Credential), update, archive, delete, move, reorder.
  - Units: create (parent Subsection must belong to the Credential), update, archive, delete, move, reorder.
  - Kind-vs-ownership error codes are ordered so a wrong-kind parent stays `invalid_link` (preserving the
    existing hierarchy rejections) while a wrong-Credential target/parent is `not_found`.
- **Authoritative revalidation/redirect:** a successful service call now proves the node belongs to the route
  `credentialId`, so the existing redirect/revalidate to that id is provably correct; a mismatch returns an
  error redirect (no `ok=`).
- **Certification-rule + publish-readiness:** already operate on the Credential id directly (the target IS the
  Credential), so they had no cross-node surface; unchanged.
- **Files:** `lib/admin/builder/context.ts` (new), `structure.ts`, `reorder.ts`, `builderActions.ts`.

### D7-CX-001 — regression tests added
- **New** `tests/integration/builder-context.itest.mts` — **41 checks**, driving BOTH the real services AND
  the real server-action layer (`performX` with `FormData` + injected `requireAdmin`), with two real
  Credentials A and B each having Section/Subsection/Unit:
  - All 19 required negatives (update/archive/delete/move/reorder of B's Section/Subsection/Unit from A;
    create Subsection/Unit under B's nodes from A; reorder rejecting B's sibling; mismatched parent/target;
    wrong-kind id; nonexistent UUID).
  - No-side-effect evidence: no audit event written, target titles/state/order unchanged, `progress_records`
    and `assessment_attempts` for B's history-bearing unit unchanged.
  - Action-layer exploit path: forged cross-Credential create/update/move/archive/delete all return an error
    redirect (no `ok=`) and write nothing.
  - Positive controls: the same admin using B's correct context updates/creates successfully (service and
    action).
- Registered as `itest:builder-context` and inserted into `verify:all` (after `itest:builder`).

### D7-CX-002 — MEDIUM — unreviewed sample-content commits in the release range — FIXED
- The rejected tag's range `70939dc..3a7c071` contained two unrelated sample-content commits (`1c7ff99`,
  `af5dbf0`). The remediation branch was reconstructed from the reviewed Day 6 tag and the Day 7
  implementation cherry-picked WITHOUT those commits. The only cherry-pick conflict was `package.json`, whose
  sample-content scripts (`seed:sample-content`, `verify:sample-content`, `test:sample-content`,
  `itest:sample-content`, and the `test:sample-content` reference inside `verify:all`) were dropped.
- **Verified:** `git diff 70939dc..HEAD` contains only Day 7 source/tests/docs — no `admin-import/**`, no
  `data/sample-content/**`, no sample seed/verify scripts, no historical migration or seed edit, no lockfile
  change. The Day 7 implementation has no dependency on committed sample data; integration tests build their
  own isolated fixtures transactionally and clean them up.

### D7-CX-003 — LOW — dev-mode HTTP verification gap — RESOLVED
- Codex could not start `next dev` under its job runner. On the intended local dev machine `next dev` reached
  ready and the previously-missing checks were exercised over real dev HTTP (port 3002, local-auth cookies):
  - admin reaches the builder (`/admin/credentials/<id>/builder` → 200) and `/admin/settings` → 200;
  - learner and anonymous are denied the builder (307 → `/forbidden`);
  - maintenance ON: learner `/courses` → 307 `/maintenance`, `/` stays 200, admin `/admin/settings` and the
    builder still 200 (bypass); maintenance OFF: learner `/courses` recovers to 200;
  - a live forged cross-Credential update POST through the real server action returned `?err=not_found` and
    left Credential B's Section title unchanged.
- **Storage-test note:** Codex's `verify:all` needed a filesystem escalation for a `.local-storage/__test__`
  mkdir in the Day 6 `test:storage` check — a Codex-sandbox permission limitation, not a code defect. On this
  machine `verify:all` (including `test:storage`) passes with **no escalation**. The Day 6 storage test is part
  of the reviewed baseline and unrelated to Day 7, so it was intentionally left unmodified to keep the
  `70939dc..HEAD` diff strictly Day 7.

### D7-CX-004 — INFORMATIONAL — branch/tag name ambiguity — DOCUMENTED
- The rejected `day7-native-builder-maintenance` branch and tag share a name, so bare refs are ambiguous. All
  remediation scripts and docs use explicit `refs/heads/...` / `refs/tags/...` / full hashes. The remediation
  branch name (`day7-native-builder-maintenance-remediation`) is distinct, and the intended future reviewed
  tag (`day7-native-builder-maintenance-reviewed`) is distinct from any branch — so no new ambiguous pair is
  introduced. No same-named tag is created in this session.

### Commands re-run on the remediation branch (exact results)
- `npm run typecheck` → exit 0 (PASS).
- `npm run lint` → exit 0 (PASS).
- `npm run build` → exit 0 (PASS; gated routes dynamic).
- `npm run verify:all` → exit 0 (PASS), **no escalation**. New/changed suite counts: builder pure 107,
  maintenance pure 24, **builder-context itest 41**, builder itest 99, maintenance itest 30, admin-content
  itest 217; all Day 1–6 suites green.
- Focused: `itest:builder-context` 41 PASS; `itest:builder` 99 PASS; `itest:admin-content` 217 PASS.
- Runtime dev HTTP (port 3002): as listed under D7-CX-003.
- DB checks: `maintenance_mode = {"enabled": false}` (disabled); zero leftover Day 7 test nodes.

### Confirmations
- **Maintenance mode is left DISABLED** (verified directly in the DB after all tests and runtime).
- **Cleanup:** all builder/maintenance/context fixtures use random UUIDs and self-delete in `finally`; a DB
  sweep for leftover test titles returned 0. Dev listeners on ports 3000/3002 were stopped.
- **A Codex re-review is still required.** This candidate is not claimed GO or independently verified.

## 10. Second Codex NO-GO remediation — exact hierarchy paths

### Verdict and provenance
- **First remediation commit (re-reviewed):** `a7af3b13200663e292980aa50bc8de4ac5bec2d4`.
- **First re-review verdict:** **NO-GO** (`Code Review Outputs/_adequacy_audit_codex/day7_codex_rereview.md`).
- **Finding counts (round 2):** Critical 0, High 0, Medium 1 (D7-RX-001), Low 1 (D7-RX-002), Informational 1 (D7-RX-003).
- **First remediation preserved** unchanged at archival branch `day7-codex-nogo-rereview-a7af3b1` and at
  `day7-native-builder-maintenance-remediation`. Nothing amended/force-moved/deleted.
- **Second remediation branch:** `day7-native-builder-maintenance-remediation-2`, based on `a7af3b1`
  (not reconstructed from Day 6 again — D7-CX-002 clean history is preserved).

### D7-RX-001 — MEDIUM — reachability was not path validity — FIXED
- **Exact Codex reproduction:** a malformed direct `credential -> unit` `contains` edge returned
  `assertResult.ok=true`, `updateResult.ok=true`, `archiveResult.ok=true`; a Section with two Credential
  parents returned `multiParentAssertA.ok=true`.
- **Root cause:** `resolveOwningCredentialId` walked `contains` upward and returned the nearest Credential
  with `ORDER BY depth LIMIT 1`; `assertNodeInCredential` checked only target kind + owner equality. That
  proves a Credential is *reachable above the node*, not that the node sits on the ONE exact authored path
  Credential → Section → Subsection → Unit. It accepted shortcuts, wrong-kind intermediates, and multi-parent
  ambiguity (silently picking one owner).
- **Old reachability behaviour → new exact-path behaviour:** both flawed helpers were REMOVED and replaced in
  `lib/admin/builder/context.ts` by:
  - `assertExactNodePathInCredential(credentialId, nodeId, expectedKind, db)` — walks a FIXED kind sequence
    (Section: `[credential]`; Subsection: `[section, credential]`; Unit: `[subsection, section, credential]`).
    At every step the node must have **exactly one** distinct structural (`contains`) parent, of exactly the
    required kind, up to the route Credential.
  - `assertCreateParentInCredential(credentialId, childType, parentId, db)` — validates a create's proposed
    parent by the same exact path (Section parent = the Credential itself; Subsection parent = a Section on
    the exact path; Unit parent = a Subsection on the exact path).
- **Structural cardinality / ambiguity rules:** exactly-one-parent-per-level. Zero parents (orphan) → fail;
  two-or-more (multi-parent / rogue extra edge / second Credential path) → fail closed. **No** `LIMIT`/`MIN`/
  `MAX`/`DISTINCT ON`/arbitrary ordering is ever used to disambiguate — `DISTINCT` only collapses accidental
  duplicate edges, and the caller asserts the count so genuine multiple parents remain visible.
- **Shortcut / wrong-kind / Programme / cycle rules:** a `credential -> unit` or `section -> unit` shortcut
  fails (wrong parent kind at a step); a Programme (or any wrong kind) in the path fails; a cycle cannot hang
  because the walk is bounded to the fixed 3-step depth and requires the exact kind at each step, so it simply
  never yields a valid path. Every failure is `not_found`, revealing nothing about another Credential.
- **Transaction placement:** the exact-path check runs INSIDE each mutation's `withTransaction`, using the
  transaction client, so a mismatch performs no node/link/reorder write and no audit row. For delete it also
  runs as a pre-flight (see D7-RX-002) and is re-asserted inside the transaction.
- **Operations covered:** Section/Subsection/Unit create (parent path), update, archive, delete, move-up/down,
  and explicit reorder (parent path PLUS each reordered child's exact path, so a sibling carrying a rogue
  second parent is rejected rather than silently reordered). Certification-rule + publish-readiness operate on
  the Credential id directly.
- **Read/publish paths (brief §11):** the learner player, the admin builder tree (`listCredentialStructure`),
  and publish readiness all already walk TOP-DOWN from the one Credential with kind + `contains` filters, so a
  malformed edge elsewhere is never traversed and cannot leak cross-Credential content — this stricter
  authoritative read is preserved unchanged. Publish readiness additionally gained a one-query multi-parent
  guard: any active node in the Credential's tree with more than one structural parent blocks publication, and
  the publish action refuses it. (`collectStructureReadiness` in `lib/admin/builder/publishReadiness.ts`.)

### D7-RX-002 — LOW — cross-context delete leaked `conflict` — FIXED
- **Root cause:** `deleteStructureNode` ran the learner-history preflight (`canDeleteStructureNode`) BEFORE the
  ownership/context gate, so deleting a foreign history-bearing unit returned `conflict` (leaking that the
  foreign target has learner history) instead of `not_found`.
- **Fix:** the exact-path context gate now runs FIRST (before the preflight), and again inside the transaction.
  A foreign/malformed target is `not_found`; only a genuinely owned target reaches the `conflict` history
  check. Covered by malformed test 28/28e (foreign history-bearing unit → `not_found`; owned history-bearing
  unit → `conflict`).

### D7-RX-003 — INFORMATIONAL — `credentialId` via FormData — DOCUMENTED
- The builder `credentialId` context is still supplied through the form (`BuilderForms.tsx` hidden field), read
  by the framework-free action logic, not bound as a server-only route argument in the `"use server"` wrapper.
  This is an operational-design limitation, **not** a vulnerability: the server-side exact-path validation is
  load-bearing and rejects any mismatched/forged context regardless of what the form claims, and admin
  authorization is global. We keep the service-side validation as the authority and do not imply the route
  parameter itself is server-bound at the action boundary. A future hardening (binding the route id as a
  server-action argument) is noted but not required for this scope.

### Malformed-graph tests added
- **New** `tests/integration/builder-context-malformed.itest.mts` — **58 checks**, constructing malformed graphs
  DIRECTLY via parameterized SQL (production services refuse to create them) and asserting every production
  service rejects them, with independent raw-row assertions (not by calling the implementation helper as its
  own oracle):
  - Positive controls (valid Section/Subsection/Unit paths accepted; a valid update applies).
  - Direct `credential->subsection`, `credential->unit` (the exact reproduction), `section->unit` shortcuts.
  - Section with two Credential parents; Subsection with two Section parents; Unit with two Subsection parents.
  - Valid full path + rogue `credential->unit` shortcut; valid path + second Credential path.
  - Wrong-kind node in the Section/Subsection position; wrong-kind target; Programme in the path.
  - Orphan Section/Subsection/Unit; cyclic graph (no hang); nonexistent UUID; malformed UUID.
  - Create Subsection/Unit under a malformed/multi-owned parent.
  - Every mutation kind (update/archive/delete/move-up/move-down/reorder) through a malformed path.
  - D7-RX-002: foreign-context delete of a history-bearing Unit → `not_found`; owned-context → `conflict`.
  - Publish readiness reports the ambiguous structure; the publish action rejects it; credential stays draft.
  - No-side-effect: no audit event beyond the one positive control; titles/state/links unchanged.
- Registered as `itest:builder-context-malformed` and inserted into `verify:all` (after `itest:builder-context`).
- Also kept: the 41 `builder-context` checks and the 99 `builder` checks (both still pass with the stricter gate).

### Verification (this remediation)
- Focused: `itest:builder-context-malformed` 58 PASS; `itest:builder-context` 41 PASS; `itest:builder` 99 PASS;
  `itest:admin-content` 217 PASS.
- `typecheck` exit 0; `lint` exit 0; `build` exit 0.
- `verify:all` exit 0 (no escalation on this machine). The `.local-storage/__test__` EPERM that Codex hit is a
  sandbox filesystem limitation, not an application defect; ordinary `verify:all` passes here.
- Development HTTP: see §10 runtime results below.
- Maintenance disabled after tests; malformed fixtures self-clean in `finally`; no orphan nodes/links.
- **A third Codex re-review is required.** No reviewed tag has been created; this candidate is not claimed GO.

## 11. Third Codex NO-GO remediation — publish and learner hierarchy authority

### Verdict and provenance
- **Second remediation commit (re-reviewed):** `5e332efaf568fcee7ce4c37bf61b84c515794714`.
- **Round-3 verdict:** **NO-GO** (`Code Review Outputs/_adequacy_audit_codex/day7_codex_rereview_round2.md`).
- **Counts:** Critical 0, High 0, Medium 1 (D7-RR2-001), Low 0, Informational 3 (D7-CX-004, D7-RX-003, D7-CX-003 env-inconclusive).
- **Second remediation preserved** unchanged at archival branch `day7-codex-nogo-rereview2-5e332ef` and at
  `day7-native-builder-maintenance-remediation-2`. Nothing amended/force-moved/deleted.
- **Third remediation branch:** `day7-native-builder-maintenance-remediation-3`, based on `5e332ef` (D7-CX-002
  clean history preserved; not reconstructed from Day 6).

### D7-RR2-001 — MEDIUM — publish/read paths accept an active `Credential → Unit` shortcut — FIXED
- **Exact Codex reproduction (a Credential with a valid tree AND an active direct `Credential → rogue Unit`
  edge):**
  - readiness result before fix: `ok: true`;
  - actual publish result before fix: `ok` (published successfully);
  - direct learner result before fix: an enrolled learner could read the rogue Unit by id (`ok`), even though
    it did not appear in the kind-filtered player tree.
- **Root cause — two weaker authorities beside the strong mutation one:**
  1. `collectStructureReadiness` only ever VISITED expected child kinds (Credential→section, Section→subsection,
     Subsection→unit) and its ambiguity guard only checked the nodes that walk collected, so a rogue
     wrong-kind direct child was never seen.
  2. `getUnitForLearner` and `submitMcqAttempt` resolved the NEAREST credential ancestor
     (`getCredentialAncestorId`, `ORDER BY depth LIMIT 1`), which returns the route credential at depth 1 for a
     direct edge and is nondeterministic for a two-full-path unit. Certificate eligibility used the generic
     descendant walk `getEligibleUnitIdsUnder`, and `markUnitProgress` used the same nearest-ancestor helper.

### Canonical shared hierarchy authority
New server-only module **`lib/content/hierarchyIntegrity.ts`** — the ONE exact-path authority reused by every
consumer (no duplicated SQL, no divergent ownership rules):
- `classifyExactNodePath(credentialId, nodeId, kind)` → precise reason; and the assert wrappers
  `assertExactNodePathInCredential` / `assertExactUnitPathInCredential` (collapse any failure to safe
  `not_found`), `assertCreateParentInCredential`, `unitHasExactPathInCredential`,
  `resolveExactUnitCredentialId` (unique owner or null — never a nearest-owner pick),
  `inspectCredentialHierarchyIntegrity` (whole-subtree report), `getAmbiguousNodeIds`.
- **Structural edge rules:** the only valid active authored edges are Credential→Section, Section→Subsection,
  Subsection→Unit. Any other active edge below a Credential (Credential→Unit/Subsection/Programme/Credential,
  Section→Unit/Section, Subsection→Subsection/…, Unit→anything, Programme-in-path, wrong/unknown kind) is a
  violation.
- **Parent-cardinality:** every Section/Subsection/Unit must have EXACTLY ONE structural parent of the
  expected kind; zero (orphan) or ≥2 (ambiguous / rogue extra edge / second full path / one valid + one wrong)
  fail closed.
- **Ambiguity:** never resolved by `LIMIT`/`MIN`/`MAX`/`DISTINCT ON`/ordering/nearest-owner. Ambiguity → fail.
- **Cycle handling:** the per-node walk is bounded to the fixed authored depth; the subtree enumeration in
  `inspectCredentialHierarchyIntegrity` uses a path-array `NOT = ANY(path)` guard and a depth cap, so it
  terminates deterministically and flags a cycle/over-deep path rather than hanging.
- **Duplicate links:** `content_links_edge_uidx (parent_id, child_id, relation)` already prevents duplicate
  identical structural edges (cited from `db/migrations/001_core_schema.sql`); no migration added.
- **SQL parameterization:** every query is `$1/$2…`-parameterized; explicit `db` client so callers run inside
  their own transaction; no client/browser imports; never returns server-held MCQ answer data.
- **Callers:** `lib/admin/builder/context.ts` (re-exports for builder mutations), `publishReadiness.ts`,
  `player/getUnitForLearner.ts`, `player/mcq.ts`, `player/playerData.ts`, `progress/progress.ts`,
  `certificates/eligibility.ts`.

### Publish fix
- `collectStructureReadiness` now calls `inspectCredentialHierarchyIntegrity`, which walks EVERY active
  `contains` descendant regardless of kind and validates each via the exact-path oracle. It detects and
  reports (structured reasons: `invalid_parent_child`, `ambiguous_parent`, `orphan`, `wrong_kind`,
  `wrong_kind_in_hierarchy`, `foreign_credential`, `structural_cycle`) direct `Credential→Unit`,
  `Credential→Subsection`, `Section→Unit`, valid-path+shortcut, wrong-kind extra parent, two-full-path,
  ambiguous multi-parent, Programme-in-path, and cycles.
- The ACTUAL publish boundary is unchanged in wiring — `publishNode()` → `readinessFor()` →
  `collectStructureReadiness()` — so the stronger check gates the real publish action atomically: a rogue edge
  → `not_publishable`, credential status unchanged, no learner-visibility change, no success audit. A complete
  valid credential still publishes.

### Learner read fix
- `getUnitForLearner` resolves the route credential from the slug (server-side) and then requires
  `assertExactUnitPathInCredential(routeCredential, unitId)` — the EXACT Credential→Section→Subsection→Unit
  path — replacing the nearest-ancestor comparison. A shortcut, wrong-kind intermediate, orphan, ambiguous /
  two-full-path unit, or foreign credential fails as the existing safe `credential_mismatch`, before any
  content (Reading body / Video ref / MCQ payload) is resolved.
- **Player tree:** `getCredentialPlayer`'s `visibleChildren` now drops any child returned by the top-down walk
  that is multiply-parented (`getAmbiguousNodeIds`), so a two-full-path / shared unit is excluded from a
  credential's tree and its subtree is pruned. Direct access to such a unit still fails independently.
- **Multiple full paths:** a unit with complete paths under Credential A and B has two Subsection parents, so
  the exact-path oracle rejects it for both — mutation, direct read, mark-complete, MCQ submit, publish
  readiness, player tree, and certificate counting all fail closed for both credentials; the caller's supplied
  Credential id can never select one arm.

### Learner mutation fix
- **mark-complete:** `markReadingOrVideoComplete`/`markUnitOpened` route through the fixed `getUnitForLearner`;
  and `markUnitProgress` itself now resolves the unit's UNIQUE owning credential via
  `resolveExactUnitCredentialId` (null on malformed/ambiguous → `not_enrolled`), so even a direct service call
  cannot write progress for a malformed unit.
- **MCQ submission:** `submitMcqAttempt` performs the exact-path assertion inside its transaction before any
  attempt/progress write; a rogue/ambiguous unit → `credential_mismatch`, no attempt row, no progress row.
- **Certificate eligibility:** `getRequiredMcqUnitIds` now filters the generic descendant units to those with
  an exact path to the credential (`unitHasExactPathInCredential`), so a rogue or ambiguously-owned MCQ unit is
  never counted as a requirement, never counted under two credentials, and never earns a certificate. The Day 5
  credential-scoped attempt predicate remains as defence in depth. Issued-certificate snapshots are not
  mutated.
  > **SUPERSEDED by the fourth remediation (D7-RR3-001) — this filtering approach was FAIL-OPEN.**
  > Codex round 3 proved that *dropping* a malformed required MCQ from the set turned an invalid requirement
  > into *no* requirement: a learner who passed 1 of 2 authored MCQs earned a certificate once the 2nd MCQ was
  > malformed. The corrected behaviour gates NEW eligibility on `inspectCredentialHierarchyIntegrity` and FAILS
  > CLOSED (`invalid_hierarchy`), never removing a unit from the denominator. See
  > **"Fourth Codex NO-GO remediation — certificate eligibility fail closed"** at the end of this note.

### Player malformed-graph policy (documented)
Chosen policy: **per-node exclusion**, not whole-credential blackout — a top-down node is presented only if it
proves an exact unique path (ambiguous nodes are pruned). Valid content stays available; malformed/ambiguous
content is never presented and never directly readable; publish readiness still fails so such a credential
cannot be newly published. This safely handles already-published malformed data the corrected admin UI can no
longer create.

### Active / archive semantics
`inspectCredentialHierarchyIntegrity` considers only `published + visible` (active) nodes/edges, matching the
readiness "active" rule. An ACTIVE malformed edge blocks publication (the Codex fixture). Archiving the rogue
units makes them inactive, so integrity passes again — but an archived malformed Unit remains
learner-inaccessible (visibility gate + exact-path gate). Restoring it to active blocks publication again.
Covered by tests 46–49.

### New test suite
- **New** `tests/integration/builder-publish-read-path.itest.mts` (`itest:builder-publish-read-path`), added to
  `verify:all`. Builds malformed graphs with parameterized SQL and drives the REAL services + the publish
  action, with independent raw-row assertions (parent counts, node kinds, before/after titles/state, audit
  counts, progress/attempt counts). Covers: valid controls (readiness/publish/read/mark-complete/MCQ);
  direct `Credential→Unit` (readiness fail, publish fail atomic, no audit, direct read/mark-complete/MCQ fail,
  no progress/attempt); valid-path+shortcut; wrong-kind extra Section/Programme parent; direct
  `Credential→Subsection`, `Section→Unit`, Programme-in-path, cycle; ambiguous two-full-path (both credentials
  fail readiness, both direct reads fail, no cross-credential progress/attempt); player tree exclusion of an
  ambiguous unit; publish ACTION boundary (`performPublishState`) and direct `publishNode`; active-vs-archived
  semantics; and no-side-effect assertions.
- **Certificates suite updated (compatibility):** the D5-CX-001 fixture's "shared unit" is now recognised as
  malformed (a `Credential→Unit` shortcut plus a `Section→Unit` shortcut). Its section was rewritten to assert
  the new, STRONGER fail-closed behaviour (the shared unit is rejected at submit and excluded from both
  credentials' eligibility) instead of the old nearest-ancestor scoped-attempt behaviour. This strengthens,
  not weakens, the D5-CX-001 guarantee.

### Informational dispositions
- **D7-CX-004** (rejected branch/tag share a name): unchanged and preserved; the active candidate ref
  (`day7-native-builder-maintenance-remediation-3`) is unambiguous; explicit refs used throughout.
- **D7-RX-003** (`credentialId` via FormData): server-side exact-path validation is load-bearing and rejects
  any forged context; documented, no code change required.
- **D7-CX-003** (dev HTTP env-inconclusive in Codex's sandbox): re-exercised here (see below).

### Verification (this remediation, on `day7-native-builder-maintenance-remediation-3`)
- **Focused:** `itest:builder-publish-read-path` **52 PASS** (valid controls; direct `Credential→Unit` readiness
  fail + atomic publish rejection + no audit + direct read/mark-complete/MCQ fail + no progress/attempt;
  valid-path+shortcut; wrong-kind extra Section/Programme parent; direct `Credential→Subsection`,
  `Section→Unit`, Programme-in-path, cycle; ambiguous two-full-path for both credentials; player-tree
  exclusion; publish ACTION boundary + direct `publishNode`; active-vs-archived; no-side-effects).
  `itest:builder-context-malformed` 58 PASS; `itest:builder-context` 41 PASS; `itest:builder` 99 PASS;
  `itest:admin-content` 217 PASS; `itest:certificates` 163 PASS (updated D5-CX-001); `itest:player` 20,
  `itest:mcq` 23, `itest:binding` 16, `itest:progress` 21 PASS.
- **`verify:all` exit 0 (ORDINARY, no escalation on this machine).** The `.local-storage/__test__` EPERM Codex
  hits is a sandbox filesystem restriction, not an application defect; ordinary `verify:all` passes here.
- `typecheck` exit 0; `lint` exit 0; `build` exit 0.
- **Development HTTP (port 3097):** `/local-auth` 200; admin builder 200; anonymous/learner builder → 307
  `/forbidden`. **The exact defect reproduction:** a PUBLISHED credential with an injected direct
  `Credential→rogue Unit` — the valid unit renders (200, valid body) but the rogue unit's real learner route
  redirects the learner to a valid unit and **never returns the rogue body**; readiness returns `ok:false` and
  the publish action returns `not_publishable`. Maintenance ON → learner `/courses` 307 `/maintenance`, `/`
  200, static asset 200, `/admin/settings` 200, `/local-auth` 200; `/maintenance` shows the required copy;
  maintenance OFF → `/courses` recovers to 200. Maintenance left **disabled**; dev listener stopped; fixture
  removed.
- **Cleanup:** no leftover test nodes; **0 cyclic `contains` edges**; seeded users intact; maintenance
  disabled. (Mid-session note: killed prior-run fixtures had left cyclic `content_links`, which hang the Day 1
  global `VISIBLE_CTE`; the DB was purged and re-seeded, and both malformed suites now tear down their cycle
  edge immediately after asserting so a future kill cannot poison the shared dev DB.)

### Known limitation (documented, not introduced by this change)
The Day 1 `VISIBLE_CTE` ancestor authority has no cycle guard, so a cyclic `contains` graph would hang global
visibility queries. Per the brief's instruction not to rewrite the Day 1 authority, it is left unchanged: the
app never creates a cycle (the builder rejects it and publish readiness detects it via the BOUNDED integrity
walk), so a cycle can only arise via direct DB writes, which is outside the app's threat model. All Day 7
exact-path checks are bounded and cycle-safe.

### Compatibility change (documented)
`tests/integration/certificates.itest.mts` D5-CX-001 section was rewritten because its "shared unit" fixture is
now recognised as malformed (a `Credential→Unit` plus a `Section→Unit` shortcut). The section asserts the new,
STRONGER fail-closed behaviour (shared unit rejected at submit and excluded from both credentials' eligibility)
instead of the old nearest-ancestor scoped-attempt behaviour. Certificate check count moved 174 → 163
accordingly. No production certificate behaviour was weakened; the D5-CX-001 credential-scoping predicate
remains as defence in depth.

**A fourth Codex re-review is required.** No reviewed tag has been created; this candidate is not claimed GO or
independently verified.

---

## Fourth Codex NO-GO remediation — certificate eligibility fail closed

> Branch `day7-native-builder-maintenance-remediation-4`, based on the third-remediation review target
> `0f965b0` (`day7-codex-nogo-rereview3-0f965b0`). This section is authoritative where it conflicts with any
> earlier section. No prior branch, tag, or commit was moved, amended, or deleted; the reviewed tag is not
> created; Day 8 is not begun.

### Findings addressed (Codex round-3 re-review of `0f965b0`)
- **D7-RR3-001 (HIGH) — certificate fail-open.** `getRequiredMcqUnitIds` built the required-MCQ set by
  *filtering* the visible MCQ descendants through `unitHasExactPathInCredential`. When a required MCQ was
  malformed/ambiguous (e.g. a valid `Credential→Section→Subsection→Unit` MCQ plus a rogue direct
  `Credential→Unit` edge, or a unit shared by two credentials), the filter **dropped** it from the set. An
  invalid *requirement* thereby became *no* requirement: a learner who had passed a strictly smaller subset of
  the authored MCQs (1 of 2) became eligible and earned a certificate. The eligibility helper was fail-OPEN.
- **D7-RR3-002 (MEDIUM) — progress/player inconsistency.** Progress rollups counted *all* generic visible
  descendants (`getEligibleUnitIdsUnder`), while the learner player tree prunes malformed/ambiguous units. A
  rogue active unit inflated the denominator, so progress disagreed with the tree the learner actually sees.
- **D7-RR3-003 (LOW) — cycle fixtures committed then deleted.** The two malformed suites created a cyclic
  `contains` edge, asserted, then deleted it. A hard kill between commit and delete could leave a committed
  cycle that hangs the cycle-unsafe Day 1 `VISIBLE_CTE` process-wide.
- **D7-CX-003 (LOW)** dev-HTTP-only observation and **D7-RX-003 (INFO)** FormData context — addressed below.

### Root cause (D7-RR3-001)
The eligibility policy treated "this required unit is malformed" identically to "this unit is not a
requirement". Filtering is the wrong operation for a *required* set: removing an element weakens the
denominator and makes certification **easier**, which is the opposite of the safe direction. The safe policy
is to treat any malformed *active* descendant as a whole-credential defect and refuse NEW eligibility until the
active graph is valid.

### The fix — fail closed, never drop
1. **Gate first.** `evaluateCredentialCertificateEligibility` now calls
   `inspectCredentialHierarchyIntegrity(credentialId, db)` immediately after the enrolment check and BEFORE
   building the requirement set. The integrity walk enumerates every ACTIVE `contains` descendant regardless of
   kind and rejects any rogue shortcut (`Credential→Unit`, `Section→Unit`, …), wrong-kind intermediate, orphan,
   multiply-parented / ambiguous / two-full-path node, or cycle. On `!integrity.ok` it returns
   `{ eligible: false, reason: "invalid_hierarchy" }`.
2. **Never remove a unit.** `getRequiredMcqUnitIds` no longer filters by exact path — it returns the COMPLETE
   candidate set of visible MCQ descendants that have at least one parsable question (sorted for a deterministic
   `rule_snapshot`). A malformed required MCQ is therefore never silently removed from the denominator.
3. **Defence in depth.** After the (now valid) integrity gate, the caller still asserts each required unit is on
   the exact authored path (`unitHasExactPathInCredential`) and FAILS CLOSED (`invalid_hierarchy`) on any
   disagreement — belt-and-braces, never a silent drop.
4. **New reason.** `CertificateIneligibleReason` gains `"invalid_hierarchy"` (distinct from
   `no_assessment_data`), so the fail-closed decision is explicit and testable.

### Hierarchy-integrity call placement
The gate runs on the SAME `db` client that the issuer passes, so when issuance runs inside the Day 4 MCQ
transaction the integrity check, the required-set computation, the attempt reads, and the certificate INSERT
all observe one consistent snapshot. There is no window in which the graph is validated against one snapshot and
the certificate written against another.

### Authoritative issuance transaction & existing-certificate behaviour
- `issueCertificateIfEligible` / `issueCertificateInTransaction` are unchanged and remain the single issuance
  boundary; the fix lives entirely in the eligibility authority they call, so every caller inherits fail-closed
  behaviour.
- **Case A (no cert yet, hierarchy invalid):** eligibility returns `invalid_hierarchy` → `issued:false`, no row
  written.
- **Case B (cert already issued, hierarchy later corrupted):** the issuer's fast path
  (`getActiveCertificate` → return existing) short-circuits BEFORE re-evaluation, so an already-earned
  certificate is never revoked or mutated by a later corruption. Immutability and idempotency
  (`certificates_one_active_per_user_node_uidx`, immutable `rule_snapshot`) are preserved.
- **Case C (hierarchy repaired):** once the rogue/ambiguous edge is removed the integrity gate passes and a
  genuinely-eligible learner earns the certificate normally.

### Cross-credential attempts
Unchanged and still correct: the Day 5 credential-scoped attempt predicate (D5-CX-001) remains as defence in
depth, so a pass recorded under another credential that happens to share a unit never counts here. With the
integrity gate, a shared/two-full-path unit now also makes BOTH credentials fail closed for NEW eligibility.

### Progress assessment (D7-RR3-002)
New private helper `eligibleUnitIdsForRollup(nodeId, db)`: when `nodeId` is a **credential**, the denominator is
restricted to exact-authored-path units (`unitHasExactPathInCredential`) — exactly the set the player tree
presents; for other container kinds the visible-descendant set is unchanged (no Day 3 model rewrite).
`getNodeProgress` and `getProgrammeProgress` (per linked credential) use it, so progress and the player tree
agree and a rogue active unit can no longer inflate the denominator.

### Cycle-test change (D7-RR3-003)
Both malformed suites now build the cyclic `contains` edge inside a **rollback-only** transaction (a
`withTransaction` body that always throws a sentinel after the assertions, so the tx rolls back). The cycle edge
is passed to the readiness/integrity call via the transaction client and is **never committed**; an added check
confirms 0 cyclic edges remain visible outside the tx. A hard kill can no longer leave a committed cycle.

### New tests + real counts
- **NEW `tests/integration/certificate-hierarchy.itest.mts` (36 checks), script `itest:certificate-hierarchy`,
  wired into `verify:all` after `itest:certificates`.** It drives the REAL issuance boundary
  (`submitMcqAttempt` → `issueCertificateInTransaction`), not just the eligibility helper, and uses independent
  oracles — raw SQL `certificates` row counts and a recursive-descendant SQL query (`stillUnderCredential`) — so
  the hierarchy helper is never its own oracle. Coverage: valid baseline issues exactly one cert; **the exact
  Codex reproduction** (pass 1 of 2 required MCQs, malform the 2nd via a direct `Credential→B` edge →
  `invalid_hierarchy`, 0 certs); other malformed shapes; existing-cert immutability under later corruption;
  repair path issues normally; state transition (a hidden malformed unit does not block; activating it fails
  closed; an earlier cert is not revoked); no-side-effects.
- **`tests/integration/certificates.itest.mts`** — 3 D5-CX-001 assertions updated from
  `reason === "no_assessment_data"` to `reason === "invalid_hierarchy"` (the malformed shared-unit fixture is
  now caught by the stronger integrity gate). Count unchanged at **163**.
- **`builder-publish-read-path.itest.mts`** now **55** (added 2 progress-denominator checks proving
  progress total == player unit count, excluding ambiguous/rogue units; cycle section moved to a rollback-only
  tx with a not-committed check). **`builder-context-malformed.itest.mts`** now **59** (cycle section moved to a
  rollback-only tx with 0-committed checks).

### Certificate check-count reconciliation
The `itest:certificates` suite remains **163** (was 174 before the round-3 D5-CX-001 rewrite that recognised the
shared-unit fixture as malformed; that 174→163 move is documented in the round-3 "Compatibility change"
section). This remediation adds a **separate** suite (`itest:certificate-hierarchy`, 36 checks) rather than
growing the 163 count, so the 174/163 history is unchanged and the new fail-closed coverage is additive.

### Commands run
- `npm run verify:all` — **exit 0, ORDINARY (no escalation on this machine).** All suites pass including the new
  36 `certificate-hierarchy` checks, 55 `builder-publish-read-path`, 59 `builder-context-malformed`, and 163
  `certificates`. `npm run typecheck` exit 0; `npm run lint` exit 0; `npm run build` exit 0. (The
  `.local-storage/__test__` EPERM that Codex hits under its sandbox is a filesystem restriction, not an
  application defect; the ordinary gate passes here.)
- **Independent reproduction** at the real boundary printed: `[baseline valid] eligible-before-B: false reason:
  no_assessment_data certs: 0`; `[malformed B] eligible: false reason: invalid_hierarchy issue.issued: false
  certs: 0`; `[repaired] certs: 1`; `[idempotent] issued: false alreadyIssued: true certs: 1` — confirming the
  fail-open is closed, repair works, and issuance is idempotent.

### Runtime (development HTTP, port 3103)
`/local-auth` 200. Builder auth on `/admin/credentials/[id]/builder`: anonymous → 307 `/forbidden`, learner →
307 `/forbidden`, admin → 200. **The fix through the real service boundary:** a PUBLISHED credential with a
valid MCQ A and a rogue direct `Credential→MCQ B` edge — the seeded learner passes A via `submitMcqAttempt`
(`SUBMIT_OK=true`) and **0** certificates are written for that credential; the learner's `/account/certificates`
page loads (200) and contains **0** occurrences of the credential — no certificate appears. Maintenance ON →
learner `/courses` 307 `/maintenance`, learner `/` 200 (home exempt), `/maintenance` 200, admin
`/admin/settings` 200 (admin exempt), `/local-auth` 200 (exempt); maintenance OFF → `/courses` recovers to 200.
Maintenance left **disabled** (verified in DB). The dev process started for this verification was stopped and no
listener remains on 3103.

### Database & command actions (accurate)
- **Destructive Git commands used: none.** No branch/tag/commit was moved, amended, rebased, reset, or deleted.
  Only the new branch `day7-native-builder-maintenance-remediation-4` was created and one commit added to it.
- **Database cleanup performed: exact scoped action only** — the six `content_nodes` (and their dependent
  `content_links` / `assessment_attempts` / `progress_records` / `enrollments` / `certificates`) created by
  THIS session's runtime HTTP fixture (slug prefix `rtc%`) were deleted by id; 0 remain. Seeded users and the
  seed catalogue are intact.
- **Full local purge/reseed performed: NO** (not this session). A full purge/reseed was performed in the
  round-3 session — documented in the round-3 "Cleanup" note above — to clear a committed cycle that had hung
  `VISIBLE_CTE`. This remediation eliminates that class of hazard at the source by making the two cycle fixtures
  rollback-only, so no purge/reseed was needed or done here.

### Clean history
`day7-codex-nogo-rereview3-0f965b0` (the review base) is HEAD and an ancestor of the remediation-4 commit;
remediation-1/-2/-3 are all ancestors; the working tree touches **no** migration, seed, or lockfile. (The
standalone `day7-native-builder-maintenance` branch/tag pointing at a parallel `3a7c071` is pre-existing repo
structure from earlier sessions and was not touched.)

### Status
**A fifth Codex re-review is required.** The reviewed tag has NOT been created; this candidate is not claimed GO
and is not independently verified beyond the local gate and reproduction described above.
