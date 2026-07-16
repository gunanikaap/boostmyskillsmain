# Day 9 Migration Dry-Run Report

**Date:** 2026-07-16 · **Branch:** `day9-export-migration-redirects` · **Command:** `npm run migration:dry-run`

> **US-L-04 remains blocked/post-Day-10. Day 9 proves dry-run tooling and mapping design only.**

## 1. What this run is, and is not

It **is**: a deterministic, read-only tool that inspects the local reference data, derives what it can genuinely derive, and states precisely what is missing.

It is **not**: a migration, a rehearsal of a migration, or evidence that a migration is possible. No approved LMS/Credentials learner dataset was available for Day 9 validation; therefore no real learner migration was attempted.

### The single most important rule

**A count of `UNAVAILABLE` means no approved source data is available. It never means zero.** The tool emits `null` (rendered `UNAVAILABLE`) rather than `0` for every category with no source, because a `0` would be read as *"we looked and there are none"* — a factual claim that cannot be made about, say, enrolments when no relational dump exists at all. This distinction is enforced by tests.

## 2. Non-mutation guarantees — structural, not promised

| Guarantee | How it is enforced |
|---|---|
| No app-data mutation | `lib/migration/*` imports **no** `db/pool` and **no** `db/tx`. It has no way to reach the database. |
| No Clerk write | The module imports **no** Clerk client. |
| No email | The module imports **no** mail client. |
| No deletion | No `DELETE`/`TRUNCATE`/`DROP` appears in the module. |
| No secrets printed | The CLI runs a leak detector over the rendered report and **refuses to print** if a forbidden field appears. |
| No private learner records | None are readable — there is no learner source. |

These are asserted **structurally** by `tests/migration-dry-run.check.mts`, which reads the real import graph of `lib/migration/*.ts` and fails if anyone adds a pool/Clerk/mail import or a SQL write verb. A module that cannot reach a client cannot call it — this is stronger than mocking, and it cannot rot.

The only SQL the module exposes is `idempotencyLookupSql()`, a documented **SELECT** describing how a *future* migration would look up an already-migrated node. It is never executed here.

## 3. Determinism

Identical inputs produce **byte-identical** output. No clock, no randomness, no network: `Date`/`Math.random` are never used, and archives are read in sorted order. Tests assert two consecutive runs are byte-identical in both JSON and rendered form, and that no timestamp leaks into the report.

## 4. Source files inspected

Source root: `D:\boostmyskillsmain` (overridable via `MIGRATION_SOURCE_ROOT` — a path, never a secret).

| Path | Status | What it actually is |
|---|---|---|
| `olx_samples` | **FOUND** | 3 real OLX archives — the only real content source |
| `openedx_mongo_prod\openedx_mongo_prod.archive` | **FOUND** (3.14 GiB) | Mongo modulestore dump — **content only, NOT learner data**. Only `stat()`ed, never read |
| `openedx_mongo_prod\analysis_outputs\integrated` | **FOUND** | **7 prose `.md` files, ZERO data files** |
| `audit\03_system_audit` | **FOUND** | The real URL audit (21 `.md` files) |

### Source files MISSING — the whole of the learner side

None of the following exists anywhere:

- `edxapp: auth_user` (accounts + Open edX user ids)
- `edxapp: auth_userprofile` (display names)
- `edxapp: student_courseenrollment` (enrolments)
- `edxapp: completion` / `courseware_studentmodule` (progress)
- `edxapp: grades_persistentcoursegrade` (grades + pass status)
- `edxapp: certificates_generatedcertificate` (certificates + `verify_uuid`)
- `credentials: UserCredential` / `ProgramCertificate` (programme certificates)
- `auth_user.password` hasher distribution (**required for the Clerk decision**)
- `catalog: Program` / `ProgramCourseRun` (programme membership)

**The `UNAVAILABLE` verdict is derived, not hard-coded.** The tool scans `analysis_outputs/integrated` for machine-readable data (`.json/.csv/.jsonl/.bson/.xlsx/.sql/.tsv`) and finds none. A test proves that dropping an arbitrary data file is detected but **does not** unblock US-L-04; the file must first be reviewed as an approved LMS/Credentials learner dataset and mapped explicitly.

## 5. Records detected, mappable, unmappable

| Category | Source kind | Detected | Mappable | Unmappable |
|---|---|---:|---:|---:|
| learners | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| openedx_user_ids | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| clerk_identity_mapping | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| enrolments | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| progress_completion | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| grades_pass_status | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| certificates | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| certificate_verification_uuids | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| programme_mappings | unavailable | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| **course_content_mappings** | **real_source** | **3** | **3** | 0 |
| **raw_olx** | **real_source** | **3** | **3** | 0 |
| **public_course_urls** | **real_source** | **80** | **0** | 79 (+1 skipped) |
| **programme_uuid_urls** | **real_source** | **13** | UNAVAILABLE | UNAVAILABLE |
| certificate_urls | analysis_summary | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |
| static_assets_pdfs | analysis_summary | **UNAVAILABLE** | UNAVAILABLE | UNAVAILABLE |

## 6. Real course content — genuinely derived

Each archive was validated by the **Day 8 archive-safety gate** and parsed by the **Day 8 parser** — the same code the admin importer runs. These counts are *derived*, not quoted from a document.

| Archive | Full course key | Sections | Subsections | Units | Reading | Video | MCQ | Unsupported | /static | PDF | Matches a live audited URL? |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `MC03.tar.gz` | `course-v1:UNIGE+SC-MC03+2026-T2` | 3 | 9 | 76 | 6 | 18 | 52 | 0 | 6 | 6 | **NO** |
| `MC10_RESSKILL.tar.gz` | `course-v1:UPV+MC10_RESSKILL+2026_T2` | 6 | 15 | 90 | 0 | 31 | 59 | 0 | 0 | 0 | **YES** |
| `MC36.tar.gz` | `course-v1:UGA+MC36v1+2024_01` | 4 | 15 | 67 | 10 | 12 | 23 | 22 | 10 | 10 | **YES** |

*(MC36's figures independently reproduce the Day 8 demo numbers, which is a useful cross-check that the parser is behaving.)*

### Two findings worth the employer's attention

1. **`MC03.tar.gz` does not correspond to any of the 80 live course URLs.** Its key `course-v1:UNIGE+SC-MC03+2026-T2` is absent from the audited live set (the audit's UNIGE courses are `MC01_RESSKILL`, `MC10_SHERLOCK`, `MC2_RESSKILL`, and `UNIGE-UNICP+MC02_STREACS`). So the OLX sample includes a course that is **not currently published live** — either a future run or an unpublished course. Worth confirming before it is treated as migration scope.
2. **Coverage is a 3-of-86 sample.** The audit counts 80 live public courses and the Mongo dump reports 86 modulestore `active_versions`. **83 courses' OLX has never been exported** (blocker B9).

## 7. Duplicate / conflict handling

- **Course keys:** the full composite `course-v1:ORG+CODE+RUN` is unique per run; the bare `course` attribute is **not** (this was a real defect found and fixed during Day 9 — see §8).
- **Duplicate source ids:** a re-run upserts on the deterministic source id rather than inserting, so a repeated record updates in place.
- **Conflicting records:** with no relational source, no duplicate/conflict rate can be measured. This must be re-assessed against a real dump.

## 8. Deterministic source-ID strategy

```
<system>:<type>:<natural-key>

open_edx_olx:course:course-v1:UNIGE+SC-MC03+2026-T2
```

The natural key is the Open edX identifier that is already globally unique within its system — a **full course key**, an `auth_user.id`, or a `verify_uuid`. Never a positional index, never a hash of mutable display text, never anything derived from a clock. Two runs over the same input therefore agree.

This **reuses the convention Day 8 already established** (`content_nodes.metadata.source = { system: "open_edx_olx", course_id, … }`), so there is no second identity scheme and **no new column is needed** — the key lives in the existing `metadata` jsonb.

> **A real defect found and fixed during this work.** The first implementation used the OLX `<course course="…">` attribute as the source id, yielding `open_edx_olx:course:SC-MC03`. That is only the course *number*: it is **not unique across organisations or runs**, and it does not join to the audited course-about URLs. It now composes the full key from `org` + `course` + `url_name` and returns `null` when any part is missing (rather than inventing a key). Two of the three sample archives now cross-reference to real live URLs, which is exactly the check that exposed the bug.

## 9. Idempotency strategy

A real migration would look up an existing node by its stored source id:

```sql
SELECT id FROM content_nodes
 WHERE metadata -> 'source' ->> 'source_id' = $1
   AND deleted_at IS NULL
 LIMIT 1
```

**Prerequisite for a real run (NOT done in Day 9):** `metadata->'source'->>'source_id'` currently has **no unique index**. Before any real migration, add **one additive migration** creating a partial UNIQUE index on that expression (`WHERE deleted_at IS NULL`). Day 9 deliberately does **not** add it — no migration is being performed, and the index would be dead weight (and an unjustified schema change) until one is.

## 10. Transaction / checkpoint strategy for a future real migration

Follow the pattern Day 8 already proved (and that Codex accepted as D8-CX-003):

1. **One transaction per course/learner aggregate** — content, its audit row, and the job's terminal status commit **together or not at all**, so a committed record can never coexist with a job marked failed.
2. **Checkpoint per aggregate, not per run.** Record each completed aggregate's source id in the `admin_jobs.result` jsonb, so an interrupted migration resumes from the last committed aggregate rather than restarting.
3. **Post-commit work is best-effort and swallowed** — it must never flip an already-committed success (the Day 8 `afterCommit` rule).
4. **Idempotent upserts** keyed on the deterministic source id (§8–9), so a resumed or repeated run converges.
5. **Order:** users → enrolments → progress/grades → certificates, because each depends on the prior. Certificates must be **last** and must preserve `verify_uuid` exactly.

## 11. Rollback / fallback approach

- **Rollback unit:** per-aggregate transaction (above). A failed aggregate leaves no partial content.
- **Full rollback:** because every migrated node carries a deterministic `source_id`, a whole migration is reversible by selecting on `metadata->'source'->>'system'`. This should be rehearsed on a restored copy, never on Production.
- **Backup before the run** is a Scope §9 go-live requirement.
- **Old Open edX must remain READ-ONLY and available for an agreed period** after the DNS switch (a Scope Document requirement) — it is the only recovery source for anything the migration mis-maps, and the only place learner data currently exists.

## 12. Clerk prerequisites (blocker B2)

Nothing about identity migration is designable today:

1. No Clerk model or user-ID mapping logic exists in the repository snapshot.
2. The **password-hasher distribution is unknown** — this decides whether Clerk can import existing password hashes at all, or whether every learner must reset their password. That single fact changes the entire launch communication plan.
3. No `auth_user` export exists, so there is nothing to map.
4. Registration collected name, username, email, country, gender and ToS consent; which of these must survive into Clerk is undecided.

**No Clerk write of any kind was performed or attempted.**

## 13. Certificate UUID preservation requirements (blocker B3)

- The URL shape `/certificates/<uuid>` is **CONFIRMED** against a real issued certificate that stayed public after logout, and **this platform already serves that exact shape** — so preservation needs **no redirect**, only stable UUIDs.
- **`verify_uuid` must be preserved byte-for-byte.** Day 1's `certificates.verification_uuid` is a `uuid` column with a random default; a real migration must write the source value explicitly rather than generate a new one.
- **Three distinct id spaces must not be conflated:** `verify_uuid` ≠ `download_uuid` ≠ Credentials `UserCredential.uuid`. Open edX's `verify_uuid` is a 32-char lowercase hex `CharField(max_length=32)` — **not a hyphenated UUID string** — so a format decision is required before it can be written into a `uuid` column.
- **Zero UUID values are available**, so preservation cannot be tested against real data.

## 14. Old Open edX read-only fallback requirement

Required by the Scope Document at go-live: *"old Open edX kept as read-only/rollback support for an agreed period"*. Given that **100% of learner data still lives only there**, this is not merely prudent — until an approved export exists, the legacy system is the **sole** system of record for learners, enrolments, progress, grades and certificates.

## 15. Source-data request

See **`docs/ai-findings/day9_migration_source_data_request.md`** for the itemised, prioritised request.

## 16. Is US-L-04 still blocked?

**Yes.**

> **US-L-04 remains blocked/post-Day-10. Day 9 proves dry-run tooling and mapping design only.**

## 17. Tests

`tests/migration-dry-run.check.mts` — **140 checks**, wired into `npm run verify:all`:

- the command runs and renders;
- **structural** proof of no pool/Clerk/mail import and no SQL write verb;
- byte-identical output across runs; no timestamp; sorted archive order;
- all 15 categories present and correctly classified;
- every learner category: `unavailable`, `detected === null` (**not 0**), blockers present, required files named;
- the exact US-L-04 wording is emitted verbatim;
- real content is genuinely derived; full composite key ≠ bare course number; the sample is flagged partial;
- deterministic source ids (stable, system/type-scoped, `null` on a missing key);
- sensitive fields redacted; the leak detector is itself proven to detect a leak and to tolerate the legitimate "password-hasher" requirement;
- **malformed input fails safely**: an empty root, and a garbage `.tar.gz` that is rejected by the Day 8 safety gate rather than crashing or yielding a fabricated key;
- the `UNAVAILABLE` verdict is proven *derived* — injecting an arbitrary data file is detected but keeps US-L-04 blocked pending source review;
- the real reference data is unchanged after the run.
