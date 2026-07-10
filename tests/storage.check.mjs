// tests/storage.check.mjs
// Storage foundation â imports the REAL, security-critical filePolicy module as
// code (it has no relative value imports) and drives a real local filesystem
// round-trip. No database and no credentials, so it runs with plain `node`.
//
// The LocalStorageProvider / S3StorageProvider / DbFileMetadataStore classes use
// relative value imports (StorageError, types) that the node runner can't
// resolve; they are covered by `npm run typecheck` + `npm run build` (the seam
// compiles) and exercised at runtime. This suite proves the parts that keep
// objects safe: key generation, path-traversal rejection, policy validation and
// staying inside the configured root.
//
// Run with: node tests/storage.check.mjs
import { mkdir, writeFile, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildObjectKey,
  sanitizeFilename,
  assertSafeKey,
  validateUpload,
  resolveObjectPath,
  isWithinRoot,
} from "../lib/storage/filePolicy.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", ".local-storage", "__test__");

let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

async function pathExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  console.log("Object key generation (never uses the raw filename verbatim):");
  const built = buildObjectKey("banner", "My Holiday Photo!!.png");
  check("banner key builds ok", built.ok === true);
  check("public file class -> public/ prefix", built.ok && built.key.startsWith("public/banner/"));
  check("generated key is safe", built.ok && assertSafeKey(built.key).ok === true);
  check("raw unsafe chars are neutralised in the key", built.ok && !/[^A-Za-z0-9._/-]/.test(built.key));

  console.log("Filename sanitisation / traversal neutralisation:");
  check("path components stripped", sanitizeFilename("../../etc/passwd") === "passwd");
  check("windows path stripped", sanitizeFilename("C:\\\\windows\\\\evil.exe") === "evil.exe");
  check("leading dots removed ('..' -> 'file')", sanitizeFilename("..") === "file");

  console.log("Unsafe keys are rejected:");
  check("traversal key rejected", assertSafeKey("public/../../../etc/passwd").ok === false);
  check("absolute key rejected", assertSafeKey("/etc/passwd").ok === false);
  check("backslash key rejected", assertSafeKey("a\\b").ok === false);
  check("drive-letter key rejected", assertSafeKey("c:evil").ok === false);
  check("NUL byte key rejected", assertSafeKey("a" + String.fromCharCode(0) + "b").ok === false);
  check("control-char (tab) key rejected", assertSafeKey("a" + String.fromCharCode(9) + "b").ok === false);

  console.log("Keys resolve strictly inside the storage root:");
  const good = resolveObjectPath(ROOT, "private/reading_pdf/abc-file.pdf");
  check("valid key resolves inside root", good.ok === true && isWithinRoot(ROOT, good.path));
  check("traversal key does NOT resolve", resolveObjectPath(ROOT, "../escape.txt").ok === false);

  console.log("Content-type / size policy validation:");
  check("valid banner upload accepted (public)", validateUpload({ fileClass: "banner", contentType: "image/png", byteSize: 1024 }).ok === true);
  check("wrong content type rejected", validateUpload({ fileClass: "banner", contentType: "text/plain", byteSize: 1024 }).code === "content_type_not_allowed");
  check("oversize rejected", validateUpload({ fileClass: "banner", contentType: "image/png", byteSize: 50 * 1024 * 1024 }).code === "too_large");
  check("empty rejected", validateUpload({ fileClass: "banner", contentType: "image/png", byteSize: 0 }).code === "empty_file");
  check("unknown file class rejected", validateUpload({ fileClass: "mystery", contentType: "image/png", byteSize: 10 }).code === "unknown_file_class");
  const pdf = validateUpload({ fileClass: "reading_pdf", contentType: "application/pdf", byteSize: 2048 });
  check("private reading_pdf accepted with policy=private", pdf.ok === true && pdf.policy === "private");

  console.log("Local filesystem round-trip (object stored + read + deleted, inside root):");
  await rm(ROOT, { recursive: true, force: true });
  const keyResult = buildObjectKey("reading_pdf", "chapter one.pdf");
  const resolved = keyResult.ok && resolveObjectPath(ROOT, keyResult.key);
  check("resolved object path stays inside root", resolved && resolved.ok && isWithinRoot(ROOT, resolved.path));
  if (resolved && resolved.ok) {
    const body = Buffer.from("PDF-BYTES-FOR-TEST");
    await mkdir(path.dirname(resolved.path), { recursive: true });
    await writeFile(resolved.path, body);
    check("object exists after write", await pathExists(resolved.path));
    const readBack = await readFile(resolved.path);
    check("read-back bytes match", readBack.equals(body));
    await rm(resolved.path);
    check("object is gone after delete", !(await pathExists(resolved.path)));
  }
  // Clean up only the test-created tree; never touch anything else.
  await rm(ROOT, { recursive: true, force: true });

  console.log("");
  if (failures > 0) {
    console.error(`${failures} storage check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log("All storage checks PASSED.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
