// Production-module integration test: storage provider selection, local provider
// object + metadata round-trip, policy validation, path-traversal rejection, and
// the S3/B2 unconfigured seam. Imports and invokes the REAL production storage
// modules. Uses an OS temp dir (never the repo) and restores env in finally.
//
// Run: node --env-file=.env.local --import tsx tests/integration/storage.itest.mts

import { mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import {
  getStorageProvider,
  resolveStorageProviderName,
  LocalStorageProvider,
  S3StorageProvider,
  DbFileMetadataStore,
  StorageError,
} from "@/lib/storage/index";
import { check, checkThrows, section, summarize, closePool } from "./harness.mts";

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function withEnv(provider: string | undefined): void {
  if (provider === undefined) delete process.env.STORAGE_PROVIDER;
  else process.env.STORAGE_PROVIDER = provider;
}

async function main(): Promise<void> {
  const origProvider = process.env.STORAGE_PROVIDER;
  const origRoot = process.env.LOCAL_STORAGE_ROOT;
  const createdFileIds: string[] = [];
  const tmpRoot = path.join(tmpdir(), `bms-storage-itest-${randomUUID()}`);
  const bananaRoot = path.join(tmpdir(), `bms-storage-banana-${randomUUID()}`);

  try {
    // ---- Provider selection must FAIL CLOSED before any successful call caches. ----
    section("Invalid explicit provider fails closed (no silent local fallback):");
    withEnv("banana");
    process.env.LOCAL_STORAGE_ROOT = bananaRoot;
    let bananaErr: unknown;
    try {
      getStorageProvider();
    } catch (e) {
      bananaErr = e;
    }
    check("invalid provider throws", bananaErr instanceof StorageError);
    check("error code is invalid_provider", bananaErr instanceof StorageError && bananaErr.code === "invalid_provider");
    check("invalid provider did NOT create a local storage root", !(await exists(bananaRoot)));

    section("Provider selection (resolveStorageProviderName, cache-independent):");
    withEnv(undefined);
    check("unset -> local", resolveStorageProviderName() === "local");
    withEnv("");
    check("blank -> local", resolveStorageProviderName() === "local");
    withEnv("  LOCAL ");
    check("‘ LOCAL ’ trimmed+lowercased -> local", resolveStorageProviderName() === "local");
    withEnv("s3");
    check("s3 -> s3", resolveStorageProviderName() === "s3");
    withEnv("b2");
    checkThrows("‘b2’ (fuzzy) rejected, no partial match", async () => resolveStorageProviderName());

    section("getStorageProvider returns the real LocalStorageProvider under local:");
    withEnv("local");
    process.env.LOCAL_STORAGE_ROOT = tmpRoot;
    check("factory returns a LocalStorageProvider", getStorageProvider() instanceof LocalStorageProvider);

    // ---- Real local provider round-trip (own root, real DbFileMetadataStore). ----
    section("Local provider stores an object + persists/reads metadata (real files table):");
    const provider = new LocalStorageProvider({ root: tmpRoot, store: new DbFileMetadataStore() });
    const meta = await provider.putObject({
      fileClass: "banner",
      filename: "My Holiday Photo!!.png",
      contentType: "image/png",
      body: new TextEncoder().encode("PNGDATA"),
    });
    createdFileIds.push(meta.id);
    check("putObject returned metadata id", typeof meta.id === "string" && meta.id.length > 0);
    check("key is production-generated, not the raw filename", meta.storageKey.startsWith("public/banner/") && !meta.storageKey.includes("My Holiday"));
    check("public policy preserved", meta.policy === "public" && meta.publicUrl !== null);
    const objectPath = path.join(tmpRoot, meta.storageKey);
    check("object exists on disk inside the root", await exists(objectPath) && objectPath.startsWith(tmpRoot));
    const fetched = await provider.getFileMetadata(meta.id);
    check("metadata retrieved from files table matches", fetched !== null && fetched.storageKey === meta.storageKey);
    // Confirm the row is really in the shared `files` table.
    const dbRow = await query<{ n: number }>(`SELECT count(*)::int AS n FROM files WHERE id = $1`, [meta.id]);
    check("row persisted in real files table", dbRow[0].n === 1);

    section("Public/private intent + getPublicUrl policy (P3):");
    const pdf = await provider.putObject({
      fileClass: "reading_pdf",
      filename: "chapter one.pdf",
      contentType: "application/pdf",
      body: new TextEncoder().encode("PDFDATA"),
    });
    createdFileIds.push(pdf.id);
    check("private policy preserved (no public URL)", pdf.policy === "private" && pdf.publicUrl === null);
    check("public key yields a public URL", provider.getPublicUrl(meta.storageKey).includes(meta.storageKey));
    checkThrows("getPublicUrl(private key) rejected", async () => provider.getPublicUrl(pdf.storageKey));
    const signed = await provider.getSignedReadUrl(pdf.storageKey, 300);
    check("signed read URL issued for private key", signed.includes(pdf.storageKey) && signed.includes("expires_in=300"));

    section("Content-type + size policy validated through production code:");
    await checkThrows("wrong content type rejected", () =>
      provider.putObject({ fileClass: "banner", filename: "x.txt", contentType: "text/plain", body: new TextEncoder().encode("x") }),
    );
    await checkThrows("oversize rejected", () =>
      provider.putObject({ fileClass: "banner", filename: "big.png", contentType: "image/png", body: new Uint8Array(6 * 1024 * 1024) }),
    );
    await checkThrows("empty rejected", () =>
      provider.putObject({ fileClass: "banner", filename: "e.png", contentType: "image/png", body: new Uint8Array(0) }),
    );

    section("Path-traversal inputs rejected/neutralised through production code:");
    const traversalPut = await provider.putObject({
      fileClass: "banner",
      filename: "../../etc/passwd",
      contentType: "image/png",
      body: new TextEncoder().encode("x"),
    });
    createdFileIds.push(traversalPut.id);
    check("traversal filename neutralised in key", !traversalPut.storageKey.includes("..") && traversalPut.storageKey.startsWith("public/banner/"));
    await checkThrows("deleteObject('../escape') rejected", () => provider.deleteObject("../escape.txt"));
    await checkThrows("deleteObject absolute path rejected", () => provider.deleteObject("/etc/passwd"));
    await checkThrows("deleteObject mixed-separator rejected", () => provider.deleteObject("a\\..\\b"));
    checkThrows("getPublicUrl sibling-prefix escape rejected", async () => provider.getPublicUrl("public/../publicX/y"));

    section("Deletion removes only the created object; metadata soft-deleted:");
    await provider.deleteObject(meta.storageKey);
    check("deleted object gone from disk", !(await exists(objectPath)));
    check("metadata no longer retrievable after delete", (await provider.getFileMetadata(meta.id)) === null);
    check("other object still present", await exists(path.join(tmpRoot, pdf.storageKey)));

    section("S3/B2 seam fails clearly when unconfigured:");
    const s3 = new S3StorageProvider(null);
    check("unconfigured S3 reports not configured", s3.isConfigured() === false);
    await checkThrows("S3 putObject throws not_configured", () =>
      s3.putObject({ fileClass: "banner", filename: "x.png", contentType: "image/png", body: new Uint8Array(1) }),
    );
    await checkThrows("S3 getSignedReadUrl throws not_configured", () => s3.getSignedReadUrl("public/x", 60));
  } finally {
    // Cleanup: only test-created rows + the unique temp dirs.
    if (createdFileIds.length > 0) {
      await query(`DELETE FROM files WHERE id = ANY($1::uuid[])`, [createdFileIds]);
    }
    await rm(tmpRoot, { recursive: true, force: true });
    await rm(bananaRoot, { recursive: true, force: true });
    // Restore env exactly.
    if (origProvider === undefined) delete process.env.STORAGE_PROVIDER;
    else process.env.STORAGE_PROVIDER = origProvider;
    if (origRoot === undefined) delete process.env.LOCAL_STORAGE_ROOT;
    else process.env.LOCAL_STORAGE_ROOT = origRoot;
    await closePool();
  }
  summarize("storage integration");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
