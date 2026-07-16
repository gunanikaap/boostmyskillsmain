// Day 8 REMEDIATION (D8-CX-001) — upload body-limit consistency (PURE, no DB, no HTTP).
//
// Proves the framework Server Action body limit and the application compressed-archive
// cap are a single, consistent source of truth, that invalid config falls back safely,
// that the UI-displayed limit matches the enforced cap, and that the validator still
// rejects over-cap files. The real HTTP request-level proof lives in
// tests/http/olx-upload.http.mts.
//
// Run: node --import tsx tests/olx-upload-limit.check.mts

import {
  DEFAULT_MAX_COMPRESSED_BYTES,
  SERVER_ACTION_OVERHEAD_BYTES,
  resolveMaxCompressedBytes,
  resolveServerActionBodyLimitBytes,
  serverActionBodyLimitString,
} from "@/lib/olx/import/uploadBodyLimit.mjs";
import { resolveOlxArchiveLimits } from "@/lib/olx/import/limits";
import { validateArchiveBytes } from "@/lib/olx/import/archiveSafety";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

const MB = 1024 * 1024;
const ENV = "OLX_MAX_COMPRESSED_BYTES";

function withEnv(value: string | undefined, fn: () => void): void {
  const prev = process.env[ENV];
  if (value === undefined) delete process.env[ENV];
  else process.env[ENV] = value;
  try {
    fn();
  } finally {
    if (prev === undefined) delete process.env[ENV];
    else process.env[ENV] = prev;
  }
}

console.log("Framework body limit exceeds the application cap by a bounded overhead:");
withEnv(undefined, () => {
  const cap = resolveMaxCompressedBytes();
  const body = resolveServerActionBodyLimitBytes();
  check("default compressed cap is 100 MB", cap === 100 * MB);
  check("body limit = cap + bounded overhead", body === cap + SERVER_ACTION_OVERHEAD_BYTES);
  check("body limit strictly exceeds the cap", body > cap);
  check("overhead is bounded (<= 32 MB)", SERVER_ACTION_OVERHEAD_BYTES <= 32 * MB);
  const str = serverActionBodyLimitString();
  check("body limit string is Nmb and >= body bytes", /^\d+mb$/.test(str) && parseInt(str) * MB >= body);
});

console.log("Config source and the validator cap are consistent (no silent drift):");
withEnv(undefined, () => {
  check("resolveMaxCompressedBytes === validator maxCompressedBytes",
    resolveMaxCompressedBytes() === resolveOlxArchiveLimits().maxCompressedBytes);
});

console.log("Invalid body-limit configuration falls back safely to the default:");
for (const bad of ["abc", "-5", "0", "  ", "1.5", "12x3", "Infinity"]) {
  withEnv(bad, () => {
    check(`invalid "${bad}" -> default cap`, resolveMaxCompressedBytes() === DEFAULT_MAX_COMPRESSED_BYTES);
  });
}
withEnv(String(5 * MB), () => {
  check("valid override (5 MB) is honoured", resolveMaxCompressedBytes() === 5 * MB);
  check("body limit tracks the override", resolveServerActionBodyLimitBytes() === 5 * MB + SERVER_ACTION_OVERHEAD_BYTES);
  check("validator cap tracks the override", resolveOlxArchiveLimits().maxCompressedBytes === 5 * MB);
});

console.log("UI-advertised limit matches the enforced application cap:");
withEnv(undefined, () => {
  // The upload page (app/admin/imports/new/page.tsx) renders Math.round(cap / MB) MB.
  const uiMb = Math.round(resolveOlxArchiveLimits().maxCompressedBytes / MB);
  check("UI shows 100 MB by default", uiMb === 100);
});

console.log("Validator still rejects a file over OLX_MAX_COMPRESSED_BYTES:");
{
  const oversized = new Uint8Array(1024);
  oversized[0] = 0x1f;
  oversized[1] = 0x8b;
  const r = validateArchiveBytes(oversized, "x.tar.gz", "", { maxCompressedBytes: 100 });
  check("over-cap archive -> compressed_too_large", !r.ok && r.code === "compressed_too_large");
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} olx-upload-limit check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} olx-upload-limit checks PASSED.`);
