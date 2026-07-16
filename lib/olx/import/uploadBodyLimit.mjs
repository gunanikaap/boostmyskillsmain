// Day 8 remediation (D8-CX-001) — Server Action upload body-size limit.
//
// Plain ESM (.mjs) so BOTH `next.config.mjs` (which cannot import TypeScript) and the
// TypeScript app/tests can import the SAME source of truth. This guarantees the
// framework request limit and the application compressed-archive cap can never silently
// contradict each other.
//
// The application still enforces `OLX_MAX_COMPRESSED_BYTES` in the validator
// (lib/olx/import/archiveSafety.ts + limits.ts). This module only sizes the FRAMEWORK
// request limit so a valid archive up to that cap can actually reach the validator; an
// over-cap archive is still rejected by the application, just after it crosses the wire.

const MB = 1024 * 1024;

/** Default maximum COMPRESSED archive size (mirrors limits.ts). Single source of truth. */
export const DEFAULT_MAX_COMPRESSED_BYTES = 100 * MB;

/**
 * Bounded multipart/form-data overhead added on top of the compressed cap so the
 * framework accepts the file plus its multipart envelope (boundaries, headers, the
 * projectId field). Fixed + bounded — never unbounded.
 */
export const SERVER_ACTION_OVERHEAD_BYTES = 16 * MB;

/** Read a positive-integer byte limit from env; fail safe to `fallback` on anything invalid. */
export function readPositiveIntEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return fallback;
  return n;
}

/** The effective application compressed cap (env override or safe default). */
export function resolveMaxCompressedBytes() {
  return readPositiveIntEnv("OLX_MAX_COMPRESSED_BYTES", DEFAULT_MAX_COMPRESSED_BYTES);
}

/** The framework Server Action body limit in bytes = compressed cap + bounded overhead. */
export function resolveServerActionBodyLimitBytes() {
  return resolveMaxCompressedBytes() + SERVER_ACTION_OVERHEAD_BYTES;
}

/** The limit as a Next.js `bodySizeLimit` string, e.g. "116mb". */
export function serverActionBodyLimitString() {
  const mb = Math.ceil(resolveServerActionBodyLimitBytes() / MB);
  return `${mb}mb`;
}
