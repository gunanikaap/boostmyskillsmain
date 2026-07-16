// Day 8 OLX import — safe temporary extraction + guaranteed cleanup.
//
// The archive is fully validated IN MEMORY first (archiveSafety.ts). This module
// then materialises the already-proven-safe entries into a UNIQUE temporary
// directory under the OS temp dir, re-resolving every destination against that root
// and refusing to write anything that would land outside it — a second, independent
// containment layer behind the in-memory path checks. The directory is always
// removed by `cleanup()`, which callers invoke in a `finally` block after success
// OR failure.

import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isWithinRoot } from "@/lib/storage/filePolicy";
import type { SafeArchiveEntry } from "./types";

export interface TempExtraction {
  /** Absolute path to the unique temp directory (already created). */
  dir: string;
  /** Number of files written. */
  fileCount: number;
  /** Remove the whole temp directory. Idempotent; safe to call more than once. */
  cleanup: () => Promise<void>;
}

/**
 * Create a unique temp dir and write the validated entries into it. Each destination
 * is re-checked with `isWithinRoot` before writing; a containment failure aborts the
 * whole extraction (and the partial dir is removed) rather than writing outside root.
 *
 * The returned `cleanup` MUST be called in a `finally` by the caller.
 */
export async function extractToTempDir(entries: SafeArchiveEntry[]): Promise<TempExtraction> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "olx-import-"));
  const cleanup = async () => {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  };

  try {
    let fileCount = 0;
    for (const entry of entries) {
      const dest = path.join(dir, entry.path);
      // Independent of the in-memory path validation: prove containment on disk too.
      if (!isWithinRoot(dir, dest)) {
        throw new Error("extraction target escaped the temp root");
      }
      await mkdir(path.dirname(dest), { recursive: true });
      // `wx` fails if the destination already exists — a final guard so a validated
      // entry list can never overwrite an earlier extraction target (the validator's
      // collision registry already rejects colliding destinations before we get here).
      await writeFile(dest, entry.bytes, { flag: "wx" });
      fileCount += 1;
    }
    return { dir, fileCount, cleanup };
  } catch (err) {
    // Never leave a partial extraction behind.
    await cleanup();
    throw err;
  }
}
