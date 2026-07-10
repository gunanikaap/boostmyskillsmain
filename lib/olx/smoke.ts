// OLX smoke-test orchestration: locate the sample archives, parse each one in
// memory, and produce a report. No DB import, no disk extraction. Reads the
// provided `.tar.gz` samples read-only.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { extractTarGz, parseOlx, proposeMapping } from "./parser";
import { planStorageKeyForStaticAsset } from "@/lib/storage/olxAssetMapping";
import type { OlxMappingProposal, OlxParseResult } from "./types";

export interface SmokeSample {
  name: string;
  filePath: string;
  parsed: OlxParseResult;
  mapping: OlxMappingProposal;
  /** Planned safe storage keys for this sample's /static/*.pdf references. */
  plannedAssets: { sourceRef: string; plannedKey: string; policy: string }[];
}

/**
 * Locate the OLX samples directory. Honours OLX_SAMPLES_DIR, then tries the
 * sibling `../olx_samples` (this app checkout lives beside the reference folder),
 * then `./olx_samples`.
 */
export function resolveSampleDir(): string | null {
  const candidates = [
    process.env.OLX_SAMPLES_DIR,
    path.resolve(process.cwd(), "..", "olx_samples"),
    path.resolve(process.cwd(), "olx_samples"),
  ].filter((c): c is string => typeof c === "string" && c.length > 0);
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return null;
}

export function listSampleArchives(dir: string): { name: string; filePath: string }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".tar.gz") || f.endsWith(".tgz"))
    .sort()
    .map((f) => ({ name: f.replace(/\.(tar\.gz|tgz)$/i, ""), filePath: path.join(dir, f) }));
}

export function smokeOne(name: string, filePath: string): SmokeSample {
  let parsed: OlxParseResult;
  try {
    const buf = new Uint8Array(readFileSync(filePath));
    const entries = extractTarGz(buf);
    parsed = parseOlx(name, entries);
  } catch (err) {
    parsed = {
      sampleName: name,
      ok: false,
      error: err instanceof Error ? err.message : "read_failed",
      courseId: null,
      courseOrg: null,
      courseTitle: null,
      counts: {
        chapters: 0,
        sequentials: 0,
        verticals: 0,
        units: 0,
        videos: 0,
        html: 0,
        problems: 0,
        mcqProblems: 0,
        unsupported: 0,
        malformed: 0,
      },
      videos: [],
      problems: [],
      unsupported: [],
      malformed: [],
      staticPdfRefs: [],
      staticRefs: [],
    };
  }
  const mapping = proposeMapping(parsed);
  const slug = (parsed.courseId ?? name).toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const plannedAssets = parsed.staticPdfRefs.map((ref) => {
    const p = planStorageKeyForStaticAsset(slug, ref);
    return { sourceRef: p.sourceRef, plannedKey: p.plannedKey, policy: p.policy };
  });
  return { name, filePath, parsed, mapping, plannedAssets };
}

export function smokeAll(): SmokeSample[] {
  const dir = resolveSampleDir();
  if (!dir) return [];
  return listSampleArchives(dir).map((s) => smokeOne(s.name, s.filePath));
}

/**
 * Pick the best sample for MCQ/problem coverage. The brief prefers MC10; if a
 * sample whose name contains "MC10" is present and has MCQ problems it wins,
 * otherwise fall back to the sample with the most MCQ problems.
 */
export function bestProblemSample(samples: SmokeSample[]): SmokeSample | null {
  const eligible = samples.filter((s) => s.parsed.ok && s.parsed.counts.mcqProblems > 0);
  const preferred = eligible.find((s) => /mc10/i.test(s.name));
  if (preferred) return preferred;
  return [...eligible].sort((a, b) => b.parsed.counts.mcqProblems - a.parsed.counts.mcqProblems)[0] ?? null;
}

/**
 * Pick the best sample for Reading/PDF/static coverage. The brief prefers MC03;
 * if a sample whose name contains "MC03" is present and has /static/*.pdf
 * references it wins, otherwise fall back to the sample with the most refs.
 */
export function bestReadingSample(samples: SmokeSample[]): SmokeSample | null {
  const eligible = samples.filter((s) => s.parsed.ok && s.parsed.staticPdfRefs.length > 0);
  const preferred = eligible.find((s) => /mc03/i.test(s.name));
  if (preferred) return preferred;
  return [...eligible].sort((a, b) => b.parsed.staticPdfRefs.length - a.parsed.staticPdfRefs.length)[0] ?? null;
}
