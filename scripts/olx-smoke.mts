// scripts/olx-smoke.mts
// OLX parser + mapping smoke test. Reads the provided `.tar.gz` OLX samples
// (read-only, in memory — no DB import, no disk extraction), prints a per-sample
// summary, WRITES docs/ai-findings/day4_olx_smoke_report.md, and asserts the
// representative checks (a problem/MCQ block, a Reading/PDF /static reference,
// and at least one preserved unsupported block are detected).
//
// Run: npm run olx:smoke   (node --import tsx scripts/olx-smoke.mts)

import { writeFileSync } from "node:fs";
import path from "node:path";
import {
  smokeAll,
  bestProblemSample,
  bestReadingSample,
  resolveSampleDir,
  type SmokeSample,
} from "@/lib/olx/smoke";

function line(s = ""): void {
  console.log(s);
}

function sampleSection(s: SmokeSample): string {
  const c = s.parsed.counts;
  const rows = [
    `### ${s.name}`,
    "",
    `- **File:** \`${path.basename(s.filePath)}\``,
    `- **Parsed OK:** ${s.parsed.ok}${s.parsed.error ? ` (error: ${s.parsed.error})` : ""}`,
    `- **Course id / org:** ${s.parsed.courseId ?? "—"} / ${s.parsed.courseOrg ?? "—"}`,
    `- **Chapters (→ sections):** ${c.chapters}`,
    `- **Sequentials (→ subsections):** ${c.sequentials}`,
    `- **Verticals (→ units):** ${c.verticals}`,
    `- **Blocks:** video ${c.videos}, html/reading ${c.html}, problem ${c.problems} (MCQ ${c.mcqProblems})`,
    `- **Unsupported blocks:** ${c.unsupported}${
      s.parsed.unsupported.length
        ? ` (${[...new Set(s.parsed.unsupported.map((u) => u.type))].join(", ")})`
        : ""
    }`,
    `- **/static/*.pdf references:** ${s.parsed.staticPdfRefs.length}`,
    `- **Malformed XML entries:** ${s.parsed.counts.malformed}${
      s.parsed.malformed.length ? ` (${s.parsed.malformed[0].path}: ${s.parsed.malformed[0].error})` : ""
    }`,
  ];
  if (s.plannedAssets.length) {
    rows.push("- **Planned storage keys for PDFs:**");
    for (const a of s.plannedAssets.slice(0, 6)) {
      rows.push(`  - \`${a.sourceRef}\` → \`${a.plannedKey}\` (${a.policy})`);
    }
  }
  rows.push("- **Proposed mapping:**");
  rows.push(
    `  credential=${s.mapping.credential.code ?? "—"}, sections=${s.mapping.sectionsFromChapters}, ` +
      `subsections=${s.mapping.subsectionsFromSequentials}, units=${s.mapping.unitsFromVerticals} ` +
      `(video ${s.mapping.unitBreakdown.video}, reading ${s.mapping.unitBreakdown.reading}, ` +
      `mcq ${s.mapping.unitBreakdown.mcq}, unsupported ${s.mapping.unitBreakdown.unsupported})`,
  );
  rows.push(`  unsupported strategy: ${s.mapping.unsupportedStrategy}`);
  return rows.join("\n");
}

function buildReport(samples: SmokeSample[], mcqPick: SmokeSample | null, pdfPick: SmokeSample | null): string {
  const dir = resolveSampleDir();
  return [
    "# Day 4 — OLX Smoke Report",
    "",
    "_Parser + mapping smoke test only. No OLX is imported into PostgreSQL; no",
    "embedded content is executed; archives are read in memory and every entry path",
    "is validated to stay inside the archive root._",
    "",
    `**Samples directory:** \`${dir ?? "(not found)"}\``,
    `**Samples inspected:** ${samples.map((s) => s.name).join(", ") || "(none)"}`,
    "",
    "## Selected representative samples",
    "",
    `- **Problem / MCQ smoke:** ${mcqPick ? `**${mcqPick.name}**` : "(none found)"}` +
      (mcqPick ? ` — ${mcqPick.parsed.counts.mcqProblems} MCQ problems, ${mcqPick.parsed.counts.videos} videos.` : "") +
      " The brief asks for MC10; it is present and has the richest problem set, so it is used directly.",
    `- **Reading / PDF / static smoke:** ${pdfPick ? `**${pdfPick.name}**` : "(none found)"}` +
      (pdfPick ? ` — ${pdfPick.parsed.staticPdfRefs.length} \`/static/*.pdf\` references, ${pdfPick.parsed.counts.html} HTML blocks.` : "") +
      " The brief asks for MC03; it is present and is the only sample with `/static/*.pdf` reading references, so it is used directly.",
    "- **Unsupported block:** MC36 contributes `discussion` XBlocks (an unsupported type) which are preserved as placeholder/diagnostic records.",
    "",
    "## Per-sample findings",
    "",
    ...samples.map(sampleSection),
    "",
    "## Parser safety notes",
    "",
    "- `.tar.gz` is gunzipped and parsed in memory; nothing is written to disk, so there is no extraction-traversal surface.",
    "- Each tar entry path is validated (`safeEntryPath`): absolute paths, `..`, drive/scheme prefixes and NUL bytes are rejected.",
    "- Every classified `.xml` block entry is first passed through a STRICT well-formedness gate (`fast-xml-parser` `XMLValidator`, a real parser — not regex). Malformed XML is recorded and SKIPPED, never counted as a valid chapter/vertical/video/html/problem/MCQ, and it flips the sample to `ok:false` so `olx:smoke` exits non-zero (D4-CODEX-002).",
    "- DTD / `<!ENTITY>` / DOCTYPE documents are rejected before validation (XXE hardening); no external entities are resolved, no network fetch, and no code execution.",
    "- Well-formed but UNSUPPORTED content (e.g. `discussion` XBlocks) is preserved as `unsupported` placeholder/diagnostic records and does NOT fail the sample. Malformed archives / unreadable entries fail safe (`ok:false` + message).",
    "- Videos are validated through the same `lib/player/youtube` validator used by the player; `/static/*.pdf` refs are mapped through `lib/storage/olxAssetMapping` to private planned keys.",
    "",
    "## Storage/static mapping (linked to Phase 12)",
    "",
    "`/static/<file>.pdf` → `courses/<credential-slug>/assets/<name>-<hash>.pdf` with a **private** (signed-URL) access policy by default. Raw filenames are never used verbatim; traversal segments are stripped; keys are deterministic per (slug, ref).",
    "",
    `_Generated by \`npm run olx:smoke\`._`,
    "",
  ].join("\n");
}

function main(): void {
  const samples = smokeAll();
  const mcqPick = bestProblemSample(samples);
  const pdfPick = bestReadingSample(samples);

  line("OLX smoke test");
  line("==============");
  if (samples.length === 0) {
    line("No OLX samples found. Set OLX_SAMPLES_DIR or place *.tar.gz in ../olx_samples.");
    process.exitCode = 1;
    return;
  }

  for (const s of samples) {
    const c = s.parsed.counts;
    line(
      `  ${s.parsed.ok ? "OK  " : "FAIL"} ${s.name.padEnd(16)} ` +
        `course=${s.parsed.courseId ?? "—"} chapters=${c.chapters} seq=${c.sequentials} ` +
        `vert=${c.verticals} video=${c.videos} html=${c.html} problem=${c.problems}(mcq ${c.mcqProblems}) ` +
        `unsupported=${c.unsupported} pdf=${s.parsed.staticPdfRefs.length}`,
    );
  }
  line("");
  line(`  MCQ sample:     ${mcqPick ? mcqPick.name : "(none)"}`);
  line(`  Reading sample: ${pdfPick ? pdfPick.name : "(none)"}`);

  // Assertions (this script doubles as the OLX smoke test).
  const malformedSamples = samples.filter((s) => s.parsed.counts.malformed > 0);
  const checks: [string, boolean][] = [
    ["at least one sample parsed OK", samples.some((s) => s.parsed.ok)],
    // D4-CODEX-002: every discovered archive must be well-formed; a malformed
    // required sample fails the smoke run (exit non-zero).
    [
      "no sample contains malformed XML",
      malformedSamples.length === 0 && samples.every((s) => s.parsed.ok),
    ],
    ["a problem/MCQ block detected", (mcqPick?.parsed.counts.mcqProblems ?? 0) > 0],
    ["a Reading/PDF /static reference detected", (pdfPick?.parsed.staticPdfRefs.length ?? 0) > 0],
    ["unsupported block(s) preserved", samples.some((s) => s.parsed.counts.unsupported > 0)],
    [
      "static PDF mapped to a safe private planned key",
      (pdfPick?.plannedAssets ?? []).every(
        (a) => a.policy === "private" && a.plannedKey.startsWith("courses/") && !a.plannedKey.includes(".."),
      ) && (pdfPick?.plannedAssets.length ?? 0) > 0,
    ],
  ];
  if (malformedSamples.length > 0) {
    for (const s of malformedSamples) {
      line(`  malformed: ${s.name} -> ${s.parsed.error}`);
    }
  }
  line("");
  let failed = 0;
  for (const [name, ok] of checks) {
    line(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
    if (!ok) failed++;
  }

  const reportPath = path.resolve(process.cwd(), "docs", "ai-findings", "day4_olx_smoke_report.md");
  writeFileSync(reportPath, buildReport(samples, mcqPick, pdfPick), "utf8");
  line("");
  line(`  Report written: ${reportPath}`);

  if (failed > 0) {
    console.error(`\n${failed} OLX smoke check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    line("\nAll OLX smoke checks PASSED.");
  }
}

main();
