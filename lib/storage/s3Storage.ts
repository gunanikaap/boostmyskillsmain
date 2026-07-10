// S3-compatible provider SEAM for later Backblaze B2 use.
//
// Day 3 ships a COMPILING STUB only: no SDK dependency, no network, no
// credentials. It reads its config from B2_* env vars and, when selected but not
// configured, fails clearly with StorageError('not_configured'). The real
// implementation (multipart upload, presigned GET) is a later day — the point
// today is a stable interface the app can target without connecting to B2.

import { StorageError, type StorageProvider, type StoredFileMeta } from "./types";

export interface S3Config {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function readS3ConfigFromEnv(): S3Config | null {
  const endpoint = process.env.B2_ENDPOINT ?? "";
  const bucket = process.env.B2_BUCKET ?? "";
  const region = process.env.B2_REGION ?? "";
  const accessKeyId = process.env.B2_ACCESS_KEY_ID ?? "";
  const secretAccessKey = process.env.B2_SECRET_ACCESS_KEY ?? "";
  if (!endpoint || !bucket || !region || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, bucket, region, accessKeyId, secretAccessKey };
}

export class S3StorageProvider implements StorageProvider {
  private readonly config: S3Config | null;

  constructor(config: S3Config | null = readS3ConfigFromEnv()) {
    this.config = config;
  }

  /** True only when all B2_* env vars are present. */
  isConfigured(): boolean {
    return this.config !== null;
  }

  private requireConfig(): S3Config {
    if (!this.config) {
      throw new StorageError(
        "not_configured",
        "S3/Backblaze B2 storage is selected but not configured (set B2_* env vars).",
      );
    }
    return this.config;
  }

  // NOTE: the stub methods omit their (unused) parameters — TypeScript allows an
  // implementer to declare fewer parameters than the interface. Each fails fast
  // via requireConfig() until the real B2 client lands on a later day.
  async putObject(): Promise<StoredFileMeta> {
    this.requireConfig();
    throw new StorageError("not_configured", "S3 putObject is not implemented yet.");
  }

  getPublicUrl(key: string): string {
    const cfg = this.requireConfig();
    return `${cfg.endpoint.replace(/\/$/, "")}/${cfg.bucket}/${key}`;
  }

  async getSignedReadUrl(): Promise<string> {
    this.requireConfig();
    throw new StorageError("not_configured", "S3 getSignedReadUrl is not implemented yet.");
  }

  async deleteObject(): Promise<void> {
    this.requireConfig();
    throw new StorageError("not_configured", "S3 deleteObject is not implemented yet.");
  }

  async getFileMetadata(): Promise<StoredFileMeta | null> {
    this.requireConfig();
    throw new StorageError("not_configured", "S3 getFileMetadata is not implemented yet.");
  }
}
