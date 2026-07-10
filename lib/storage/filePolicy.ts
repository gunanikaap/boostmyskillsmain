// File-policy + object-key safety — PURE logic with only node builtin value
// imports (node:path, node:crypto) and NO relative value imports, so the
// node-based test runner imports it directly as real code (same discipline as
// lib/auth/roles.ts). This is the security-critical core of the storage layer:
// every unsafe filename / traversal / oversize / disallowed-content-type case
// is decided here and reused by every provider.

import path from "node:path";
import { randomUUID } from "node:crypto";

export type FilePolicy = "public" | "private";

/** Known file classes. Public files are world-readable; private need a signed URL. */
export type FileClass =
  | "banner" // public
  | "reading_pdf"
  | "certificate_pdf"
  | "olx_archive"
  | "migration_archive"
  | "migration_report";

export type PolicyCode =
  | "unknown_file_class"
  | "empty_file"
  | "too_large"
  | "content_type_not_allowed"
  | "unsafe_filename"
  | "unsafe_key"
  | "outside_root";

export interface PolicyRule {
  policy: FilePolicy;
  contentTypes: readonly string[];
  maxBytes: number;
}

const MB = 1024 * 1024;

export const FILE_CLASS_RULES: Readonly<Record<FileClass, PolicyRule>> = {
  banner: {
    policy: "public",
    contentTypes: ["image/png", "image/jpeg", "image/webp"],
    maxBytes: 5 * MB,
  },
  reading_pdf: { policy: "private", contentTypes: ["application/pdf"], maxBytes: 25 * MB },
  certificate_pdf: { policy: "private", contentTypes: ["application/pdf"], maxBytes: 10 * MB },
  olx_archive: {
    policy: "private",
    contentTypes: ["application/zip", "application/x-tar", "application/gzip"],
    maxBytes: 500 * MB,
  },
  migration_archive: {
    policy: "private",
    contentTypes: ["application/zip", "application/x-tar", "application/gzip"],
    maxBytes: 500 * MB,
  },
  migration_report: {
    policy: "private",
    contentTypes: ["application/json", "text/plain", "text/csv"],
    maxBytes: 25 * MB,
  },
};

export function isFileClass(value: unknown): value is FileClass {
  return typeof value === "string" && value in FILE_CLASS_RULES;
}

/**
 * Reduce an untrusted client filename to a safe basename: strip any directory
 * component, allow only [A-Za-z0-9._-], drop leading dots (no dotfiles / no
 * "..") and cap the length. Never used verbatim as a key — see buildObjectKey.
 */
export function sanitizeFilename(name: string): string {
  const base = String(name).split(/[\\/]/).pop() ?? "";
  let safe = base.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
  if (safe.length === 0) safe = "file";
  if (safe.length > 128) safe = safe.slice(-128).replace(/^\.+/, "") || "file";
  return safe;
}

/** Reject keys that could escape the storage root or inject a path. */
export function assertSafeKey(key: string): { ok: true } | { ok: false; code: PolicyCode } {
  if (typeof key !== "string" || key.length === 0) return { ok: false, code: "unsafe_key" };
  if (key.includes("..")) return { ok: false, code: "unsafe_key" };
  if (key.includes("\\")) return { ok: false, code: "unsafe_key" };
  if (key.startsWith("/")) return { ok: false, code: "unsafe_key" };
  if (/[\0-\x1f]/.test(key)) return { ok: false, code: "unsafe_key" };
  // A Windows drive/UNC or scheme-like prefix ("c:", "file:") must never appear.
  if (/^[A-Za-z]:/.test(key) || key.includes(":")) return { ok: false, code: "unsafe_key" };
  return { ok: true };
}

/** Build a safe, collision-resistant object key. Never uses the raw filename verbatim. */
export function buildObjectKey(
  fileClass: FileClass,
  filename: string,
): { ok: true; key: string; policy: FilePolicy } | { ok: false; code: PolicyCode } {
  if (!isFileClass(fileClass)) return { ok: false, code: "unknown_file_class" };
  const safeName = sanitizeFilename(filename);
  const { policy } = FILE_CLASS_RULES[fileClass];
  const key = `${policy}/${fileClass}/${randomUUID()}-${safeName}`;
  const safety = assertSafeKey(key);
  if (!safety.ok) return { ok: false, code: "unsafe_filename" };
  return { ok: true, key, policy };
}

/** Validate an upload against its file-class policy (content type + size). */
export function validateUpload(input: {
  fileClass: FileClass;
  contentType: string;
  byteSize: number;
}): { ok: true; policy: FilePolicy } | { ok: false; code: PolicyCode } {
  if (!isFileClass(input.fileClass)) return { ok: false, code: "unknown_file_class" };
  const rule = FILE_CLASS_RULES[input.fileClass];
  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    return { ok: false, code: "empty_file" };
  }
  if (input.byteSize > rule.maxBytes) return { ok: false, code: "too_large" };
  if (!rule.contentTypes.includes(input.contentType)) {
    return { ok: false, code: "content_type_not_allowed" };
  }
  return { ok: true, policy: rule.policy };
}

/** True when `target` resolves to `root` itself or something strictly inside it. */
export function isWithinRoot(root: string, target: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === resolvedRoot || resolved.startsWith(resolvedRoot + path.sep);
}

/** Resolve a key to an absolute path, guaranteed to stay inside the storage root. */
export function resolveObjectPath(
  root: string,
  key: string,
): { ok: true; path: string } | { ok: false; code: PolicyCode } {
  const safety = assertSafeKey(key);
  if (!safety.ok) return safety;
  const target = path.join(path.resolve(root), key);
  if (!isWithinRoot(root, target)) return { ok: false, code: "outside_root" };
  return { ok: true, path: target };
}
