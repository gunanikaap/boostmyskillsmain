// Day 9 — migration source readers. STRICTLY READ-ONLY.
//
// Every function here either stat()s or read()s a local file. Nothing writes, nothing
// deletes, nothing connects to a network, and nothing touches UAT or Production. The
// source root is LOCAL REFERENCE DATA sitting beside the repository:
//
//   D:\boostmyskillsmain\            <- source root (the repo's parent)
//     olx_samples\                   <- 3 REAL OLX archives
//     openedx_mongo_prod\            <- ~3.14 GiB Mongo dump (CONTENT ONLY) + analysis
//     audit\03_system_audit\         <- the real URL audit
//
// SIZE SAFETY: the Mongo archive is gigabytes. It is only ever stat()ed — never read into
// memory. Only the OLX archives (tens of MB) are read, and each goes through the Day 8
// archive-safety gate before it is parsed, so a hostile archive is rejected by the same
// hardened code path the admin importer uses.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { SourceFileStatus } from "./types";

/**
 * Where the reference data lives. Defaults to the repository's parent, which is the real
 * layout on this machine. Overridable with MIGRATION_SOURCE_ROOT so a reviewer can point
 * the dry-run at a copy — it is a path, never a secret.
 */
export function resolveSourceRoot(): string {
  const raw = (process.env.MIGRATION_SOURCE_ROOT ?? "").trim();
  return resolve(raw === "" ? ".." : raw);
}

/** Relative paths (from the source root) the dry-run expects to find. */
export const SOURCE_PATHS = {
  olxSamples: "olx_samples",
  mongoArchive: join("openedx_mongo_prod", "openedx_mongo_prod.archive"),
  analysisIntegrated: join("openedx_mongo_prod", "analysis_outputs", "integrated"),
  auditSystem: join("audit", "03_system_audit"),
} as const;

/** Relational dumps a REAL learner migration would need. None of these exist today. */
export const REQUIRED_RELATIONAL_SOURCES = [
  "edxapp: auth_user (learner accounts + Open edX user ids)",
  "edxapp: auth_userprofile (display names)",
  "edxapp: student_courseenrollment (enrolments)",
  "edxapp: completion/courseware_studentmodule (progress)",
  "edxapp: grades_persistentcoursegrade (grades + pass status)",
  "edxapp: certificates_generatedcertificate (certificates + verify_uuid)",
  "credentials: UserCredential / ProgramCertificate (programme certificates)",
  "auth_user.password hasher distribution (required for the Clerk decision)",
] as const;

function stat(path: string): { present: boolean; isDir: boolean; size: number | null } {
  try {
    const s = statSync(path);
    return { present: true, isDir: s.isDirectory(), size: s.isDirectory() ? null : s.size };
  } catch {
    return { present: false, isDir: false, size: null };
  }
}

export function inspectSource(root: string, relPath: string, description: string): SourceFileStatus {
  const abs = join(root, relPath);
  const s = stat(abs);
  return {
    path: relPath,
    present: s.present,
    kind: !s.present ? "missing" : s.isDir ? "directory" : "file",
    byteSize: s.size,
    description,
  };
}

/**
 * List the REAL OLX archives available for content migration.
 * Sorted for determinism — the same directory always yields the same order.
 */
export function listOlxArchives(root: string): string[] {
  const dir = join(root, SOURCE_PATHS.olxSamples);
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((f) => /\.(tar\.gz|tgz)$/i.test(f))
      .sort();
  } catch {
    return [];
  }
}

export function readOlxArchive(root: string, filename: string): Uint8Array {
  return new Uint8Array(readFileSync(join(root, SOURCE_PATHS.olxSamples, filename)));
}

/**
 * Machine-readable DATA files under the analysis output directory.
 *
 * This is the load-bearing check behind every "UNAVAILABLE" verdict: the analysis tree is
 * prose (.md) only. If a real export (.json/.csv/.jsonl/.bson) is ever dropped in, this
 * returns non-empty and the report stops claiming the learner categories are unavailable —
 * without any code change.
 */
export function listAnalysisDataFiles(root: string): string[] {
  const dir = join(root, SOURCE_PATHS.analysisIntegrated);
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((f) => /\.(json|csv|jsonl|ndjson|bson|xlsx|sql|tsv)$/i.test(f))
      .sort();
  } catch {
    return [];
  }
}

/** Prose analysis documents present (context only — these are NOT data). */
export function listAnalysisProseFiles(root: string): string[] {
  const dir = join(root, SOURCE_PATHS.analysisIntegrated);
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((f) => /\.md$/i.test(f))
      .sort();
  } catch {
    return [];
  }
}
