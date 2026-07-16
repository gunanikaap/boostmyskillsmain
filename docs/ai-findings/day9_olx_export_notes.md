# Day 9 — OLX Export Notes

**Date:** 2026-07-16 · **Command:** `npm run olx:export -- <credential-id-or-slug> [--dry-run]`

## 1. Scope

A **narrow** OLX export for Micro Credentials represented by the current simple content model. It is explicitly **not** full Open edX compatibility, not an XBlock runtime, and not a byte-for-byte round trip.

The design target is different and much more useful: **an export this platform's own Day 8 importer accepts**, which is what makes the Phase 5 round-trip verification possible.

## 2. Format: `.tar.gz`, not `.zip`

The brief suggests a ZIP with "safe normalized ZIP paths". Day 9 emits **`.tar.gz`** instead, deliberately:

- The **Day 8 importer accepts only `.tar.gz`/`.tgz`**. A ZIP export could not be re-imported, which would make Phase 5 impossible and leave the export unverifiable.
- Every path-safety rule the brief asks for is applied to **tar entries** instead (§8).
- No new dependency: `node:zlib` only.

## 3. Supported content

| Source | OLX output |
|---|---|
| Micro Credential | `course` package (`course/course.xml` + `course/course/<run>.xml`) |
| Section | `chapter` |
| Subsection | `sequential` |
| Unit | **one `vertical` containing exactly one block** |
| Reading unit | `html` block (`.xml` wrapper + `.html` body) |
| Video unit (YouTube) | `video` block (`youtube_id_1_0`) |
| MCQ unit (single-select) | `problem` block (`multiplechoiceresponse` + `choicegroup`) |

**Why one vertical per unit:** the Day 8 importer maps each *block* inside a vertical to one unit. A vertical holding two blocks would re-import as two units. One-block-per-vertical is what makes the round trip 1:1.

## 4. Unsupported content → inert placeholder + warning

Never silently dropped. Each becomes an inert `html` placeholder naming the problem, plus a structured warning on the job summary.

| Case | Warning kind |
|---|---|
| Unknown/unsupported `unit_type` (e.g. an imported `discussion` placeholder) | `unknown_unit_type` |
| Reading with no content after sanitisation | `empty_reading` |
| Video with no YouTube reference | `video_missing_ref` |
| MCQ with no exportable question | `invalid_payload` |
| MCQ question without exactly one correct option | `mcq_no_correct_answer` |
| **MCQ unit with more than one question** | `mcq_multi_question_truncated` |

### The multi-question MCQ decision

Only the **first** question is exported. This is a real limitation and it is loud, not silent.

An OLX `<problem>` holding several `multiplechoiceresponse` blocks would be re-read by the Day 8 parser as **one** question with **every** choice merged together — silently wrong, and wrong in a way that corrupts an assessment's answer key. Truncating with a warning is honest; merging would produce plausible garbage. A test asserts the exported problem carries only the first question's two choices, never all four.

## 5. Archive structure

```
course/course.xml                  <course org="…" course="…" url_name="…" />
course/course/<run>.xml            <course display_name="…"><chapter url_name="…"/>…</course>
course/chapter/<section>.xml       <chapter display_name="…"><sequential url_name="…"/></chapter>
course/sequential/<subsection>.xml <sequential display_name="…"><vertical url_name="…"/></sequential>
course/vertical/<unit>_v.xml       <vertical display_name="…"><html|video|problem url_name="…"/></vertical>
course/html/<unit>.xml + .html     reading / placeholder
course/video/<unit>.xml            video
course/problem/<unit>.xml          MCQ
```

`url_name` tokens derive from **slugs** (`[a-z0-9_-]` only, capped, de-duplicated with an index suffix), never from a database uuid.

## 6. Course identity — preserved across a round trip

A credential imported by Day 8 carries its original Open edX identity in `metadata.source` (`course_id`, `course_org`, `course_run`). **Re-exporting reuses it**, so `import → export` keeps the course's real key (e.g. `course-v1:UGA+MC36v1+2024_01`) instead of inventing a new one. A natively-authored credential derives a stable identity from its own `organisation`/`code`/`slug` with a fixed `export` run.

## 7. Privacy guarantees — what is NEVER in the archive

Learners, enrolments, progress, assessment attempts, grades, certificates, email addresses, any user data, secrets, storage credentials, and raw DB dumps.

This is **structural**, not a filter: `loadExportableCredential()` selects from `content_nodes`/`content_links` only. There is **no join** to `users`, `enrollments`, `progress_records`, `assessment_attempts` or `certificates` anywhere in the export path — learner data has no route into the archive.

Integration tests decompress the archive and assert against the **raw bytes** that it contains no learner email, no admin id, no learner id, no credential uuid, no unit uuid, no connection string, no storage credential, no `password`, and no learner-table name — while still containing the course content.

**Internal ids:** no database uuid appears in any path or any document. Identity is carried by slugs and the source-derived course key, per the brief's "prefer stable source IDs/slugs".

## 8. Security controls

| Control | Where |
|---|---|
| **Admin-only** | `requireAdminActor()` first in `runOlxExport` and `buildOlxExportPreview`; authorization decided by `users.role` in the DB, never by client input |
| **No enumeration** | The job is created only *after* authorization; a denied caller leaves no row |
| **`not_found` vs `forbidden`** | A learner gets `forbidden` regardless of whether the credential exists |
| **Safe XML** | Every attribute/text value escaped; XML-illegal codepoints stripped; attribute names asserted. Injection tests cover `" onload="` and `</label><script>` |
| **Re-sanitised on the way out** | Reading HTML passes `sanitizeReadingHtml` **again** at export. An export is a distribution boundary; content stored before a sanitiser change must not escape through it |
| **Safe archive paths** | Enforced at *write* time (§8a) |
| **Private storage** | `olx_archive` file class (policy `private`); server-chosen key; no public URL |
| **Self-check** | The archive is re-validated through the **real Day 8 gate + parser** before storage |
| **SQL injection** | Parameterised throughout; a `'; DROP TABLE …` slug is safely `not_found` (asserted) |

### 8a. Archive path rules — unsafe output is impossible, not merely unused

`tests/helpers/targz.mts` (Day 8) exists to build *hostile* archives for testing. Production export uses its **own** strict writer (`lib/olx/export/tarArchive.ts`) which rejects, at write time:

absolute paths · `..`/`.` segments · empty segments · backslashes · drive letters · NTFS ADS `:` · control characters (checked by **codepoint**, never a literal regex range) · leading/trailing space · trailing dot · Windows reserved names (CON/NUL/COM#/LPT#) · over-long names · **case-insensitive duplicates**.

Only **regular file (`0`) and directory (`5`)** typeflags are ever emitted — symlink/hardlink/device/FIFO entries are structurally impossible (`linkname` is always empty). Tests assert the emitted typeflags.

## 9. Determinism

`mtime`, `uid`, `gid`, `uname`, `gname` are fixed constants and entries are sorted by path, so **the same content produces a byte-identical archive**. Asserted both purely and against the real database (two exports of the same credential are byte-identical). No clock, no randomness.

## 10. Storage behaviour

- Stored via the existing adapter under the existing **`olx_archive`** file class — **no new file class**, because that class is already `private`, already accepts `application/gzip`, and already has a 500 MB ceiling.
- Server-chosen filename `olx-export-<slug>.tar.gz`; the storage key is `private/olx_archive/<uuid>-<name>`.
- `files.metadata` records `export_job_id`, `exported_by`, `credential_slug`, `checksum_sha256`, `provider`, `visibility: private`, `direction: export`.
- **No public URL, and no learner route can reach it.** `/local-storage/[...key]` is disallowed in robots and excluded from the sitemap.

## 11. admin_jobs behaviour

- Existing table, **new `job_type = 'olx_export'`** — **no new table, no new column**. The summary lives in `result` (jsonb).
- `running` → `succeeded` | `failed`, with `started_at`/`finished_at`.
- The distinct `job_type` means Day 8's import queries (all filtered on `olx_import`) **cannot see export rows** — asserted by test, so the Day 8 admin screens are unaffected.

## 12. Audit behaviour

`olx_export_succeeded` / `olx_export_failed` on `entity_type = 'credential'`, recording actor, job id, course key and counts. The `AuditAction` union was extended **additively**; no Day 8 action was changed.

Following the Day 8 rule, the post-success audit write is **best-effort**: a failure there must never flip an already-committed succeeded job or delete a stored archive. (Export is not a single transaction because the archive lives in object storage, not the database — see §14.)

## 13. Draft export

A **draft** credential **may** be exported (admin/UAT readiness). It is safe: admin-only, private archive, no learner route. The summary records `publicationStatus`/`visibility` honestly so a reviewer can see what was exported. A test proves a draft export's archive is still private.

## 14. Known limitations

1. **Multi-question MCQ → first question only** (§4).
2. **`/static` assets and PDFs are not exported.** Reading bodies keep their sanitised text; referenced assets are not bundled.
3. **No `about/`, `policies/`, `assets/` or `grading_policy.json`.** The current model has no equivalent, and inventing one would be fabrication.
4. **Attempt limit and pass mark are not exported.** OLX has no faithful place for them in this narrow subset; they stay in `metadata.certificate` / `metadata.mcq` on this platform.
5. **Not transactional across storage + database.** The archive is written to object storage before the job is finalised. A crash between them can leave a stored object with a `running` job — the same shape as the Day 8 follow-up **D8-RR-003**. No content is created and nothing is exposed; the object is private and orphaned.
6. **D9-FIX-001:** Codex reproduced and fixed the pre-existing Day 8 XML entity parser defect. Prompt/option text containing `&`/`<`/`>` now round-trips semantically, with one-pass XML entity decoding and no DTD/ENTITY support. See `day9_olx_export_reimport_report.md`.
7. **Placeholders are lossy by design.** An unsupported unit exports as a note, not as its original block. (The Day 8 importer keeps the original archive privately as the recovery source; Day 9 export has no such source for natively-authored content.)

## 15. Tests

| Suite | Checks | Command |
|---|---:|---|
| `tests/olx-export.check.mts` | **100** (pure) | `npm run test:olx-export` |
| `tests/integration/olx-export.itest.mts` | **90** (real DB + storage + round trip) | `npm run itest:olx-export` |

Both are wired into `npm run verify:all`. Coverage: anonymous denied · learner denied · admin allowed · malformed actor denied · credential not found · injection-shaped id safe · private storage · files metadata · admin_jobs status/summary/type isolation · audit record · archive path safety · absence of learner data (raw bytes) · absence of secrets · supported structure · reading/video/MCQ export · unsupported placeholder + warning · deterministic manifest · empty credential · draft stays private · full re-import round trip.

## 16. Future UAT/PROD promotion steps (NOT performed)

1. Export the credential from **UAT** with this CLI (or the service behind an admin action).
2. Transfer the private archive through an approved channel — it must never become public.
3. Import into **PROD** with the Day 8 importer; it lands **draft + hidden**.
4. Review the imported draft and its warnings in the Day 8 review queue.
5. Publish through the **Day 6 flow** only.
6. Verify structure, order and unit payloads against the UAT source.

**None of this happened in Day 9.** Day 9 has no UAT or Production access, and performed no promotion.

> **Day 9 proves local OLX export/re-import mechanism only. Full UAT-to-PROD promotion requires UAT export, PROD import, and verification after environment access is available.**
