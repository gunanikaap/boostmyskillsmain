# Day 9 — OLX Export / Re-Import Verification Report

**Date:** 2026-07-16 · **Method:** Day 8 importer re-import (the preferred option, not the parser-only fallback) · **Database:** local dev (`bms-local-db`, port 5433)

> **Day 9 proves local OLX export/re-import mechanism only. Full UAT-to-PROD promotion requires UAT export, PROD import, and verification after environment access is available.**

## 1. What was verified

The **preferred** verification path in the brief was achievable, so the parser-only fallback was **not** needed:

1. A supported local Micro Credential was **exported** to OLX.
2. The archive was **re-imported through the real Day 8 importer** (`runOlxImport`) as a separate draft.
3. The re-imported copy was **compared field by field** against the original.
4. The imported copy was confirmed **learner-hidden**.
5. The raw archive was confirmed **private**.

Evidence: `tests/integration/olx-export.itest.mts` — **90 checks, all passing** (`npm run itest:olx-export`). This runs in `npm run verify:all`, so the round trip is re-proved on every full run rather than being a one-off demo.

## 2. Fixture policy — no seed pollution

The round trip uses **isolated fixtures**, not seed data: every node, user, job and file is created under a random `uuid` tag and removed in a `finally` block. Stored archives are deleted **through the storage provider**, not merely by deleting the `files` row (the Day 8 re-review's D8-RR-004 point).

Teardown steps are individually best-effort, so a mid-test failure cannot strand fixture rows. (This was added after an early run's teardown bug left four orphan test users in the dev database; they were identified and removed, and the database was verified clean — 2 seeded users, 4 seeded credentials, 0 leftovers.)

## 3. The credential exported

An isolated fixture credential (`Day9 Export Course <tag>`, code `MCX9`) with one Section, one Subsection, and three units — one reading, one YouTube video, one single-select MCQ. Chosen so that every supported unit type is exercised in one round trip.

A real seeded credential was **also** exported through the CLI as a live demo:

```
npm run olx:export -- advanced-design-of-sustainable-cities

status     : succeeded
course key : course-v1:UniversidadedeCoimbra+MC01+export
archive    : olx-export-advanced-design-of-sustainable-cities.tar.gz (1817 bytes)
sha256     : 8847875f4a861309ba0ff74648bce18491afa20809db7e033c3fa35e4fb31169
file id    : 117f3434-405f-4d45-a095-edb2c8628a4d  (PRIVATE — no public URL)
self-check : archive accepted=true parse accepted=true
structure  : 5 section(s), 1 subsection(s), 4 unit(s)
units      : 1 reading, 1 video, 1 mcq, 1 placeholder
  [warn] mc01-u3: Only the first of 2 questions was exported; OLX single-select problems carry one question.
  [warn] mc01-u4-hidden: The reading had no exportable content.
```

Both warnings are **correct and real**: that seeded credential genuinely has a two-question MCQ and a reading with no body. The export reported them rather than silently degrading.

## 4. Comparison — original vs re-imported

| Field | Result |
|---|---|
| Title | **preserved** (`Export Section`, `Export Subsection`, unit titles) |
| Code / slug | Course identity preserved via the course key; the re-imported draft gets its **own** slug (correct — it is a separate draft, and slugs are unique per node type) |
| Section count | **1 → 1** |
| Subsection count | **1 → 1** |
| Unit count | **3 → 3** |
| Order | **preserved** — `["Export Reading", "Export Video", "Export MCQ"]` |
| Unit types | **preserved** — 1 reading, 1 video, 1 mcq |
| Reading payload | **preserved** — body text survives |
| Video payload | **preserved** — `youtube_id` = `dQw4w9WgXcQ` |
| MCQ payload | **preserved** — prompt, both options, and the **correct answer still points at the right option text** |
| Placeholder count | **0** for supported content; the importer reported `unsupportedUnits: 0` |
| Warnings | Structured, and identified by **slug** — no internal uuid |

The MCQ answer-key check is the one that matters most: it asserts that after `export → re-import`, the option flagged `correct_option_ids` still resolves to the option whose text is `"Right one"`. An off-by-one in option ids would silently invert an assessment; this pins it.

## 5. Learner-hidden confirmation

- The re-imported credential is **`draft` + `hidden`**.
- It is **not effectively visible**: an independent recursive ancestor-visibility query (the same rule as `VISIBLE_CTE`) returns **0 rows** for it.
- It is therefore invisible to `/courses`, `/programs`, and the sitemap.
- It can only become live through the **Day 6 publish flow**.

## 6. Raw archive privacy confirmation

- The **export** archive: `storage_key` under `private/`, `public_url` **null**, `files.metadata.visibility = "private"`, `direction = "export"`.
- The **re-imported** raw archive (stored by Day 8): also `private/` with `public_url` **null**.
- Both are under the `olx_archive` file class, whose policy is `private`.
- No learner route can reach either; `/local-storage` is robots-disallowed and absent from the sitemap.

## 7. Archive content assertions (against raw decompressed bytes)

The archive **contains** the course content, and **does not contain**: any learner email, the admin's id, the learner's id, the credential uuid, any unit uuid, any database connection string, any storage credential (`B2_`/`AWS_`/`SECRET`/`ACCESS_KEY`), the word `password`, or any learner table name (`enrollments`/`progress_records`/`assessment_attempts`/`certificates`).

Every entry is under `course/`; none is absolute, contains `..`, contains a backslash, or embeds a database uuid.

## 8. The export self-check

Before an archive is stored, `runOlxExport` re-validates it through the **real Day 8 gate** (`validateArchiveBytes`) and the **real Day 8 parser** (`parseOlxToPlan`). An export this platform's own importer would reject never reaches storage, and the export cannot drift from the importer without a job failing loudly. Both `archiveAccepted` and `parseAccepted` are recorded on every job summary.

## 9. D9-FIX-001 — prior-day XML entity compatibility fix

Codex reproduced the disclosed Day 8 parser defect during final review: XML entities in user-visible OLX text imported as literal `&amp;`, `&lt;`, and `&gt;` strings.

**Fix applied:** `lib/olx/import/courseParser.ts` now decodes one XML-entity pass for user-visible text and attribute values after tag stripping. It does **not** enable DTD processing, external entities, or repeated/double decoding. `&amp;lt;script&amp;gt;` remains the literal text `&lt;script&gt;` after one pass.

**Regression coverage:** `tests/olx-course-parser.check.mts` now asserts entity decoding for course, chapter, subsection, problem title, MCQ prompt, MCQ options, and one-pass-only behavior. `tests/olx-export.check.mts` now asserts the export → Day 8 parser round trip preserves `Pick B & <C>` semantically rather than pinning the defective literal entity strings.

**Result:** Day 9 export/re-import no longer overstates semantic preservation for text requiring XML escaping.

## 10. Known limitations of this verification

1. **Scale:** one fixture credential (3 units) + one seeded credential (4 units). Not an 80-course export.
2. **Local only:** one database, one storage provider (`local`). The S3/B2 seam was not exercised.
3. **`/static` assets and PDFs are not exported**, so asset round-tripping is unverified (nothing to verify).
4. **Multi-question MCQs are truncated to the first question** by design — a round trip of such a unit is 1-question-faithful, not 2-question-faithful. The warning says so.
5. **Not transactional across storage + database** (see `day9_olx_export_notes.md` §14.5).
6. **No UAT/PROD anything.** No UAT export, no PROD import, no promotion, no environment access.

## 11. Explicit statement

> **Day 9 proves local OLX export/re-import mechanism only. Full UAT-to-PROD promotion requires UAT export, PROD import, and verification after environment access is available.**
