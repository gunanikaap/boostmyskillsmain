# Day 8 — Remediation after Codex NO-GO

_Focused remediation of the blocking Codex findings. The original Day 8 implementation
(OLX import, parser mapping, private storage, admin review, learner isolation) is preserved;
only the exact findings are fixed, with new adversarial/regression coverage._

## Codex verdict (original)
**NO-GO** — see `docs/ai-findings/day8_codex_review.md` (preserved unchanged).

- Reviewed commit: `c27c2c433b34903e25fd65f4464893e2daf739dc` (branch `day8-olx-safe-import-review`).
- Day 7 reviewed base: `125dab899e864077bf86fc16e6affd9cc21c402d`.
- The original `day8-olx-safe-import-review` annotated tag remains at `c27c2c4` and was **not** moved.

Blocking: **D8-CX-001** (admin upload can't accept MC36 / the advertised limit) and **D8-CX-002**
(tar validator accepts malformed/Windows-ambiguous/colliding paths). Also fixed: **D8-CX-003**
(post-transaction failure could orphan a draft). Documentation-only: **D8-CX-004**.

---

## D8-CX-001 — Admin upload capacity (HIGH)

**Root cause.** The admin upload is a Next.js **Server Action** form. `next.config.mjs` set no
`experimental.serverActions.bodySizeLimit`, so the framework default of **1 MB** applied. MC36 is
**11,362,802 bytes** and Day 8 advertises a 100 MB compressed cap, so the browser upload would be
rejected by the framework before reaching `performOlxImport` / `validateArchiveBytes`.

**Upload approach selected: Approach A (retain the Server Action).** Smallest change; the Server
Action + `requireAdmin` + service re-auth are already correct — only the framework limit was missing.

**Framework / body-size configuration.**
- New single source of truth `lib/olx/import/uploadBodyLimit.mjs` (plain ESM so **both**
  `next.config.mjs`, which cannot import TypeScript, and the TS app/tests import it).
- `next.config.mjs` sets `experimental.serverActions.bodySizeLimit = serverActionBodyLimitString()`.
- **Body limit = application compressed cap + bounded multipart overhead** =
  `resolveMaxCompressedBytes()` (`OLX_MAX_COMPRESSED_BYTES`, default **100 MB**) **+ 16 MB** →
  default **"116mb"**. The overhead is fixed and bounded (≤ 32 MB), covering multipart boundaries +
  headers + the `projectId` field.
- **Application cap still enforced:** `validateArchiveBytes` rejects anything over
  `OLX_MAX_COMPRESSED_BYTES` (`compressed_too_large`). The framework limit only governs what crosses
  the wire; over-cap uploads are rejected by the application immediately after.
- **Invalid config falls back safely:** `readPositiveIntEnv` ignores non-positive/non-integer/blank
  values and returns the default (tested).
- **No drift:** `lib/olx/import/limits.ts` now imports `resolveMaxCompressedBytes` /
  `DEFAULT_MAX_COMPRESSED_BYTES` from the same `.mjs`, so the validator cap and the framework limit
  are the same source. The upload page (`app/admin/imports/new/page.tsx`) already renders
  `Math.round(cap / MB)` MB, so the **UI advertises the enforced cap** (100 MB), not a hardcoded value.

**Multipart-overhead decision.** Fixed **16 MB** (bounded), added on top of the compressed cap. This
comfortably exceeds real multipart overhead for a single file + one text field without being unbounded.

**Authorization unchanged.** `requireAdmin()` runs first in the action; `runOlxImport` re-authorizes
via `requireAdminActor`. Anonymous/learner uploads are denied server-side (verified over HTTP below).

### Real MC36 admin HTTP upload evidence (Phase 6)
Driven through the **actual admin Server Action over HTTP** (no direct service call):
`tests/http/olx-upload.http.mts` fetches the rendered form, extracts the Next Server Action reference
(`$ACTION_ID_…`), and POSTs a real `multipart/form-data` body.

- **App command:** `npx next dev -p 3111` (NODE_ENV=development so local auth is active; the
  `bodySizeLimit` config applies in dev and prod alike). Reads `.env.local` (DB on port 5433).
- **Request command:** Node `fetch` + `FormData` POST to `/admin/imports/new` with the admin
  `bms_local_user` cookie, the `$ACTION_ID_…` field, `projectId=""`, and the MC36 file
  (`application/gzip`).
- **Results (all 14 HTTP checks PASSED):**
  - MC36 is 11,362,802 bytes (> 1 MB).
  - Admin MC36 upload → **HTTP 303** (NOT 413) → redirect `Location:
    /admin/imports/<jobId>` — the 11 MB body crossed the framework boundary.
  - Job **succeeded**; counts **4 sections / 15 subsections / 67 units (10 reading, 12 video, 23 MCQ,
    22 unsupported), 10 PDF/static refs** — identical to the original.
  - Imported credential **draft + hidden**; raw archive **private** (`public_url = null`, key
    `private/olx_archive/<uuid>-olx-archive.tar.gz`).
  - **Anonymous** upload → 303 `/forbidden`; **learner** upload → 303 `/forbidden`; neither created a
    job.
  - A **malformed** (symlink) archive POSTed the same way → routed to a job page, job **rejected**,
    no content.
  - All created jobs/credentials/files/users cleaned up; storage blobs removed; DB left with 0 OLX
    artifacts.

Reproduce: start `npx next dev -p 3111`, then
`BASE_URL=http://localhost:3111 npm run test:olx-http`.

---

## D8-CX-002 — Strict tar & Windows-path validation (HIGH)

**Root cause.** The custom tar parser: did not verify header **checksums**; used
`parseInt(field, 8)` which **partially parses** invalid octal; had a too-permissive body-fit check
(`offset + size > tar.length + 511`) that accepted **truncated** bodies; **stopped at the first zero
block** and ignored **trailing data**; ignored unsupported **PAX `size`** overrides; and lacked
Windows semantics (**NTFS ADS `:`**, **reserved device names**, **trailing dot/space**) and a
**destination-collision** registry.

**Decision: harden the existing custom parser** (no dependency added). The parser is small and the
in-memory, reject-before-extract design is already the safest posture; a library would still need all
the explicit path/type/size/collision checks layered on top. Reworked in `lib/olx/import/archiveSafety.ts`:

- **Checksum validation** — every header (regular, dir, PAX `x`/`g`, GNU `L`/`K`) is checksum-verified
  (checksum field treated as spaces; unsigned or legacy-signed accepted). A mismatch → `malformed_tar`,
  parsing stops.
- **Strict numeric fields** — `parseOctalStrict` accepts only octal digits with NUL/space padding;
  rejects non-octal, partial values, trailing garbage, negatives, and values beyond
  `Number.MAX_SAFE_INTEGER`. **GNU base-256** numerics (high bit) are rejected as unsupported.
- **Truncation / padding** — the full padded body must fit inside the decompressed buffer
  (`offset + ceil(size/512)*512 <= tar.length`); truncated headers/bodies/padding → `malformed_tar`.
- **End marker / trailing data** — a zero-block EOF is **required**, and **every byte after it must be
  zero**. This rejects non-zero trailing data and a **hidden second tar payload** smuggled via a
  concatenated gzip member (Node's `gunzipSync` concatenates members — verified).
- **NTFS ADS** — any **colon** anywhere in a path is rejected (`file.txt:stream`, `name::$DATA`), which
  also subsumes drive/scheme prefixes.
- **Reserved names** — `CON, PRN, AUX, NUL, CLOCK$, COM1–9, LPT1–9` rejected case-insensitively on each
  segment's base name (so `NUL`, `NUL.xml`, `COM1.txt`, `lpt9.tar` all fail), on every segment.
- **Trailing dot/space** — any segment ending in `.` or space is rejected (Windows strips these,
  creating collisions).
- **Collision registry** — a canonical (NFC + case-folded) destination registry rejects exact/normalised
  duplicates, case-fold duplicates, file/file, file/directory, directory/file, and a file used as the
  parent of another path — applied to the effective path after PAX/GNU overrides.
- **PAX / GNU** — PAX records are length-prefix parsed strictly; only `path` overrides are honoured;
  `size`/`linkpath` overrides are **rejected** as unsupported; informational keys (mtime/…) are ignored.
  GNU long names/links are handled and re-validated. MC36's **147 PAX `mtime` headers** pass unchanged.
- **Validate-before-extract preserved** — the whole archive is validated in memory first; extraction
  (`extractToTempDir`) uses the exact validated entry list, re-checks containment, and now writes with
  `flag: "wx"` so no destination can be overwritten; temp dir is cleaned in `finally`.

**New adversarial tests** — `tests/olx-archive-hardening.check.mts` (**43 checks**), all built by direct
byte assembly in `tests/helpers/targz.mts` (which never imports the production validator) and run
through the real `validateArchiveBytes`. Covers every Codex section-14 case: ADS, reserved names,
trailing dot/space, exact/normalised/case duplicates, file/dir collisions, parent-is-file, invalid
checksum (incl. on a PAX header), non-octal/partial/base-256/overflow size, truncated header/body/PAX/GNU,
non-zero trailing data, second tar after EOF, concatenated-gzip hidden payload, PAX `size`/`linkpath`
rejection, PAX/GNU path overrides to ADS/reserved/traversal/collision, and unsupported entry types.
**MC36 and the minimal fixture still validate.** The original 42 archive-safety checks remain green.

---

## D8-CX-003 — Transaction / job consistency (MEDIUM)

**Root cause.** `mapOlxCourseToDraftCredential` committed the draft tree, then readiness snapshot +
`finishJob("succeeded")` ran **after** the commit. A throw there hit the catch, marking the job failed
with `credentialId: null` while the committed draft still existed.

**New lifecycle.** Readiness snapshot **and** `finishJob("succeeded", …, tx)` now run **inside the same
transaction** as content creation and the audit row, all through the transaction client. So on success,
`content + audit + readiness snapshot + job(status=succeeded, output_node_id) + summary` commit
**atomically or not at all**. `runOlxImport` no longer performs any post-commit DB write that could flip
a committed success; a new **best-effort `afterCommit` hook** models post-commit non-critical work and
its failure is swallowed (never changes the committed job). On any in-transaction failure the whole tree
rolls back, the job is marked failed on a fresh connection (there is no content to hide), and
`output_node_id` stays null.

**Failure-injection results** — `tests/integration/olx-import-consistency.itest.mts` (**19 checks**):
- In-tx failure (invalid unit mid-tree) → threw, **full rollback**, 0 content nodes, job not succeeded,
  no `output_node_id`.
- Successful import → job succeeded, `result.outputNodeId` = credential, readiness recorded, credential
  metadata references the job id, review resolves the output — all consistent.
- **Post-commit non-critical failure** (throwing `afterCommit`) → job **stays succeeded**,
  `output_node_id` populated, committed draft intact.
- Rejected import → no content, no `output_node_id`.

---

## D8-CX-004 — Governing plan docs outside the app repo (LOW, documentation)

The governing plan/risk/demo documents are **intentionally external project context**, versioned at
`D:\boostmyskillsmain\docs`:
- `D:\boostmyskillsmain\docs\IMPLEMENTATION_PLAN_10_DAYS.md`
- `D:\boostmyskillsmain\docs\OPEN_DECISIONS_AND_RISKS.md`
- `D:\boostmyskillsmain\docs\DAILY_DEMO_CHECKLIST.md`
- `D:\boostmyskillsmain\docs\SCOPE_TO_STORIES_TRACEABILITY.md`

Per the remediation instruction, large unrelated document trees were **not** copied into the application
repository. The application repo's own review/decision records live under
`Application/docs/ai-findings/`. This note records the external location so repo-only reviews know where
the governing plan lives.

---

## Dependencies changed
**None.** No package added; `package-lock.json` unchanged. New code uses `node:zlib`, `fast-xml-parser`
(already present), and the existing sanitiser.

## Files changed (remediation)
- **Fixes:** `lib/olx/import/archiveSafety.ts` (strict tar), `lib/olx/import/importService.ts` (atomic
  finalization + `afterCommit`), `lib/olx/import/tempExtract.ts` (`wx` no-overwrite),
  `lib/olx/import/limits.ts` (shared cap source), `next.config.mjs` (`bodySizeLimit`),
  `lib/olx/import/uploadBodyLimit.mjs` (new shared source), `lib/olx/import/index.ts` (export type).
- **Tests:** `tests/helpers/targz.mts` (malformed-fixture builders),
  `tests/olx-archive-hardening.check.mts` (new, 43), `tests/olx-upload-limit.check.mts` (new, 18),
  `tests/integration/olx-import-consistency.itest.mts` (new, 19), `tests/http/olx-upload.http.mts`
  (new, 14, request-level).
- **Config/docs:** `package.json` (new scripts + `verify:all` wiring), `.env.example` (overhead note),
  this note, `day8_completion_note.md` addendum.

## Commands run (real results)
See Phase 8 in `day8_completion_note.md` addendum for the full matrix. Summary: `typecheck` 0, `lint` 0,
`build` 0, `verify:all` 0 (incl. new hardening 43 / upload-limit 18 / consistency 19 suites),
`olx:smoke` 0, and the request-level `test:olx-http` 14/14 against a running dev server.

## Sample import result
MC36 via the **admin HTTP path**: succeeded, 4/15/67 (10 reading, 12 video, 23 MCQ, 22 unsupported),
10 PDF refs, draft+hidden, private storage — matches the original counts.

## Cleanup evidence
All review-created jobs/credentials/files/users deleted; orphaned `.local-storage/private/olx_archive`
blobs removed; DB verified `olx_import jobs: 0 | olx nodes: 0 | olx files: 0 | test users: 0`.

## Known limitations
Unchanged from `day8_olx_import_notes.md` (conservative reading fidelity, single-select single-question
MCQ, static assets detected not imported, synchronous capped runner). Base-256 tar numerics are rejected
(unsupported) — MC36 and the samples do not use them.

## Scope confirmations
- **Day 9 was not started.** No Day 9 functionality added.
- The original `day8-olx-safe-import-review` tag was **not** moved, deleted, or recreated; `c27c2c4` was
  **not** amended.
- No new migration, no Open edX tables, no OLX export, no migration dry-run, no worker/queue/Redis, no
  weakened limits or tests, no secrets committed or printed.
