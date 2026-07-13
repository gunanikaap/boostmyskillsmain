# Day 5 — PDF Decision

## Decision: **Option C** — HTML verification + account page, clean PDF seam, **no PDF renderer today**. US-L-16 is **PARTIAL**.

---

## The evidence this was decided on

**1. Is a PDF renderer already installed?** **No.**

`package.json` on the reviewed Day 4 base (`8d22db2`) declares, in full:

```
dependencies:     fast-xml-parser, next, pg, react, react-dom
devDependencies:  @eslint/eslintrc, @types/node, @types/pg, @types/react,
                  @types/react-dom, eslint, eslint-config-next, tsx, typescript
```

There is **no** `@react-pdf/renderer`, no `pdfkit`, no `pdf-lib`, no `jspdf`, no
`puppeteer`, no `playwright`, and no headless-browser tooling of any kind. A search of
`node_modules` for a usable PDF library likewise finds nothing that is a declared,
supported dependency.

**2. Is a PDF capability already present in the repository?** **No.**
The only PDF-adjacent code is `lib/storage/filePolicy.ts`, which *classifies* `.pdf`
uploads (OLX `/static` assets) as private — it **consumes** PDFs, it does not
**generate** them.

**3. Is adding a dependency explicitly permitted?** **No.**
The Day 5 brief states: *"Do not add a new dependency without explicit repository
permission or user approval"* and, decisively: *"if no renderer is already available and
dependency permission is unclear, choose Option C."* No repository policy, CLAUDE.md
rule, or user instruction grants that permission for Day 5.

| Option | Verdict |
|---|---|
| **A** — add an approved renderer (e.g. `@react-pdf/renderer`) | **Rejected.** Requires a new dependency + lockfile change; permission is not granted. |
| **B** — use an existing in-repo PDF capability | **Rejected.** There is none. |
| **C** — HTML verification page + account page, clean generation seam, honest PARTIAL | **CHOSEN.** |

Browser-print / Playwright-to-PDF was also rejected: it is not present, is not
"already reliable" here, and the brief forbids adopting it in that state.

---

## What Option C means concretely

### Delivered on Day 5
* The full certificate **record**: issued, snapshotted, immutable, idempotent, concurrency-safe.
* **Public verification** at `/certificates/[certificateUuid]` — works logged-out, forever, from snapshots.
* **Learner list** at `/account/certificates`.
* A **clean seam** for a future renderer, already in the schema and services:
  * `certificates.pdf_file_id uuid REFERENCES files(id) ON DELETE SET NULL` — nullable, unused today.
  * `certificates.template_snapshot jsonb` — freezes every field a PDF would print
    (learner display name, credential title/code, issuer/project, issue date,
    verification UUID, verification URL), so a PDF is **regenerable from the snapshot
    alone**, with no live-data join, whenever a renderer is added.
  * `getPublicCertificateViewModel()` already returns exactly the snapshot-safe field set
    a renderer would consume.

### Deliberately **not** done — the honesty constraints
* **No fake download action.** `/account/certificates` renders **no** "Download PDF"
  button, no disabled-looking button, and no link that leads nowhere. It shows a plain
  non-actionable status line — *"PDF download: not available yet"* — and nothing else.
* **No HTML served with a `.pdf` filename.** There is no `/certificates/[uuid].pdf`
  route, no `Content-Disposition: attachment` on an HTML body, and no
  `getLearnerCertificateDownload()` implementation. That function is **not** shipped,
  because shipping a download API that cannot produce a PDF would be the fake action in
  another shape.
* No certificate template editor, no decorative template design work.

Test #24 in `tests/integration/certificates.itest.mts` asserts the account page markup
contains **no** download href / `.pdf` link / "Download" affordance, so a fake action
cannot be reintroduced unnoticed.

---

## What is required to finish US-L-16 later (one small, well-bounded task)

1. Obtain approval for **one** dependency (recommended: `@react-pdf/renderer`).
2. Add `lib/certificates/pdf.ts` rendering **from `template_snapshot` only**.
3. Add `getLearnerCertificateDownload(certificateUuid, userId)` — authorising the
   **authenticated owner** server-side (never a client-supplied user id), returning a
   private stream; store via the existing `lib/storage` adapter + `files` table and set
   `pdf_file_id`. PDF generation must stay **outside** the issuance transaction so a
   renderer/storage failure can never invalidate a certificate record.
4. Replace the account page's status line with a real download link, and add the PDF
   authorization/privacy/regeneration tests (test #23, currently not applicable).

**Acceptance status:** the certificate record, public verification and learner account
foundation are **complete**; **US-L-16 (PDF download) is PARTIAL.** Day 5 is not claimed
as fully complete.
