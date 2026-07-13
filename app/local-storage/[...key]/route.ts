// Serves PUBLIC objects held by the local storage provider.
//
// lib/storage/localStorage.ts hands out `/local-storage/<key>` as an object's
// public URL, but nothing ever served that path — an uploaded banner was stored
// correctly and then 404'd in the browser. (Recorded as a known hole in
// docs/ai-findings/day3_codex_review.md: "No local serving route for public or
// signed URLs was found.") Day 6 needs banners to render, so it closes it.
//
// This is a DEV/local-provider route: with STORAGE_PROVIDER=s3 the objects live in
// the bucket and are served by it, so this route stands down.
//
// SECURITY — the storage root holds private objects too (reading PDFs, OLX
// archives, certificate PDFs), so serving from it needs care. Four independent
// gates, any one of which is sufficient to refuse:
//
//   1. the key must start with `public/` — private keys are never served here;
//   2. resolveObjectPath() re-runs assertSafeKey() + isWithinRoot(), so `..`,
//      absolute paths, backslashes, drive letters and control characters cannot
//      escape the configured root;
//   3. the key must exist as a NON-deleted row in `files` — an object that was
//      never registered (or was soft-deleted) is not served even if bytes remain
//      on disk;
//   4. the stored content type must be one of the three allowed image types, so a
//      hostile object could not be served as HTML/JS and become stored XSS.
//
// `X-Content-Type-Options: nosniff` stops the browser second-guessing (4).

import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { query } from "@/lib/db/pool";
import { resolveObjectPath } from "@/lib/storage/filePolicy";
import { DEFAULT_LOCAL_STORAGE_ROOT, resolveStorageProviderName } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Only these may ever be returned by this route (banner is the sole public class). */
const SERVABLE_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function notFound(): NextResponse {
  // One shared response: an unknown key, a private key, a deleted file and a
  // disallowed type are indistinguishable to a caller.
  return new NextResponse("Not found", { status: 404 });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ key: string[] }> },
): Promise<NextResponse> {
  if (resolveStorageProviderName() !== "local") return notFound();

  const { key: segments } = await context.params;
  const key = (segments ?? []).join("/");

  // (1) public objects only.
  if (!key.startsWith("public/")) return notFound();

  // (2) path safety, re-checked here and not inherited from the caller.
  const root = process.env.LOCAL_STORAGE_ROOT ?? DEFAULT_LOCAL_STORAGE_ROOT;
  const resolved = resolveObjectPath(root, key);
  if (!resolved.ok) return notFound();

  // (3) the object must be a live, registered file.
  const rows = await query<{ content_type: string | null }>(
    `SELECT content_type FROM files
      WHERE storage_key = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [key],
  );
  const contentType = rows[0]?.content_type ?? "";
  if (!rows[0]) return notFound();

  // (4) images only.
  if (!SERVABLE_CONTENT_TYPES.has(contentType)) return notFound();

  let body: Buffer;
  try {
    body = await readFile(resolved.path);
  } catch {
    return notFound(); // missing on disk — never surface the fs error or the path
  }

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(body.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      "Cache-Control": "public, max-age=300",
    },
  });
}
