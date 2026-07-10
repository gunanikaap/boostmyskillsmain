// DB-backed file metadata store — persists through the EXISTING Day 1 `files`
// table (no schema change). The file's policy + class are kept in files.metadata
// (jsonb) so the lean Day 1 columns are untouched.

import { query } from "@/lib/db/pool";
import type { FileClass, FilePolicy } from "./filePolicy";
import type { FileMetadataStore, StoredFileMeta } from "./types";

interface FileRow {
  id: string;
  node_id: string | null;
  storage_key: string;
  public_url: string | null;
  content_type: string | null;
  byte_size: string | number | null;
  metadata: { policy?: string; file_class?: string } | null;
  created_at: string;
}

function toMeta(row: FileRow): StoredFileMeta {
  return {
    id: row.id,
    nodeId: row.node_id,
    storageKey: row.storage_key,
    policy: (row.metadata?.policy === "public" ? "public" : "private") as FilePolicy,
    contentType: row.content_type ?? "application/octet-stream",
    byteSize: row.byte_size == null ? 0 : Number(row.byte_size),
    publicUrl: row.public_url,
    createdAt: row.created_at,
  };
}

export class DbFileMetadataStore implements FileMetadataStore {
  async save(input: {
    nodeId: string | null;
    storageKey: string;
    policy: FilePolicy;
    contentType: string;
    byteSize: number;
    publicUrl: string | null;
    fileClass: FileClass;
  }): Promise<StoredFileMeta> {
    const kind = input.fileClass.includes("pdf")
      ? "pdf"
      : input.fileClass === "banner"
        ? "image"
        : "archive";
    const rows = await query<FileRow>(
      `INSERT INTO files
         (node_id, kind, storage_key, public_url, content_type, byte_size, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING id, node_id, storage_key, public_url, content_type, byte_size, metadata, created_at`,
      [
        input.nodeId,
        kind,
        input.storageKey,
        input.publicUrl,
        input.contentType,
        input.byteSize,
        JSON.stringify({ policy: input.policy, file_class: input.fileClass }),
      ],
    );
    return toMeta(rows[0]);
  }

  async get(id: string): Promise<StoredFileMeta | null> {
    const rows = await query<FileRow>(
      `SELECT id, node_id, storage_key, public_url, content_type, byte_size, metadata, created_at
         FROM files WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [id],
    );
    return rows[0] ? toMeta(rows[0]) : null;
  }

  async markDeletedByKey(storageKey: string): Promise<void> {
    await query(
      `UPDATE files SET deleted_at = now() WHERE storage_key = $1 AND deleted_at IS NULL`,
      [storageKey],
    );
  }
}
