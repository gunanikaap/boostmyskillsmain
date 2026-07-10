// Storage abstraction — shared types + the typed domain error. Providers (local
// dev, S3-compatible/Backblaze B2 seam) implement `StorageProvider`; file
// metadata is persisted through a `FileMetadataStore` (the DB-backed store lives
// in fileMetadata.ts, the app wires it in index.ts).

import type { FileClass, FilePolicy, PolicyCode } from "./filePolicy";

export type StorageErrorCode =
  | PolicyCode
  | "not_configured"
  | "io_error"
  | "invalid_provider"
  | "private_key";

/** Typed, safe-to-surface storage error (no filesystem paths / secrets leak through it). */
export class StorageError extends Error {
  readonly code: StorageErrorCode;
  constructor(code: StorageErrorCode, message?: string) {
    super(message ?? code);
    this.name = "StorageError";
    this.code = code;
  }
}

export interface PutObjectInput {
  fileClass: FileClass;
  /** Untrusted original filename — normalised/never used verbatim as a key. */
  filename: string;
  contentType: string;
  body: Uint8Array;
  /** Optional owning content node (content_nodes.id). */
  nodeId?: string | null;
}

export interface StoredFileMeta {
  id: string;
  nodeId: string | null;
  storageKey: string;
  policy: FilePolicy;
  contentType: string;
  byteSize: number;
  publicUrl: string | null;
  createdAt: string;
}

/** Metadata persistence seam (the existing `files` table backs the real one). */
export interface FileMetadataStore {
  save(input: {
    nodeId: string | null;
    storageKey: string;
    policy: FilePolicy;
    contentType: string;
    byteSize: number;
    publicUrl: string | null;
    fileClass: FileClass;
  }): Promise<StoredFileMeta>;
  get(id: string): Promise<StoredFileMeta | null>;
  markDeletedByKey(storageKey: string): Promise<void>;
}

export interface StorageProvider {
  putObject(input: PutObjectInput): Promise<StoredFileMeta>;
  getPublicUrl(key: string): string;
  getSignedReadUrl(key: string, expiresInSeconds: number): Promise<string>;
  deleteObject(key: string): Promise<void>;
  getFileMetadata(fileId: string): Promise<StoredFileMeta | null>;
}
