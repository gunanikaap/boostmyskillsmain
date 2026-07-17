// Serves a PDF unit's bytes to an ADMIN, for authoring preview.
//
// WHY THIS EXISTS: the learner route (/learn/[slug]/[unitId]/pdf) gates on ENROLMENT, which
// is right for a learner and useless for an author — an admin is not enrolled in the course
// they are building, so that route 404s them. Without this, an admin could upload a PDF and
// then had no way whatsoever to look at it: the builder showed only the filename as text.
// "Upload a file you can never see" is not an authoring tool.
//
// A ROUTE HANDLER DOES NOT RUN app/admin/layout.tsx. The layout's requireAdmin() protects
// the admin PAGES and does nothing for this file, so the gate below is the ONLY
// authorization on this path — not a duplicate of it.
//
// SCOPE: an admin may preview any unit's PDF, including on a draft or hidden course. That
// is deliberate and is not a visibility hole: authoring the content is precisely what an
// admin does, and every /admin page already shows them draft content. What this route
// deliberately does NOT do is take a file id, a storage key or a path from the caller — the
// only input is a unit id, resolved through content_nodes -> files.

import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { query } from "@/lib/db/pool";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { authorizeAdmin, findActiveUserById } from "@/lib/auth/adminAccess";
import { readPdfContent, readUnitType } from "@/lib/player/unitContent";
import { resolveObjectPath } from "@/lib/storage/filePolicy";
import {
  DEFAULT_LOCAL_STORAGE_ROOT,
  getStorageProvider,
  resolveStorageProviderName,
} from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One shared refusal: every failure is indistinguishable from the outside. */
function notFound(): NextResponse {
  return new NextResponse("Not found", { status: 404 });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ unitId: string }> },
): Promise<NextResponse> {
  const { unitId } = await context.params;

  // (1) Authorization on the SAME authority as requireAdmin(): the session supplies only an
  //     id to look up, and the decision comes from the users row — role 'admin', active, not
  //     soft-deleted. Trusting getCurrentUser().role would be weaker, because the local auth
  //     driver resolves a session without checking is_active or deleted_at.
  const session = await getCurrentUser();
  if (!session) return notFound();
  if (!authorizeAdmin(await findActiveUserById(session.id))) return notFound();

  // (2) The unit must exist and really be a PDF unit naming a file.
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

  // (3) The `files` row must be live and genuinely a PDF. The storage key comes from the
  //     database, keyed by the id in the unit's metadata — never from the request.
  const fileRows = await query<{ storage_key: string; content_type: string | null }>(
    `SELECT storage_key, content_type FROM files
      WHERE id = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [pdf.fileId],
  ).catch(() => []);
  const file = fileRows[0];
  if (!file || file.content_type !== "application/pdf") return notFound();

  // (4) Non-local providers hand out a signed URL rather than proxying bytes. The S3 seam
  //     currently throws `not_configured`, so this degrades to the same 404 — and the day
  //     signing lands, previews start working here with no change to this file.
  if (resolveStorageProviderName() !== "local") {
    try {
      const signed = await getStorageProvider().getSignedReadUrl(file.storage_key, 300);
      return NextResponse.redirect(signed, 302);
    } catch {
      return notFound();
    }
  }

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
      // built-in viewer, which is the entire point of a preview.
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      // Private course material must never be cached by a shared proxy.
      "Cache-Control": "private, no-store",
    },
  });
}
