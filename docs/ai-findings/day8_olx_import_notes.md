# Day 8 — Safe OLX import foundation (implementation notes)

Day 8 adds an **admin-only** foundation for importing an Open edX **OLX** archive
(`.tar.gz` / `.tgz`) as a **draft** Micro Credential. It is a _safe mechanism proof_, not full
OLX compatibility. No OLX export, no XBlock runtime, no migration dry-run, no learner migration.

## Supported OLX subset

Standard **split-OLX** layout (verified against the real samples in `olx_samples/`):

| OLX | Maps to | Notes |
|----|----|----|
| `course/course.xml` → `course/course/<run>.xml` | draft **Micro Credential** | `org`, `course` (id), `url_name` (run), `display_name` (title) |
| `chapter` | **Section** | `display_name`, ordered `sequential` refs |
| `sequential` | **Subsection** | `display_name`, ordered `vertical` refs |
| `vertical` children | ordered **Units** | source order preserved |
| `html` block | **Reading** unit | sanitised (see below); `/static` refs recorded as warnings |
| `video` block | **Video** unit | `youtube_id_1_0` / `youtube="1.00:<id>"` → normalised YouTube id |
| `problem` (single-select `multiplechoiceresponse`) | **MCQ** unit | one question, options from `<choice>`, `correct="true"` → answer key |

Everything maps onto the existing `content_nodes` + `content_links` model and the **Day 7 builder
payload validators** (`validateUnitPayload`), so imported units are byte-identical to
natively-authored ones and are immediately editable in the builder.

## Unsupported-block behaviour (never silently dropped)

`discussion`, `openassessment`, `lti`, checkbox/multi-select or otherwise non-single-select
problems, videos without a supported YouTube reference, unknown block types — each becomes an
**inert placeholder reading unit** whose `content_nodes.metadata.import` preserves: block type,
display name, source path, source `url_name`, parent context, a truncated **escaped** raw snippet,
and the reason. The placeholder body is safe, inert HTML that states the block was unsupported. The
private original archive remains the recovery source. Placeholders are counted separately in the
job summary and listed on the review screen.

## Archive limits (configurable, safe defaults)

`lib/olx/import/limits.ts`, overridable via non-secret env (`.env.example`):

| Limit | Env var | Default |
|----|----|----|
| Compressed upload size | `OLX_MAX_COMPRESSED_BYTES` | 100 MB |
| Total uncompressed size (zip-bomb cap) | `OLX_MAX_UNCOMPRESSED_BYTES` | 500 MB |
| Single entry size | `OLX_MAX_ENTRY_BYTES` | 25 MB |
| Entry count | `OLX_MAX_ENTRIES` | 10 000 |

An invalid/blank override fails safe to the default (never weakens the limit).

## Archive path & special-file protection (`lib/olx/import/archiveSafety.ts`)

Validation happens **entirely in memory, before any extraction or parsing**, and rejects the
**whole archive** (never silently skips) on any hostile signal:

- **File level:** extension must be `.tar.gz`/`.tgz`; non-empty; ≤ compressed cap; gzip **magic
  bytes** `1f 8b` (not the filename or browser content type); advisory content type checked but
  never the sole gate.
- **Decompression:** `gunzip` with `maxOutputLength` = the uncompressed cap → a zip bomb throws
  `ERR_BUFFER_TOO_LARGE` instead of exhausting memory.
- **Entry paths rejected:** absolute POSIX (`/…`), `..` traversal, Windows drive (`C:\`),
  drive-relative (`C:foo`), UNC (`//…`), **backslash** traversal, NUL/other C0 control characters,
  scheme-like prefixes. PAX `path` overrides and GNU long names are re-validated.
- **Entry types rejected:** symlink, hardlink, char/block device, FIFO — any non-regular,
  non-directory tar type. Archive-provided links are never followed; nested archives are never
  recursed.
- Per-entry, total-size and entry-count caps enforced during the tar walk.

We do **not** shell out to OS `tar` (platform-dependent, weakens validation). No `tar` /
`sanitize-html` npm dependency was added.

## HTML sanitisation

Imported reading HTML is passed through the existing allow-list `sanitizeReadingHtml`
(`lib/player/sanitizeHtml.ts`) **before storage** — scripts, iframes, event handlers, embeds and
unsafe URL schemes are removed. If nothing visible survives (e.g. an OLX reading that is only a
`/static/*.pdf` `<iframe>`), an honest inert placeholder is stored instead and the PDF reference is
recorded as an unresolved-asset warning. **A private imported asset is never exposed to a learner.**
Nothing executable ever reaches the database, and the render path sanitises again (defence in depth).

## Private raw-archive storage (Day 3 adapter reuse)

Every **valid** archive is stored through the existing storage adapter with the pre-existing
`olx_archive` **private** file class:

- Server-controlled key `private/olx_archive/<uuid>-olx-archive.tar.gz` — a **neutral** name, never
  the raw upload filename; the real filename is kept only as sanitised `files.metadata`.
- **Private**: `files.public_url` is `NULL`; no public URL is created; not exposed on any learner
  route.
- `files.metadata` records import job id, uploading admin id, sanitised original filename,
  SHA-256 checksum, provider, `visibility: "private"`.
- If private storage fails, the import fails safely (no untraceable content is created).
- **Rejected archives are not stored** (a rejected job records only a safe reason).

## Job lifecycle (`admin_jobs`, `job_type = 'olx_import'`)

`validating → rejected` (unsafe / no course root — no storage, no content)
or `validating → running → succeeded` / `failed`. The full summary (counts, course meta, warnings,
readiness snapshot, `outputNodeId`, `rawArchiveFileId`) lives in `admin_jobs.result` (JSONB);
`started_at`/`finished_at` are stamped. **No new table, no new column, no migration.**

## Database mapping & transaction / rollback

The draft credential and its entire Section/Subsection/Unit tree are created in **one
`withTransaction`** with the audit row (`olx_import_succeeded`). Any failure rolls the whole tree
back — a failed import leaves **no learner-visible partial content**. The credential is born
**draft + hidden**; structure nodes are born published+visible so the subtree goes live only when an
admin later publishes the credential (the Day 7 model — the credential's draft state is the single
gate). Source ordering is preserved via `content_links.position`.

## Temporary-directory cleanup

After the in-memory safety gate passes, validated entries are materialised into a **unique** temp
dir under the OS temp dir (`lib/olx/import/tempExtract.ts`), with an **independent** `isWithinRoot`
containment re-check per write. The dir is always removed in a `finally` (after success **or**
failure). Parsing itself is in-memory (no on-disk parse surface).

## Static / PDF reference behaviour

`/static/*` references (especially `.pdf`) are detected in reading bodies, de-duplicated, counted in
the job summary, surfaced on the review screen, and recorded as unresolved-asset warnings. The
referenced assets are **not** imported or exposed to learners in Day 8.

## Publish readiness & learner safety

After creation, `getPublishReadinessReport` is snapshotted into the job summary (never publishes).
The imported draft:

- does not appear on `/courses` or through catalogue/programme queries (VISIBLE_CTE gate);
- cannot be enrolled in by a learner (`enrollUserInCredential` → `not_visible`);
- cannot be reached via the learner player (draft/hidden → `null`);
- is published **only** later through the existing **Day 6** flow (`publishNode`), which still runs
  full publish-readiness. Verified end-to-end: after `publishNode`, the same learner can enrol and
  reach the player — and not before.

## Admin routes

`/admin/imports` (list), `/admin/imports/new` (upload + optional Project), `/admin/imports/[jobId]`
(status + summary + readiness + links), `/admin/imports/[jobId]/review` (source meta, hierarchy,
unsupported blocks, warnings, "never publishes automatically"). All behind the Day 2 `requireAdmin`
shell; the upload server action re-authorizes at the service boundary (`requireAdminActor`).

## Known sample-specific results

- **MC36.tar.gz** (the chosen demo sample): validates in ~170 ms, 132 entries, ~12.7 MB
  uncompressed → **4 sections, 15 subsections, 67 units (10 reading / 12 video / 23 MCQ / 22
  unsupported `discussion`), 10 `/static` PDF references** + warnings. Course
  `MC36v1` / `UGA` / "Energy Policy and Flexible Technologies".
- **MC10_RESSKILL.tar.gz**: valid but has no `html` readings and no unsupported blocks.
- **MC03.tar.gz** (~40 MB): structurally complete; large — outside the lightweight demo.

## Known limitations / deferred beyond Day 8

- Reading fidelity is deliberately conservative: OLX readings that are PDF-only iframes become inert
  placeholders + recorded asset warnings; rich OLX HTML/asset import is deferred. (Safe > faithful.)
- One OLX `problem` → one MCQ question (single-select only). Multi-question / checkbox / other
  response types become placeholders.
- Static assets (PDFs/images) are detected but not imported or served to learners.
- Slugs for many same-titled units are generated by the existing helper; a pathological archive with
  > 50 identically-titled units in one type could fail safely (rollback) rather than importing.
- Synchronous local job runner only (no Redis/broker) — safe because of the size/entry caps.

## Local manual import (CLI)

Local/development-only; refuses to run under `NODE_ENV=production` and uses the same services as the
admin route (no second implementation):

```
npm run olx:import -- <path-to-archive.tar.gz> [projectId]
```

Acts as the first active admin (or `OLX_IMPORT_ADMIN_ID`). Prints the job id, status, counts and the
draft credential id (always created as a **draft** — publish via `/admin`). Does not affect the Day 4
`olx:smoke` script.
