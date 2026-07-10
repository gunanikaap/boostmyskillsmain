// OLX `/static/*` -> planned storage-key mapping — PURE logic, only node builtin
// imports (node:path, node:crypto) and NO relative value imports, so the
// node-based test runner imports it directly (same discipline as filePolicy.ts).
//
// This is the seam the storage/static smoke test and the OLX smoke report share.
// It does NOT upload anything and does NOT make anything public: it deterministically
// plans WHERE an OLX `/static/foo.pdf` reference WOULD live and under WHAT access
// policy, using the same safe-key rules as the real uploader. Reading PDFs map to
// a PRIVATE (signed-URL) policy by default; only image banners would be public.

import path from "node:path";
import { createHash } from "node:crypto";

export type PlannedPolicy = "public" | "private";

export interface PlannedAsset {
  /** The original OLX reference, e.g. "/static/MC03-Reading.pdf". */
  sourceRef: string;
  /** Safe, deterministic planned object key (never the raw filename verbatim). */
  plannedKey: string;
  /** Access policy: private (signed) unless it is an explicitly public class. */
  policy: PlannedPolicy;
  contentType: string;
}

/** Reduce an untrusted static reference to a safe basename (no dirs, no traversal). */
function safeBasename(ref: string): string {
  // Take the last path segment; strip any traversal/dir components entirely.
  const last = String(ref).split(/[\\/]/).pop() ?? "";
  let safe = last.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
  if (safe.length === 0) safe = "asset";
  if (safe.length > 96) safe = safe.slice(-96).replace(/^\.+/, "") || "asset";
  return safe;
}

function contentTypeFor(ext: string): { contentType: string; policy: PlannedPolicy } {
  switch (ext.toLowerCase()) {
    case ".pdf":
      return { contentType: "application/pdf", policy: "private" };
    case ".png":
      return { contentType: "image/png", policy: "public" };
    case ".jpg":
    case ".jpeg":
      return { contentType: "image/jpeg", policy: "public" };
    case ".webp":
      return { contentType: "image/webp", policy: "public" };
    default:
      // Unknown -> treat as an opaque private download (fail safe, never public).
      return { contentType: "application/octet-stream", policy: "private" };
  }
}

/**
 * Plan a safe storage key for an OLX `/static/*` reference under a credential.
 *
 *   /static/example.pdf  ->  courses/<credential-slug>/assets/example-<hash>.pdf
 *
 * The hash is a deterministic short SHA-256 of the credential slug + source ref,
 * so the same reference always maps to the same key (testable, collision-averse)
 * without ever using the raw filename verbatim. Traversal segments (`..`, leading
 * dots, absolute/drive/scheme prefixes) are stripped, and the result is verified
 * to resolve strictly inside the credential's asset prefix.
 */
export function planStorageKeyForStaticAsset(
  credentialSlug: string,
  sourceRef: string,
): PlannedAsset {
  const slug = String(credentialSlug)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "credential";

  const base = safeBasename(sourceRef);
  const ext = path.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  const { contentType, policy } = contentTypeFor(ext);

  const hash = createHash("sha256")
    .update(`${slug}:${sourceRef}`)
    .digest("hex")
    .slice(0, 10);

  const prefix = `courses/${slug}/assets`;
  const plannedKey = `${prefix}/${stem}-${hash}${ext}`;

  // Defence in depth: the planned key must resolve inside the credential prefix.
  const resolvedPrefix = path.posix.resolve("/", prefix);
  const resolvedKey = path.posix.resolve("/", plannedKey);
  if (
    plannedKey.includes("..") ||
    plannedKey.includes(":") ||
    plannedKey.includes("\\") ||
    !resolvedKey.startsWith(resolvedPrefix + "/")
  ) {
    throw new Error("planStorageKeyForStaticAsset: unsafe planned key");
  }

  return { sourceRef, plannedKey, policy, contentType };
}
