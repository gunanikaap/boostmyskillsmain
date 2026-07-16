# Day 8 — Completion note (safe OLX import + draft review)

## Summary

Built an **admin-only** foundation that imports an Open edX **OLX** `.tar.gz`/`.tgz` archive as a
**draft** Micro Credential: safe in-memory archive validation (reject-before-extract), private
raw-archive preservation, an `admin_jobs` lifecycle, a narrow OLX→`content_nodes` parser/mapper that
reuses the Day 7 builder payload validators, unsupported-block placeholders, a one-transaction draft
creation with rollback, a publish-readiness snapshot, and a `/admin/imports` UI + a local CLI. The
imported draft is invisible/inaccessible to learners and is published **only** later via the existing
Day 6 flow. It is a safe mechanism proof — not full OLX compatibility.

- **Branch:** `day8-olx-safe-import-review` (off Day 7 reviewed `125dab8`).
- **Commit:** _(recorded below after commit)_
- **Tag:** `day8-olx-safe-import-review` _(annotated, local only — not pushed)_.

## Files added

- `lib/olx/import/`: `limits.ts`, `errors.ts`, `types.ts`, `archiveSafety.ts`, `tempExtract.ts`,
  `courseParser.ts`, `jobs.ts`, `importService.ts`, `importActions.ts`, `index.ts`
- `app/admin/imports/`: `page.tsx`, `new/page.tsx`, `[jobId]/page.tsx`, `[jobId]/review/page.tsx`,
  `actions.ts`
- `scripts/olx-import.mts` (local CLI)
- `tests/helpers/targz.mts`, `tests/olx-archive-safety.check.mts`, `tests/olx-course-parser.check.mts`,
  `tests/integration/olx-import.itest.mts`
- `docs/ai-findings/day8_start_review.md`, `docs/ai-findings/day8_olx_import_notes.md`, this note

## Files modified (all additive)

- `app/admin/layout.tsx` — one "OLX Imports" nav link (documented compatibility touch).
- `app/admin/admin.css` — additive Day 8 admin-only styles.
- `lib/admin/content/audit.ts` — widened the audit action/entity unions for the import lifecycle.
- `package.json` — added `olx:import`, `test:olx-safety`, `test:olx-course`, `itest:olx-import`;
  wired the three test scripts into `verify:all`.
- `.env.example` — added the (non-secret, optional) OLX limit vars + `OLX_IMPORT_ADMIN_ID`.

## Migration added

**None.** The Day 1 `admin_jobs`, `files`, `audit_events`, `content_nodes`, `content_links` tables
already carry everything needed. No Open edX-specific table was introduced. Historical migrations were
not touched.

## Dependency changes

**None.** `fast-xml-parser` (already installed, Day 4) handles XML well-formedness/XXE; archive
handling is `node:zlib` in memory; HTML sanitisation reuses the existing `sanitizeReadingHtml`. No
`tar` / `sanitize-html` package was added; the lockfile is unchanged.

## Valid OLX sample used + import summary

**MC36.tar.gz** (`olx_samples/`), via the CLI, real DB:
- job **succeeded**; validated ~170 ms, 132 entries, ~12.7 MB uncompressed.
- course `MC36v1` / org `UGA` / "Energy Policy and Flexible Technologies".
- **4 sections, 15 subsections, 67 units — 10 reading, 12 video, 23 MCQ, 22 unsupported
  (`discussion`), 10 `/static` PDF references, 10 warnings.**
- draft credential created **draft + hidden**; raw archive stored privately at
  `private/olx_archive/<uuid>-olx-archive.tar.gz` (no public URL, no raw filename); readiness = not
  yet publishable (no Project attached). 87 nodes total (1 + 4 + 15 + 67). **Verified invisible to
  learners, then fully cleaned up** (no demo artifacts remain in the DB).

## Malicious fixtures tested (all rejected before extraction)

Path traversal (`../`, nested, backslash), absolute POSIX, UNC, Windows drive path, control character
in path, NUL (unit), scheme-like/drive-relative paths; symlink, hardlink, char device, block device,
FIFO; invalid extension, empty file, non-gzip bytes, wrong content type, compressed-too-large,
uncompressed-too-large (zip-bomb cap), oversized single entry, too-many-entries; missing course root,
malformed course XML; unsafe `<script>`/`<iframe>`/`onerror` HTML (neutralised); temp-dir cleanup after
success and failure.

## Regression checks run (exact results)

- `npm run typecheck` → **exit 0**
- `npm run lint` → **exit 0** (0 errors, 0 warnings)
- `npm run build` → **exit 0** (all 4 `/admin/imports/*` routes registered as dynamic)
- `npm run verify:all` → **exit 0** — every Day 1–7 suite green **plus** the Day 8 suites:
  - `tests/olx-archive-safety.check.mts` → **All 42 checks PASSED**
  - `tests/olx-course-parser.check.mts` → **All 41 checks PASSED**
  - `tests/integration/olx-import.itest.mts` → **All 61 checks PASSED**
- A pre-change baseline `verify:all` (before any Day 8 code) was also green (recorded in the start
  note), so the additions introduced no regression.

## Manual demo results (distinguished)

- **Automated + verified:** the archive-safety, parser and full-lifecycle integration suites above;
  the with-project → `publishNode` → learner-visible-only-after-publish path (integration test).
- **Manually verified via CLI:** the real MC36 import (summary above), draft state, learner
  invisibility, private storage key, and cleanup.
- **Not run this session:** the browser click-through of `/admin/imports/*` (no Playwright in this
  project — none was added for Day 8, per the brief). The routes build and render server-side behind
  `requireAdmin`; the underlying services are covered by the integration test.

## Known limitations

See `day8_olx_import_notes.md` — conservative reading fidelity (PDF-iframe readings → inert
placeholders + asset warnings), single-select single-question MCQ only, static assets detected but not
imported, synchronous local runner (size/entry capped).

## Confirmation of scope

No OLX **export**, no XBlock runtime, no modulestore, no LMS/CMS split, no migration dry-run, no
learner migration, no Redis/broker queue, no new Open edX tables, no Day 9+ work were added. No secrets
were committed or printed. Publication remains manual (Day 6 flow); nothing is auto-published.

---

# ADDENDUM — Remediation after Codex NO-GO (2026-07-16)

The independent Codex review of the original Day 8 commit returned **NO-GO**
(`day8_codex_review.md`). The blocking findings were remediated in a **new commit** on the same branch.

- The **original** Day 8 commit `c27c2c4` and the annotated tag `day8-olx-safe-import-review` remain
  **historical and unchanged** (not amended, moved, or recreated). The historical report above is
  preserved as-is.
- Remediation details: `day8_remediation_after_codex.md`.
- **D8-CX-001** (upload capacity): Server Action `bodySizeLimit` configured from a shared source
  (compressed cap + 16 MB bounded overhead → "116mb"); UI advertises the enforced cap; validator still
  rejects over-cap. Proven at the **request level** — an ~11 MB MC36 upload crosses the real admin HTTP
  Server Action boundary (HTTP 303, not 413), imports as draft+hidden with the original counts;
  anonymous/learner denied; malformed rejected.
- **D8-CX-002** (tar hardening): checksums, strict octal, base-256 rejection, truncation/padding, EOF +
  trailing-data (incl. concatenated-gzip payloads), NTFS ADS, Windows reserved names, trailing
  dot/space, and destination-collision detection — with PAX/GNU overrides receiving the same checks.
- **D8-CX-003** (consistency): draft creation + readiness snapshot + job finalization are now one
  atomic transaction; a post-commit non-critical failure can no longer flip a committed succeeded job.
- **D8-CX-004** (docs): governing plan docs remain external at `D:\boostmyskillsmain\docs` (not copied).

## Phase 8 — remediation test matrix (real results)

- `npm.cmd run typecheck` → **exit 0**
- `npm.cmd run lint` → **exit 0** (0 warnings)
- `npm.cmd run build` → **exit 0** (Server Action `bodySizeLimit` applied; 4 `/admin/imports/*` routes)
- `npm.cmd run verify:all` → **exit 0** — all Days 1–7 suites + existing Day 8 suites, **plus** the new
  remediation suites: `test:olx-hardening` **43**, `test:olx-upload-limit` **18**,
  `itest:olx-consistency` **19** (and existing `test:olx-safety` 42, `test:olx-course` 41,
  `itest:olx-import` 61).
- `npm.cmd run olx:smoke` → **exit 0** (MC03/MC10/MC36 Day 4 smoke unaffected).
- Request-level: `BASE_URL=http://localhost:3111 npm run test:olx-http` → **14/14 PASSED** against a
  running `next dev` server (needs a server, so intentionally NOT in `verify:all`).

## Cleanup & scope

All review-created jobs/credentials/files/users deleted; orphaned `.local-storage` blobs removed; DB
verified with **0** OLX jobs/nodes/files/test-users. No dependency added (lockfile unchanged), no
migration, no Open edX tables, no secrets. **Day 9 was not started.**

**Status:** Day 8 remediation complete and ready for Codex re-review. Day 9 has not started.

---

# Final independent Codex re-review (2026-07-16)

Full re-review record: `docs/ai-findings/day8_codex_rereview.md` (preserved unchanged).

- **Verdict: GO WITH NON-BLOCKING FOLLOW-UPS**
- **Reviewed application commit:** `9e429a77d48eafcfa0ebc44da9dfeadff31814f4`
- **Original Day 8 tag remains historical at:** `c27c2c433b34903e25fd65f4464893e2daf739dc`
- **D8-CX-001:** resolved
- **D8-CX-002:** resolved
- **D8-CX-003:** resolved
- **Critical findings:** none
- **High findings:** none
- **Real MC36 admin HTTP upload:** independently reproduced (`next dev` :3111; 11,362,802-byte MC36 →
  HTTP 303, not 413; job succeeded; draft+hidden; raw archive private; learner isolation confirmed)
- **Independent archive adversarial verification:** passed (byte-built cases, not the repo fixture helper)
- **Independent transaction consistency verification:** passed (rollback + post-commit-hook cases)
- **Days 1–7 regression verification:** passed
- **Day 8 status: accepted**
- **Reviewed tag:** `day8-olx-safe-import-reviewed` (annotated, points to `9e429a77`)
- **Day 9 may begin after the reviewed tag is created.**

## Non-blocking follow-ups (tracked for later hardening — NOT Day 8 blockers)

These do **not** block acceptance of Day 8; they are recorded for a later hardening pass:

1. **D8-RR-001 (Medium)** — add an explicit safe upper bound (and digit-only parsing) to the
   environment-configured compressed archive cap `OLX_MAX_COMPRESSED_BYTES`.
2. **D8-RR-002 (Medium)** — narrow or more fully justify the current 16 MB multipart-overhead allowance
   (and consider bounding non-file form fields).
3. **D8-RR-003 (Medium)** — add a recovery/reconciliation path for the case where both the import
   transaction and the subsequent failed-job status update fail, leaving a stale `running` job.
4. **D8-RR-004 (Low)** — ensure all applicable tests remove local storage objects as well as
   `files`-table rows.

**No code was changed during this close-out.** The reviewed application commit is `9e429a77`; the
review documentation was committed separately after the reviewed tag was created. **Day 9 has not
started.**
