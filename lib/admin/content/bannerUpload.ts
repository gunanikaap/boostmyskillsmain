// Admin banner upload (Step 9) — goes through the Day 3 storage adapter.
//
// Nothing about file handling is reinvented here. lib/storage already:
//   - generates the key (`public/banner/<uuid>-<sanitised-name>`) so the raw
//     uploaded filename is NEVER the storage key;
//   - refuses traversal / drive-letter / control-character keys;
//   - enforces the file-class policy (public, png|jpeg|webp);
//   - persists the `files` row (storage_key, public_url, content_type, byte_size).
//
// This module adds the Day 6 gate on top:
//   1. admin only (requireAdminActor — re-checked against users.role);
//   2. a 2 MB cap, stricter than filePolicy's 5 MB (which stays as a backstop);
//   3. MAGIC-BYTE verification — a client's Content-Type is an assertion, not
//      evidence, so the declared type must match the actual bytes.
//
// On success the file id is recorded in content_nodes.metadata.bannerFileId AND the
// public URL is mirrored into the existing banner_url column, which is what makes
// the banner appear on the learner cards with no component change at all.
//
// FAILS SAFE: a rejected or failed upload leaves the node exactly as it was. The
// content itself is never lost because of a bad image.

import { getStorageProvider } from "@/lib/storage";
import { StorageError, type StorageProvider } from "@/lib/storage/types";
import { withTransaction } from "@/lib/db/tx";
import { requireAdminActor } from "./guard";
import { recordAuditEvent, type AuditEntityType } from "./audit";
import { getNodeById, updateNodeFields } from "./nodes";
import { bannerRejectionMessage, validateBanner, type BannerContentType } from "./validators";
import type { AdminNode, AdminNodeType, AdminResult } from "./types";

export interface BannerUploadInput {
  nodeType: AdminNodeType;
  nodeId: string;
  filename: string;
  /** The browser-declared type. Verified against the bytes — never trusted alone. */
  contentType: string;
  bytes: Uint8Array;
}

export interface BannerUploadResult {
  node: AdminNode;
  fileId: string;
  publicUrl: string;
}

export async function uploadBanner(
  actorId: string | null,
  input: BannerUploadInput,
): Promise<AdminResult<BannerUploadResult>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const node = await getNodeById(input.nodeType, input.nodeId);
  if (!node) return { ok: false, code: "not_found" };

  // Server-side validation: size, allowed type, and bytes-match-type.
  const validation = validateBanner({ contentType: input.contentType, bytes: input.bytes });
  if (!validation.ok) {
    return {
      ok: false,
      code: "banner_rejected",
      fieldErrors: { banner: bannerRejectionMessage(validation.code) },
    };
  }

  // The stored name is derived from the DETECTED type, never from the raw upload.
  // buildObjectKey() sanitises and prefixes a uuid anyway, but this way the client's
  // filename has no influence on the key at all — not even on its extension.
  const generatedName = `banner${EXTENSION_FOR[validation.contentType]}`;

  // Store through the adapter. It builds the safe key and writes the `files` row.
  const provider = getStorageProvider();
  let stored;
  try {
    stored = await provider.putObject({
      fileClass: "banner",
      filename: generatedName,
      contentType: validation.contentType, // the SNIFFED type, not the claimed one
      body: input.bytes,
      nodeId: node.id,
    });
  } catch (err) {
    // StorageError is already safe to surface by code; anything else stays opaque.
    const code = err instanceof StorageError ? err.code : "io_error";
    return {
      ok: false,
      code: "storage_failed",
      fieldErrors: { banner: `The banner could not be stored (${code}).` },
    };
  }

  if (!stored.publicUrl) {
    // A banner is a public file class; no public URL means the policy changed
    // under us. Refuse rather than record a reference that cannot render, and
    // remove the object we just wrote.
    await compensate(provider, stored.storageKey);
    return {
      ok: false,
      code: "storage_failed",
      fieldErrors: { banner: "The banner was stored without a public URL." },
    };
  }

  // The object now exists in storage but the content node does not reference it
  // yet. If this transaction fails, the object would be orphaned — so on failure
  // we compensate by deleting it (the adapter's deleteObject also soft-deletes the
  // `files` row, so neither the bytes nor the metadata are left dangling).
  let updated: AdminNode | null;
  try {
    updated = await withTransaction(async (tx) => {
      const next = await updateNodeFields(
        input.nodeType,
        node.id,
        // Shallow-merged into the existing metadata (`cn.metadata || $n::jsonb`),
        // so an existing author/other key is preserved, not replaced.
        { metadata: { bannerFileId: stored.id }, bannerUrl: stored.publicUrl },
        tx,
      );
      if (!next) return null;

      await recordAuditEvent(
        actor.value.id,
        "banner_uploaded",
        input.nodeType as AuditEntityType,
        node.id,
        {
          // Safe metadata only: no bytes, no original filename, no learner data.
          file_id: stored.id,
          content_type: stored.contentType,
          byte_size: stored.byteSize,
        },
        tx,
      );
      return next;
    });
  } catch {
    await compensate(provider, stored.storageKey);
    return {
      ok: false,
      code: "storage_failed",
      fieldErrors: { banner: "The banner could not be saved. The content was not changed." },
    };
  }

  if (!updated) {
    await compensate(provider, stored.storageKey);
    return { ok: false, code: "not_found" };
  }

  return {
    ok: true,
    value: { node: updated, fileId: stored.id, publicUrl: stored.publicUrl },
  };
}

const EXTENSION_FOR: Record<BannerContentType, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

/**
 * Best-effort removal of an object we stored but could not reference. Never throws:
 * the caller is already returning a failure, and a cleanup error must not mask it.
 * A failed compensation leaves an unreferenced object in storage — harmless (it is
 * unreachable: the serving route only serves keys with a live `files` row) but
 * recorded as a known limitation in the completion note.
 */
async function compensate(provider: StorageProvider, storageKey: string): Promise<void> {
  try {
    await provider.deleteObject(storageKey);
  } catch {
    // swallow — surfacing the original failure matters more
  }
}
