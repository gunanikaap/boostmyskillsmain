# Day 8 — Start review (safe OLX import foundation)

_Read-only audit performed before any Day 8 code. This records the state Day 8 builds on._

## Branch & working tree

- **Base commit:** `125dab8` — tagged **`day7-native-builder-maintenance-reviewed`** ("Day 7 independently
  verified by Codex after fixes"). The reviewed tag points **exactly at** the Day 7 HEAD.
- **Day 8 branch created:** `day8-olx-safe-import-review` (off the reviewed Day 7 commit).
- **Working tree:** clean at start (`git status --short` empty). No uncommitted Day 1–7 work, no merge
  conflicts.
- **Remote:** `origin https://github.com/gunanikaap/boostmyskillsmain.git`. **Nothing will be pushed.**

## Day-by-day completion evidence (commits / tags)

| Day | Evidence | State |
|----|----|----|
| 1 | tag `day1-local-db-foundation` | done |
| 2 | tag `day2-auth-admin-redirects-ready` | done |
| 3 | tag `day3-enrolment-progress-storage` | done |
| 4 | tag `day4-player-mcq-olx-smoke-reviewed` (commit `8d22db2`, Codex GO) | done |
| 5 | tag `day5-certificates-verification-reviewed` (commit `4524a35`, Codex GO) | done |
| 6 | tag `day6-admin-content-crud-publish-reviewed` (commit `70939dc`, Codex GO) | done |
| 7 | tag `day7-native-builder-maintenance-reviewed` (commit `125dab8`) | **done** |

### Day 7 Codex gate result: **GO**

Day 7 went through several remediation rounds (branches `day7-native-builder-maintenance-remediation` …
`-remediation-4`; archival `day7-codex-nogo-*`). The `day7_completion_note.md` snapshot predates the final
review and says a further re-review was pending; the authoritative artifact is the annotated tag
`day7-native-builder-maintenance-reviewed`, created **after** that review at the same commit as HEAD, recording
independent Codex verification. **No stop condition applies — Day 8 proceeds.**

## Note on the brief's repository path

The brief names `D:\boostmyskillsmain\Existing Code Repo` as the primary local repository. That folder holds
only Open edX platform **zips** (reference material), not the MVP. The actual MVP git repository is
**`D:\boostmyskillsmain\Application`** (its own `.git`, `origin` connected). All Day 1–7 work lives there and
all Day 8 work is done there. Proposed brief paths under `src/server/olx/...` are mapped to the repo's real
convention `lib/olx/...`.

## Pre-change regression baseline (Phase 2)

Environment: Docker `bms-local-db` healthy on host port **5433**; `STORAGE_PROVIDER=local`, `AUTH_PROVIDER=local`.

- `npm run typecheck` → **exit 0**
- `npm run lint` → **exit 0**
- `npm run verify:all` → **exit 0** — every Day 1–7 suite green, including:
  visibility, admin-guard, redirects, hierarchy, enrolment, progress, storage, admin-content (79),
  builder (107), maintenance (24/30), reading-sanitiser, youtube, olx-mapping, olx-parser, integration
  enrolment (35)/progress (21)/storage (33)/action (17)/profile (10)/migrate (16), player (20), mcq (23),
  player-binding (16), seed-day4 (15), certificates (163), certificate-hierarchy (36), admin-content
  integration (217), OLX smoke, storage/static smoke (17), builder (99), builder-context (41),
  builder-context-malformed (59), builder-publish-read-path (55).

`npm run build` not run separately in the baseline; the Day 7 note records it green and the branch inherits
that commit. It is run again in the Day 8 completion gate.

## Existing architecture Day 8 reuses (no new architecture)

- **Admin auth:** `requireAdmin()` gates the whole `/admin/*` tree in `app/admin/layout.tsx`; service-boundary
  re-check is `requireAdminActor(actorId)` (`lib/admin/content/guard.ts`). Server actions live in thin
  `app/admin/**/actions.ts` wrappers over deps-injected `perform*` logic.
- **Content model:** single `content_nodes` table + `content_links('contains')`. Credential → Section →
  Subsection → Unit. Typed unit content is snake_case JSONB in `content_nodes.metadata`
  (`unit_type` + `video.youtube_id` / `reading.html` / `mcq.{pass_mark,attempt_limit,questions[].correct_option_ids}`).
- **Builder payload validators:** `lib/admin/builder/validators.ts` `validateUnitPayload()` is the single
  camelCase→snake_case translator; Day 8 reuses it so imported units are identical to builder-authored ones.
- **Publish readiness:** `getPublishReadinessReport(actorId, credentialId)` — Day 8 records its output in the
  job summary. Publication remains the Day 6 flow (`publishNode`), never automatic.
- **Storage adapter:** `getStorageProvider()` (local dev / S3 seam). `filePolicy.ts` **already defines an
  `olx_archive` private file class** (content types gzip/tar, ≤500 MB) and `buildObjectKey()` produces a
  server-controlled key `private/olx_archive/<uuid>-<sanitized-name>` — never the raw filename, never a public
  URL. Metadata persists via the existing `files` table (`DbFileMetadataStore`).
- **Audit:** `recordAuditEvent(actor, action, entityType, entityId, meta, tx)` writes `audit_events`; Day 8
  widens the action/entity unions.
- **Transactions:** `withTransaction(fn)` → `Queryable` tx (house pattern, optional trailing `db` arg).
- **HTML safety:** `lib/player/sanitizeHtml.ts` `sanitizeReadingHtml` / `isSafeUrl` (allow-list, drop-by-default).
- **Existing OLX smoke parser:** `lib/olx/parser.ts` (Day 4, GO-reviewed, in-memory, XXE-hardened). **Left
  untouched** (hard-preservation). Day 8 adds a stricter, tree-building importer alongside it under
  `lib/olx/import/`.

## Database tables & migrations (no new migration needed)

Migrations `001`–`004` in `db/migrations/`. `001_core_schema.sql` already contains **all** tables Day 8 needs:
- `admin_jobs (id, job_type, status, requested_by, payload jsonb, result jsonb, error_message, created_at,
  started_at, finished_at)` — used with `job_type = 'olx_import'`; summary/output-node/input-file live in the
  existing `result`/`payload` JSONB (per the brief's "extend via existing JSON fields" rule).
- `files` — private raw-archive metadata (via storage adapter).
- `audit_events` — import audit trail.
- `content_nodes` / `content_links` — the imported draft tree.

**No Open edX-specific tables. No migration added.** Historical migrations untouched.

## OLX samples inspected (`D:\boostmyskillsmain\olx_samples`)

All three are standard **split-OLX** archives (top folder `course/`, `course/course.xml` pointer,
`course/course/<run>.xml` structure, per-block folders `chapter/ sequential/ vertical/ html/ video/ problem/`).
`display_name` is an inline attribute on each block root. Video id in `youtube_id_1_0` / `youtube="1.00:<id>"`.
MCQ = `<multiplechoiceresponse><choicegroup><choice correct="true">`. Readings embed `/static/*.pdf` via
`<iframe>`.

| Sample | Size | Reading (html) | Video | MCQ (problem) | Unsupported | PDF /static |
|----|----|----|----|----|----|----|
| MC10_RESSKILL | 680 KB | none | 31 | 62 | none | none (1 PNG) |
| **MC36** (chosen) | ~11 MB | 20 | 12 | 23 | **22 inline `<discussion>`** | **11 PDFs** |
| MC03 | ~40 MB | present | present | present | (folder-level only) | present |

- **Valid sample selected for today:** **MC36.tar.gz** — the only sample containing reading + video + MCQ +
  an unsupported block + `/static` PDF references, so it exercises every Day 8 path in one import. (MC10 is a
  clean secondary sample but has no reading and no unsupported block.)
- Sample with problem/MCQ-like content: MC36 (23), MC10 (62).
- Sample with HTML/PDF/`/static` references: MC36 (PDF iframes), MC03.
- Sample with unsupported content: MC36 (inline `<discussion>` XBlocks).

## Libraries & dependency decision

- `fast-xml-parser@^4.5.7` already installed (Day 4) — used for **XML well-formedness + XXE rejection**, reused
  by Day 8.
- Archive handling: the Day 4 parser reads `.tar.gz` in memory with `node:zlib` `gunzipSync` + a minimal tar
  reader. **Day 8 does not shell out to OS `tar`** (platform-dependent, weakens validation) and does not need
  the `tar` npm package: it validates gzip/tar **in memory with `node:zlib`** (strict header inspection +
  `maxOutputLength` zip-bomb cap), which is safer than a general extractor.
- HTML sanitisation: reuse the existing `sanitizeReadingHtml` allow-list — **no `sanitize-html` dependency
  needed**.
- **Dependency additions required: none.** (Package installation therefore not needed; the "cannot validate
  safely without new deps" stop condition does not apply.)

## Files & migrations that MUST NOT be touched

- `db/migrations/001–004` (historical) and `db/seeds/*`.
- `lib/olx/parser.ts` / `smoke.ts` / `types.ts` (Day 4 reviewed smoke).
- All Day 1–7 services under `lib/**` and routes under `app/**` — except the single small additive nav link in
  `app/admin/layout.tsx` (documented compatibility touch) and additive union widening in
  `lib/admin/content/audit.ts`.

## Proposed Day 8 files (real repo convention)

- `lib/olx/import/{limits,errors,types,archiveSafety,tempExtract,courseParser,jobs,importService,importActions,index}.ts`
- `app/admin/imports/{page,new/page,[jobId]/page,[jobId]/review/page}.tsx` + `app/admin/imports/actions.ts`
- `scripts/olx-import.mts` + `npm run olx:import`
- `tests/olx-archive-safety.check.mts`, `tests/olx-course-parser.check.mts`,
  `tests/integration/olx-import.itest.mts`, `tests/helpers/targz.mts`
- Docs: `day8_olx_import_notes.md`, `day8_completion_note.md`; `.env.example` gains OLX limit vars.

## Known risks / blockers

- Imported OLX readings are frequently a bare `/static/*.pdf` `<iframe>`; sanitisation removes the iframe. Day 8
  converts readings to **inert, sanitised reading content** and records the PDF/`/static` reference as an
  **unresolved-asset warning** rather than exposing a private asset to learners. Rich OLX HTML fidelity is a
  documented deferral.
- MC36's inline `<discussion>` blocks become **placeholder units** with a warning (never silently dropped).
- Synchronous local job runner only (no Redis/broker) — safe because archive size/entry caps bound the work.
- No stop conditions triggered.
