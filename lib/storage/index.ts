// Storage provider selector. STORAGE_PROVIDER=local (default) | s3.
//
//   local -> LocalStorageProvider under LOCAL_STORAGE_ROOT (default .local-storage),
//            metadata persisted in the existing `files` table.
//   s3    -> S3StorageProvider seam (Backblaze B2). Fails clearly with
//            StorageError('not_configured') until B2_* env vars are set.

import { LocalStorageProvider } from "./localStorage";
import { S3StorageProvider } from "./s3Storage";
import { DbFileMetadataStore } from "./fileMetadata";
import { StorageError, type StorageProvider } from "./types";

export const DEFAULT_LOCAL_STORAGE_ROOT = ".local-storage";

/**
 * Resolve the configured provider name. FAILS CLOSED: unset/blank/`local` use the
 * local dev default and exact `s3` selects the S3/B2 seam, but ANY other explicit
 * value throws `StorageError('invalid_provider')` rather than silently falling
 * back to local storage (which could lose uploads / bypass the intended backend).
 * Only whitespace-trim + lowercase are normalised — no fuzzy/partial matching.
 */
export function resolveStorageProviderName(): "local" | "s3" {
  const raw = (process.env.STORAGE_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "" || raw === "local") return "local";
  if (raw === "s3") return "s3";
  throw new StorageError(
    "invalid_provider",
    `Unknown STORAGE_PROVIDER "${raw}" (expected "local" or "s3").`,
  );
}

let cached: StorageProvider | undefined;

export function getStorageProvider(): StorageProvider {
  if (cached) return cached;
  cached =
    resolveStorageProviderName() === "s3"
      ? new S3StorageProvider()
      : new LocalStorageProvider({
          root: process.env.LOCAL_STORAGE_ROOT ?? DEFAULT_LOCAL_STORAGE_ROOT,
          store: new DbFileMetadataStore(),
        });
  return cached;
}

export { LocalStorageProvider } from "./localStorage";
export { S3StorageProvider } from "./s3Storage";
export { DbFileMetadataStore } from "./fileMetadata";
export { StorageError } from "./types";
export type { StorageProvider, StoredFileMeta, PutObjectInput, FileMetadataStore } from "./types";
