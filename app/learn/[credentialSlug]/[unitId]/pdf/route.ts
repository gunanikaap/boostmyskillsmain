// Serves a PDF unit's bytes to an ENROLLED learner. Nothing else may reach them.
//
// WHY THIS ROUTE EXISTS: a course PDF lives in the PRIVATE `reading_pdf` storage class, so
// it has no public URL, and /local-storage/[...key] deliberately serves `public/` image
// keys only. Without an authenticated route a PDF unit would either be unreachable or
// would have to be made public — which would hand every course PDF to the internet.
//
// AUTHORIZATION — the identity is ALWAYS server-derived and the unit is re-resolved from
// the URL. There is no parameter through which a caller could name a file, a storage key,
// or another learner. Every gate must pass:
//
//   1. signed in (auth adapter — never a client-supplied id);
//   2. the credential resolves from its slug AND is effectively visible (the shared
//      ancestor-visibility authority, so a draft/hidden course is not readable);
//   3. the learner is ENROLLED in that credential (Day 3 service);
//   4. the unit is effectively visible AND sits on the exact authored path inside THAT
//      credential — this is the IDOR gate: a unit id from a different credential, or a
//      unit reached by a rogue shortcut edge, is refused even for an enrolled learner;
//   5. the unit really is a `pdf` unit and its metadata names a file;
//   6. the `files` row is live (not soft-deleted) and is genuinely a PDF.
//
// Every refusal returns the SAME 404, so a caller cannot distinguish "not enrolled" from
// "no such unit" from "not a PDF" and use this route to enumerate content.

import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { query } from "@/lib/db/pool";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { getPublishedCredentialBySlug } from "@/lib/db/content";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { isNodeEffectivelyVisible } from "@/lib/content/visibility";
import { unitHasExactPathInCredential } from "@/lib/content/hierarchyIntegrity";
import { readPdfContent, readUnitType } from "@/lib/player/unitContent";
import { resolveObjectPath } from "@/lib/storage/filePolicy";
import { DEFAULT_LOCAL_STORAGE_ROOT, resolveStorageProviderName } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One shared refusal: every failure is indistinguishable from the outside. */
function notFound(): NextResponse {
  return new NextResponse("Not found", { status: 404 });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ credentialSlug: string; unitId: string }> },
): Promise<NextResponse> {
  const { credentialSlug, unitId } = await context.params;

  // (1) identity, server-derived.
  const user = await getCurrentUser();
  if (!user) return notFound();

  // (2) the credential must exist and be learner-visible (this query already applies the
  //     ancestor-visibility rule, so it cannot disagree with the catalogue).
  const credential = await getPublishedCredentialBySlug(credentialSlug);
  if (!credential) return notFound();

  // (3) enrolment.
  if (!(await isUserEnrolledInCredential(user.id, credential.id))) return notFound();

  // (4) THE IDOR GATE: the unit must be visible AND on the exact authored path inside THIS
  //     credential. Without the path check, an enrolled learner could pass any unit id and
  //     read a PDF belonging to a course they are not enrolled in.
  if (!(await isNodeEffectivelyVisible(unitId))) return notFound();
  if (!(await unitHasExactPathInCredential(credential.id, unitId))) return notFound();

  // (5) the unit is a PDF unit and names a file.
  let rows: Array<{ metadata: unknown }>;
  try {
    rows = await query<{ metadata: unknown }>(
      `SELECT metadata FROM content_nodes
        WHERE id = $1 AND node_type = 'unit' AND deleted_at IS NULL
        LIMIT 1`,
      [unitId],
    );
  } catch {
    return notFound(); // malformed uuid must not leak a database error
  }
  const metadata = rows[0]?.metadata;
  if (!metadata || readUnitType(metadata) !== "pdf") return notFound();
  const pdf = readPdfContent(metadata);
  if (!pdf) return notFound();

  // (6) the file row must be live and actually a PDF. The storage key comes from the
  //     `files` table keyed by the id in the unit's metadata — never from the request.
  const fileRows = await query<{ storage_key: string; content_type: string | null }>(
    `SELECT storage_key, content_type FROM files
      WHERE id = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [pdf.fileId],
  ).catch(() => []);
  const file = fileRows[0];
  if (!file || file.content_type !== "application/pdf") return notFound();

  // S3/B2 would serve via a signed URL; the local provider streams from disk.
  if (resolveStorageProviderName() !== "local") return notFound();

  const root = process.env.LOCAL_STORAGE_ROOT ?? DEFAULT_LOCAL_STORAGE_ROOT;
  const resolved = resolveObjectPath(root, file.storage_key);
  if (!resolved.ok) return notFound();

  let body: Buffer;
  try {
    body = await readFile(resolved.path);
  } catch {
    return notFound(); // missing on disk — never surface the error or the path
  }

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(body.byteLength),
      // nosniff so a browser cannot second-guess the type; `inline` so it opens in the
      // built-in viewer rather than downloading.
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      // A learner's private material must never be cached by a shared proxy.
      "Cache-Control": "private, no-store",
    },
  });
}
