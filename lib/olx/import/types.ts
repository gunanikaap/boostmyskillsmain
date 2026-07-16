// Day 8 OLX import — shared types.
//
// Types only (no runtime values) so this module is erasable and importable from
// pure layers, exactly like lib/admin/builder/types.ts.

import type { UnitInput } from "@/lib/admin/builder/types";
import type { OlxValidationCode } from "./errors";

/** One validated regular-file entry from a safe archive (in-memory). */
export interface SafeArchiveEntry {
  /** Normalised, contained, forward-slash relative path (proven safe). */
  path: string;
  bytes: Uint8Array;
}

/** The result of the archive-safety gate. */
export type ArchiveValidationResult =
  | {
      ok: true;
      entries: SafeArchiveEntry[];
      totalUncompressedBytes: number;
      entryCount: number;
    }
  | { ok: false; code: OlxValidationCode; message: string; detail: string | null };

/** How a single OLX block was mapped. */
export type MappedUnitKind = "reading" | "video" | "mcq" | "unsupported";

/** Diagnostic details preserved for an unsupported (or downgraded) block. */
export interface UnsupportedBlockInfo {
  /** OLX block type, e.g. 'discussion', 'video', 'problem', 'openassessment'. */
  blockType: string;
  displayName: string | null;
  /** Archive-internal source path of the block XML (or the parent vertical for inline blocks). */
  sourcePath: string;
  /** OLX url_name of the block. */
  sourceUrlName: string | null;
  /** Human context, e.g. "Section › Subsection". */
  parentContext: string;
  /** Why it could not be mapped to a supported unit. */
  reason: string;
  /** Inert, truncated snippet of the source (never executed, never large). */
  rawSnippet: string;
}

/** A single planned unit: either a valid typed unit or a preserved placeholder. */
export interface PlannedUnit {
  kind: MappedUnitKind;
  title: string;
  /** For reading/video/mcq: the builder UnitInput (validated by validateUnitPayload). */
  unitInput: UnitInput;
  /** Present when kind === 'unsupported' (also carried in the unit metadata). */
  unsupported: UnsupportedBlockInfo | null;
  /** Per-unit warnings (e.g. unresolved /static asset, downgraded video). */
  warnings: string[];
  sourcePath: string;
  sourceUrlName: string | null;
}

export interface PlannedSubsection {
  title: string;
  sourceUrlName: string | null;
  units: PlannedUnit[];
}

export interface PlannedSection {
  title: string;
  sourceUrlName: string | null;
  subsections: PlannedSubsection[];
}

/** Counts summarising a parsed import (recorded in the admin_jobs result summary). */
export interface ImportCounts {
  sections: number;
  subsections: number;
  units: number;
  readingUnits: number;
  videoUnits: number;
  mcqUnits: number;
  unsupportedUnits: number;
  staticReferences: number;
  pdfReferences: number;
  warnings: number;
}

/** The full parse+map plan for one OLX course — pure output, no database yet. */
export interface OlxImportPlan {
  courseId: string | null;
  courseOrg: string | null;
  courseRunUrlName: string | null;
  courseTitle: string | null;
  sections: PlannedSection[];
  /** De-duplicated /static references discovered across all bodies. */
  staticReferences: string[];
  pdfReferences: string[];
  /** Course-level warnings (malformed sub-structure skipped, unresolved assets, etc.). */
  warnings: string[];
  counts: ImportCounts;
}

/** Status values a Day 8 OLX import job moves through (stored in admin_jobs.status). */
export type OlxImportStatus = "validating" | "rejected" | "running" | "succeeded" | "failed";

/** The summary object persisted in admin_jobs.result. */
export interface OlxImportSummary {
  originalFilename: string | null;
  rawArchiveFileId: string | null;
  rawArchiveStored: boolean;
  outputNodeId: string | null;
  outputSlug: string | null;
  course: {
    id: string | null;
    org: string | null;
    run: string | null;
    title: string | null;
  } | null;
  counts: ImportCounts | null;
  warnings: string[];
  /** Publish-readiness snapshot recorded at import time (never auto-published). */
  readiness: {
    ok: boolean;
    errorCount: number;
    structureErrorCount: number;
    messages: string[];
  } | null;
  /** Present on rejected/failed jobs — a single safe reason. */
  rejectionReason: string | null;
}
