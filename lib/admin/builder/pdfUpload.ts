// Day 9+ — PDF unit upload. Mirrors lib/admin/content/bannerUpload.ts.
//
// Nothing about file handling is reinvented: lib/storage already builds the safe key,
// refuses traversal/drive-letter/control-character keys, enforces the file-class policy
// and writes the `files` row. This adds the gates specific to a learner-facing PDF:
//
//   1. admin only (requireAdminActor — re-checked against users.role);
//   2. MAGIC-BYTE verification — a browser's Content-Type is an assertion, not evidence,
//      so an .exe renamed to .pdf is rejected on its bytes, not its name;
//   3. the PRIVATE `reading_pdf` file class (never `banner`, which is public) — a course
//      PDF must not become world-readable by being stored in the wrong class.
//
// The unit stores only the returned `files` row id. It never stores a URL or a storage
// key, so the bytes are reachable only through the enrolment-checked serving route.

import { getStorageProvider } from "@/lib/storage";
import { StorageError } from "@/lib/storage/types";
import { requireAdminActor } from "@/lib/admin/content/guard";
import type { AdminResult } from "@/lib/admin/content/types";

/** Stricter than filePolicy's 25 MB `reading_pdf` ceiling, which stays as the backstop. */
export const PDF_MAX_BYTES = 25 * 1024 * 1024;

export interface UnitPdfUploadResult {
  fileId: string;
  filename: string;
  byteSize: number;
}

/** `%PDF-` — every conforming PDF starts with this signature. */
function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

export async function uploadUnitPdf(
  actorId: string | null,
  input: { filename: string; contentType: string; bytes: Uint8Array },
): Promise<AdminResult<UnitPdfUploadResult>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  if (input.bytes.byteLength === 0) {
    return { ok: false, code: "invalid_input", fieldErrors: { pdf: "The PDF was empty." } };
  }
  if (input.bytes.byteLength > PDF_MAX_BYTES) {
    return {
      ok: false,
      code: "invalid_input",
      fieldErrors: { pdf: `The PDF must be ${Math.floor(PDF_MAX_BYTES / (1024 * 1024))} MB or smaller.` },
    };
  }
  // Bytes decide, not the declared type or the extension.
  if (!looksLikePdf(input.bytes)) {
    return {
      ok: false,
      code: "invalid_input",
      fieldErrors: { pdf: "That file is not a PDF." },
    };
  }

  try {
    const stored = await getStorageProvider().putObject({
      // PRIVATE class. The learner reaches it only via the enrolment-checked route.
      fileClass: "reading_pdf",
      // A neutral, server-chosen name — the raw upload name never becomes the key.
      filename: "unit.pdf",
      contentType: "application/pdf",
      body: input.bytes,
      nodeId: null,
    });
    return {
      ok: true,
      value: {
        fileId: stored.id,
        // Display text only, capped. Never used as a path or a key.
        filename: String(input.filename ?? "").slice(0, 200) || "unit.pdf",
        byteSize: stored.byteSize ?? input.bytes.byteLength,
      },
    };
  } catch (err) {
    const code = err instanceof StorageError ? err.code : "io_error";
    return {
      ok: false,
      code: "storage_failed",
      fieldErrors: { pdf: `The PDF could not be stored (${code}).` },
    };
  }
}
