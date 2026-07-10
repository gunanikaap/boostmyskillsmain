// Storage / static-asset smoke test (Day 4). Proves the local provider can store
// a dummy PUBLIC file and return a public URL; that PRIVATE files get no public
// URL; that an OLX `/static/*.pdf` reference maps to a safe PRIVATE planned key;
// that raw filenames are never used verbatim and traversal segments are rejected;
// and that key generation is deterministic. Uses an OS temp dir (never the repo)
// and cleans up only files it created. No real B2/AWS connection is used.
//
// Run: node --env-file=.env.local --import tsx tests/integration/storage-static.itest.mts

import { mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { LocalStorageProvider, DbFileMetadataStore, StorageError } from "@/lib/storage/index";
import { planStorageKeyForStaticAsset } from "@/lib/storage/olxAssetMapping";
import { check, checkThrows, section, summarize, closePool } from "./harness.mts";

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const root = path.join(tmpdir(), `bms-static-smoke-${randomUUID().slice(0, 8)}`);
  await mkdir(root, { recursive: true });
  const createdFileIds: string[] = [];
  const provider = new LocalStorageProvider({ root, store: new DbFileMetadataStore() });

  try {
    section("Local provider stores a dummy PUBLIC file and returns a public URL:");
    const pub = await provider.putObject({
      fileClass: "banner",
      filename: "hero image.png",
      contentType: "image/png",
      body: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    createdFileIds.push(pub.id);
    check("public object stored", await exists(path.join(root, pub.storageKey)));
    check("public policy", pub.policy === "public");
    check("public URL returned", typeof pub.publicUrl === "string" && pub.publicUrl!.startsWith("/local-storage/public/"));
    check("raw filename not used verbatim as key", !pub.storageKey.includes("hero image.png"));
    check("key lives under public/ prefix", pub.storageKey.startsWith("public/"));

    section("PRIVATE files do NOT receive a public URL by default:");
    const priv = await provider.putObject({
      fileClass: "reading_pdf",
      filename: "reading.pdf",
      contentType: "application/pdf",
      body: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    });
    createdFileIds.push(priv.id);
    check("private policy", priv.policy === "private");
    check("no public URL for private file", priv.publicUrl === null);
    let threwPublic = false;
    try {
      provider.getPublicUrl(priv.storageKey);
    } catch (e) {
      threwPublic = e instanceof StorageError && e.code === "private_key";
    }
    check("getPublicUrl refuses a private key", threwPublic);
    const signed = await provider.getSignedReadUrl(priv.storageKey, 600);
    check("private file gets a signed (expiring) URL instead", signed.includes("/signed/") && signed.includes("expires_in="));

    section("OLX /static/*.pdf maps to a safe PRIVATE planned key:");
    const planned = planStorageKeyForStaticAsset("advanced-design-of-sustainable-cities", "/static/example.pdf");
    check("planned policy is private", planned.policy === "private");
    check(
      "planned key shape courses/<slug>/assets/<name>-<hash>.pdf",
      /^courses\/advanced-design-of-sustainable-cities\/assets\/example-[0-9a-f]{10}\.pdf$/.test(planned.plannedKey),
    );
    check("raw filename not used verbatim", planned.plannedKey.includes("example-") && planned.plannedKey.endsWith(".pdf"));

    section("Unsafe traversal segments are removed or rejected:");
    const traversal = planStorageKeyForStaticAsset("mc01", "/static/../../etc/passwd");
    check("traversal collapsed to a safe basename (no '..')", !traversal.plannedKey.includes(".."));
    check("traversal stays under the credential prefix", traversal.plannedKey.startsWith("courses/mc01/assets/"));

    section("Storage key generation is deterministic + testable:");
    const a = planStorageKeyForStaticAsset("mc01", "/static/reading.pdf");
    const b = planStorageKeyForStaticAsset("mc01", "/static/reading.pdf");
    const c = planStorageKeyForStaticAsset("mc02", "/static/reading.pdf");
    check("same (slug, ref) -> same key", a.plannedKey === b.plannedKey);
    check("different slug -> different key", a.plannedKey !== c.plannedKey);

    section("No real cloud credentials needed (local provider only):");
    check("used LocalStorageProvider under an OS temp dir", root.startsWith(tmpdir()));
  } finally {
    // Clean up only what this test created.
    for (const id of createdFileIds) {
      const rows = await query<{ storage_key: string }>(
        `SELECT storage_key FROM files WHERE id = $1`,
        [id],
      );
      const key = rows[0]?.storage_key;
      if (key) await provider.deleteObject(key).catch(() => {});
      await query(`DELETE FROM files WHERE id = $1`, [id]);
    }
    await rm(root, { recursive: true, force: true });
    await closePool();
  }

  summarize("storage/static smoke");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
