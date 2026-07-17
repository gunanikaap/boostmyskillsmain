// Serves an export archive's bytes to an ADMIN. Nothing else may reach them.
//
// WHY THIS ROUTE EXISTS: the archive lives in the PRIVATE `olx_archive` storage class, so
// it has no public URL, and /local-storage/[...key] deliberately serves `public/` keys
// only. Without an authenticated route an export would be unreachable from the console.
//
// A ROUTE HANDLER DOES NOT RUN app/admin/layout.tsx. The layout's requireAdmin() gate
// protects the admin PAGES; it does nothing for this file. The gate below is therefore not
// a duplicate — it is the only authorization on this path, and removing it would publish
// every export archive to anonymous callers.
//
// THE ONLY INPUT IS A JOB ID. The storage key is reached by
// jobId -> admin_jobs.result.archiveFileId -> files.storage_key, so a caller cannot name a
// file, a key or a path. Passing another job's id yields that job's archive and nothing
// else; passing anything unrecognised yields the same 404 as every other refusal, so this
// route cannot be used to probe for what exists.

import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { query } from "@/lib/db/pool";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { authorizeAdmin, findActiveUserById } from "@/lib/auth/adminAccess";
import { getOlxExportJob } from "@/lib/olx/export/jobs";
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
  context: { params: Promise<{ jobId: string }> },
): Promise<NextResponse> {
  const { jobId } = await context.params;

  // (1) Authorization, on the SAME authority as requireAdmin(): the session only supplies
  //     an id to look up, and the decision comes from the users row — role 'admin', active,
  //     not soft-deleted. Trusting getCurrentUser().role would be weaker than every admin
  //     page, because the local auth driver resolves a session without checking is_active
  //     or deleted_at: a deactivated admin would still download archives.
  //
  //     requireAdmin() itself is not used here because it redirects, which is right for a
  //     page and wrong for a download. This returns the shared 404 instead, so an
  //     unauthorized caller cannot tell an existing job from a missing one.
  const session = await getCurrentUser();
  if (!session) return notFound();
  if (!authorizeAdmin(await findActiveUserById(session.id))) return notFound();

  // (2) The job must be a real, succeeded export. A running or failed job has no archive.
  const job = await getOlxExportJob(jobId);
  if (!job || job.status !== "succeeded") return notFound();

  const fileId = job.summary?.archiveFileId;
  if (!fileId) return notFound();

  // (3) The `files` row must be live. The storage key comes from the DB, keyed by the id
  //     recorded on the job — never from the request.
  const rows = await query<{ storage_key: string; content_type: string | null }>(
    `SELECT storage_key, content_type FROM files
      WHERE id = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [fileId],
  ).catch(() => []);
  const file = rows[0];
  if (!file || file.content_type !== "application/gzip") return notFound();

  const filename = job.summary?.archiveFilename ?? `olx-export-${jobId}.tar.gz`;

  // (4) Non-local providers hand out a signed URL rather than proxying bytes. The S3 seam
  //     currently throws `not_configured`, so this degrades to the same 404 — and the day
  //     signing lands, downloads start working here with no change to this file.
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
      "Content-Type": "application/gzip",
      "Content-Length": String(body.byteLength),
      // nosniff so a browser cannot second-guess the type; `attachment` because an archive
      // is a download, never something to render. The filename is server-built from the
      // slug, so it cannot carry a header injection.
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `attachment; filename="${filename}"`,
      // An admin deliverable must never be cached by a shared proxy.
      "Cache-Control": "private, no-store",
    },
  });
}
