# Day 4 — OLX Smoke Report

_Parser + mapping smoke test only. No OLX is imported into PostgreSQL; no
embedded content is executed; archives are read in memory and every entry path
is validated to stay inside the archive root._

**Samples directory:** `D:\boostmyskillsmain\olx_samples`
**Samples inspected:** MC03, MC10_RESSKILL, MC36

## Selected representative samples

- **Problem / MCQ smoke:** **MC10_RESSKILL** — 59 MCQ problems, 31 videos. The brief asks for MC10; it is present and has the richest problem set, so it is used directly.
- **Reading / PDF / static smoke:** **MC03** — 6 `/static/*.pdf` references, 6 HTML blocks. The brief asks for MC03; it is present and is the only sample with `/static/*.pdf` reading references, so it is used directly.
- **Unsupported block:** MC36 contributes `discussion` XBlocks (an unsupported type) which are preserved as placeholder/diagnostic records.

## Per-sample findings

### MC03

- **File:** `MC03.tar.gz`
- **Parsed OK:** true
- **Course id / org:** SC-MC03 / UNIGE
- **Chapters (→ sections):** 3
- **Sequentials (→ subsections):** 9
- **Verticals (→ units):** 33
- **Blocks:** video 18, html/reading 6, problem 52 (MCQ 52)
- **Unsupported blocks:** 0
- **/static/*.pdf references:** 6
- **Malformed XML entries:** 0
- **Planned storage keys for PDFs:**
  - `/static/MC03-S1-Sub1-U4-Reading.pdf` → `courses/sc-mc03/assets/MC03-S1-Sub1-U4-Reading-11b4e39844.pdf` (private)
  - `/static/MC03-S1-Sub2-U4-Reading.pdf` → `courses/sc-mc03/assets/MC03-S1-Sub2-U4-Reading-12c30df706.pdf` (private)
  - `/static/MC03-S1-Sub3-U4-Reading.pdf` → `courses/sc-mc03/assets/MC03-S1-Sub3-U4-Reading-c0dc0c9a9d.pdf` (private)
  - `/static/MC03-S2-Sub1-U4-Reading.pdf` → `courses/sc-mc03/assets/MC03-S2-Sub1-U4-Reading-46d64cc3ba.pdf` (private)
  - `/static/MC03-S2-Sub2-U4-Reading.pdf` → `courses/sc-mc03/assets/MC03-S2-Sub2-U4-Reading-16d8e4051a.pdf` (private)
  - `/static/MC03-S2-Sub3-U4-Reading.pdf` → `courses/sc-mc03/assets/MC03-S2-Sub3-U4-Reading-c3d1a92784.pdf` (private)
- **Proposed mapping:**
  credential=SC-MC03, sections=3, subsections=9, units=33 (video 18, reading 6, mcq 52, unsupported 0)
  unsupported strategy: Preserve each unsupported block as a placeholder unit carrying a raw source reference + diagnostic metadata (type + archive path); no execution, no import.
### MC10_RESSKILL

- **File:** `MC10_RESSKILL.tar.gz`
- **Parsed OK:** true
- **Course id / org:** MC10_RESSKILL / UPV
- **Chapters (→ sections):** 6
- **Sequentials (→ subsections):** 15
- **Verticals (→ units):** 47
- **Blocks:** video 31, html/reading 0, problem 59 (MCQ 59)
- **Unsupported blocks:** 0
- **/static/*.pdf references:** 0
- **Malformed XML entries:** 0
- **Proposed mapping:**
  credential=MC10_RESSKILL, sections=6, subsections=15, units=47 (video 31, reading 0, mcq 59, unsupported 0)
  unsupported strategy: Preserve each unsupported block as a placeholder unit carrying a raw source reference + diagnostic metadata (type + archive path); no execution, no import.
### MC36

- **File:** `MC36.tar.gz`
- **Parsed OK:** true
- **Course id / org:** MC36v1 / UGA
- **Chapters (→ sections):** 4
- **Sequentials (→ subsections):** 15
- **Verticals (→ units):** 26
- **Blocks:** video 12, html/reading 10, problem 23 (MCQ 23)
- **Unsupported blocks:** 23 (tabs, discussion)
- **/static/*.pdf references:** 10
- **Malformed XML entries:** 0
- **Planned storage keys for PDFs:**
  - `/static/MC36-S1-Sub1-U3.pdf` → `courses/mc36v1/assets/MC36-S1-Sub1-U3-0931641d2b.pdf` (private)
  - `/static/MC36-S1-Sub2-U2.pdf` → `courses/mc36v1/assets/MC36-S1-Sub2-U2-78cfcc93fc.pdf` (private)
  - `/static/MC36-S1-Sub3-U2.pdf` → `courses/mc36v1/assets/MC36-S1-Sub3-U2-3e40eb4cb3.pdf` (private)
  - `/static/MC36-S1-Sub4-U2.pdf` → `courses/mc36v1/assets/MC36-S1-Sub4-U2-747e8037a2.pdf` (private)
  - `/static/MC36-S2-Sub1-U2.pdf` → `courses/mc36v1/assets/MC36-S2-Sub1-U2-a60b328d86.pdf` (private)
  - `/static/MC36-S2-Sub2-U2.pdf` → `courses/mc36v1/assets/MC36-S2-Sub2-U2-aef5b1a4f6.pdf` (private)
- **Proposed mapping:**
  credential=MC36v1, sections=4, subsections=15, units=26 (video 12, reading 10, mcq 23, unsupported 23)
  unsupported strategy: Preserve each unsupported block as a placeholder unit carrying a raw source reference + diagnostic metadata (type + archive path); no execution, no import.

## Parser safety notes

- `.tar.gz` is gunzipped and parsed in memory; nothing is written to disk, so there is no extraction-traversal surface.
- Each tar entry path is validated (`safeEntryPath`): absolute paths, `..`, drive/scheme prefixes and NUL bytes are rejected.
- Every classified `.xml` block entry is first passed through a STRICT well-formedness gate (`fast-xml-parser` `XMLValidator`, a real parser — not regex). Malformed XML is recorded and SKIPPED, never counted as a valid chapter/vertical/video/html/problem/MCQ, and it flips the sample to `ok:false` so `olx:smoke` exits non-zero (D4-CODEX-002).
- DTD / `<!ENTITY>` / DOCTYPE documents are rejected before validation (XXE hardening); no external entities are resolved, no network fetch, and no code execution.
- Well-formed but UNSUPPORTED content (e.g. `discussion` XBlocks) is preserved as `unsupported` placeholder/diagnostic records and does NOT fail the sample. Malformed archives / unreadable entries fail safe (`ok:false` + message).
- Videos are validated through the same `lib/player/youtube` validator used by the player; `/static/*.pdf` refs are mapped through `lib/storage/olxAssetMapping` to private planned keys.

## Storage/static mapping (linked to Phase 12)

`/static/<file>.pdf` → `courses/<credential-slug>/assets/<name>-<hash>.pdf` with a **private** (signed-URL) access policy by default. Raw filenames are never used verbatim; traversal segments are stripped; keys are deterministic per (slug, ref).

_Generated by `npm run olx:smoke`._
