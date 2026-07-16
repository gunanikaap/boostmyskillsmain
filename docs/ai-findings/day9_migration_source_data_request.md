# Day 9 — Migration Source Data Request

**Date:** 2026-07-16 · **Raised by:** Day 9 migration dry-run (`npm run migration:dry-run`)

> **US-L-04 remains blocked/post-Day-10. Day 9 proves dry-run tooling and mapping design only.**

## 1. Why this request exists

The migration tooling is built, deterministic and tested. It cannot produce a single learner-side number, because **no learner data exists in any material supplied so far**.

What we have: a 3.14 GiB Mongo dump that is **content only** (modulestore), 7 prose analysis documents containing **zero data files**, 3 of 86 courses' OLX, and a real URL audit.

What we do not have: **the entire learner side of the platform.**

Until the items in §2 arrive, the following cannot be built, tested, estimated or scheduled:

- learner account migration (and therefore the Clerk decision);
- enrolment, progress, grade and certificate migration;
- certificate URL preservation against real UUIDs;
- any credible migration duration, failure-rate or cut-over estimate.

## 2. Requested items — prioritised

### P0 — blocks US-L-04 entirely

| # | Item | Source | Why it is needed |
|---:|---|---|---|
| 1 | `auth_user` | `edxapp` relational DB | The learner accounts themselves. Nothing on the learner side can start without this. Needs `id`, `email`, `username`, `is_active`, `date_joined`. |
| 2 | **`auth_user.password` hasher distribution** | `edxapp` | **Aggregate only — we do NOT want the hashes.** A count per algorithm (e.g. `pbkdf2_sha256`: N) is enough. This single fact decides whether Clerk can import existing passwords or whether **every learner must reset their password** — which changes the entire launch communication plan. |
| 3 | `certificates_generatedcertificate` | `edxapp` | Issued certificates **and `verify_uuid`**. Every existing public verification URL depends on preserving these exactly. |
| 4 | `student_courseenrollment` | `edxapp` | Enrolments. Without it no learner has access to anything post-migration. |
| 5 | An approved **Clerk migration decision** | Employer / architecture | Import-with-hashes vs. forced reset; which profile fields survive; whether Open edX user ids are retained as external ids. |

### P1 — blocks correctness of a migration that does run

| # | Item | Source | Why it is needed |
|---:|---|---|---|
| 6 | `auth_userprofile` | `edxapp` | Display names — printed on certificates. A wrong name on a certificate is a visible, personal error. |
| 7 | `grades_persistentcoursegrade` | `edxapp` | Grades + pass status. Day 5 certificate eligibility depends on a pass mark. |
| 8 | `completion` / `courseware_studentmodule` | `edxapp` | Progress. Without it every migrated learner restarts every course from zero. |
| 9 | Per-course `GRADE_CUTOFFS` | `edxapp` / course policy | Unconfirmed. Decides who counts as passed. |
| 10 | `UserCredential`, `ProgramCertificate` | `credentials` DB | Programme certificates. `credentials.boostmyskills.eu` 404s anonymously, so nothing is known beyond field names. |
| 11 | `catalog: Program` + `ProgramCourseRun` | `catalog`/`credentials` | Which credentials belong to which programme. The 13 programme UUIDs came from the **URL audit**, not from data — the membership mapping itself is unknown. |

### P2 — blocks completeness

| # | Item | Source | Why it is needed |
|---:|---|---|---|
| 12 | **Full OLX export for all 86 courses** | Studio export | Only **3 of 86** are available (blocker B9). |
| 13 | Extracted GridFS assets (`fs.files` / `fs.chunks`) | Mongo dump | ~3.1 GB of course assets, currently unextracted. **Filenames may incidentally contain personal names and must be reviewed before republication.** |
| 14 | Legacy-course → Micro-Credential **mapping decision** | Employer / content team | **Blocks all 80 course URL redirects** (blocker B4). No amount of tooling can substitute for this decision. |
| 15 | Analytics / Search Console export | Marketing | Answers "were the 13 programme UUID URLs shared externally?" (blocker B5). Currently unanswerable. |
| 16 | Decision on `course-v1:Tesst+T101+1999_T1` | Employer | The test/dummy course (blocker B6). |
| 17 | Decision on `/honor` | Employer | Live (200) but missing from the Scope §9 preserve list (blocker B7). |
| 18 | Decision on `/terms-and-conditions` | Employer | 404 on legacy — a new alias, not a preserved URL (blocker B8). |
| 19 | Confirmation of `MC03.tar.gz` scope | Employer | Its key `course-v1:UNIGE+SC-MC03+2026-T2` matches **none** of the 80 live courses. Is it in scope? |
| 20 | Production settings / Tutor config / feature flags | Ops | Confirms the code snapshot matches deployed Production. |

## 3. Format requested

- **Preferred:** newline-delimited JSON or CSV per table, one file per table, UTF-8.
- **Acceptable:** a `pg_dump`/`mysqldump` of the listed tables only.
- **Placement:** any local directory; point the tool at it with `MIGRATION_SOURCE_ROOT`, or drop the files under `openedx_mongo_prod/analysis_outputs/integrated/`. The dry-run **automatically detects** machine-readable data there and stops reporting the learner categories as unavailable — no code change is required.

## 4. Data-protection constraints — please read before exporting

This is real learner personal data. The request is deliberately narrow:

1. **Do NOT send password hashes.** Item 2 asks for an **aggregate count per algorithm**, nothing more.
2. **Minimise fields.** Only the columns listed are needed. Please do not attach whole-database dumps "for convenience".
3. **Pseudonymise where it still answers the question.** For counting, mapping and dry-run validation, a stable surrogate id per learner is sufficient; real emails/names are only needed for the actual cut-over run.
4. **Transfer securely** through an approved channel. Do not email extracts, and do not place them in this repository — the repo currently contains **zero** learner data and should stay that way until the cut-over.
5. **Agree a retention/deletion date** for any local copy up front.
6. **GridFS filenames may contain personal names** (item 13) and need review before republication.

## 5. What happens when the data arrives

1. Point the dry-run at it (`MIGRATION_SOURCE_ROOT`) and re-run — the report will begin producing **real** counts for the newly-available categories and will stop reporting them as unavailable.
2. Add the one additive migration creating the partial UNIQUE index on `metadata->'source'->>'source_id'` (documented in the dry-run report §9; deliberately not added in Day 9).
3. Resolve the `verify_uuid` format question: Open edX stores a **32-char lowercase hex** string, while `certificates.verification_uuid` is a Postgres `uuid` column. A conversion decision is required before any certificate is written.
4. Build the mappers for the now-real categories against the actual shapes; extend the tests.
5. Rehearse a full run **on a restored copy**, never on Production, and measure the rollback.

## 6. Explicit statement of current position

- **No learner record has been migrated.** None exists to migrate.
- **No Clerk write, no email, no UAT or Production access** occurred at any point in Day 9.
- Every learner-side count in the dry-run report is `UNAVAILABLE` — **not `0`** — because no approved LMS/Credentials learner dataset is available.

> **US-L-04 remains blocked/post-Day-10. Day 9 proves dry-run tooling and mapping design only.**
