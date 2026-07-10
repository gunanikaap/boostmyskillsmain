// tests/olx-mapping.check.mjs
// PURE unit check of the OLX /static -> storage-key mapping. Imports the REAL
// production module (lib/storage/olxAssetMapping.ts — node builtins only).
// Run with: node tests/olx-mapping.check.mjs
import { planStorageKeyForStaticAsset } from "../lib/storage/olxAssetMapping.ts";

let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

console.log("/static/*.pdf maps to a safe private planned key:");
const pdf = planStorageKeyForStaticAsset("advanced-design-of-sustainable-cities", "/static/example.pdf");
check("policy private (PDF)", pdf.policy === "private");
check("content type application/pdf", pdf.contentType === "application/pdf");
check(
  "key shape courses/<slug>/assets/<name>-<hash>.pdf",
  /^courses\/advanced-design-of-sustainable-cities\/assets\/example-[0-9a-f]{10}\.pdf$/.test(pdf.plannedKey),
);
check("raw filename not verbatim (hash suffix added)", pdf.plannedKey !== "courses/advanced-design-of-sustainable-cities/assets/example.pdf");

console.log("Image assets are the only public class:");
const png = planStorageKeyForStaticAsset("mc01", "/static/banner.png");
check("png policy public", png.policy === "public");
const unknown = planStorageKeyForStaticAsset("mc01", "/static/mystery.bin");
check("unknown extension -> private (fail safe)", unknown.policy === "private");

console.log("Determinism:");
const a = planStorageKeyForStaticAsset("mc01", "/static/reading.pdf");
const b = planStorageKeyForStaticAsset("mc01", "/static/reading.pdf");
const c = planStorageKeyForStaticAsset("mc02", "/static/reading.pdf");
check("same inputs -> same key", a.plannedKey === b.plannedKey);
check("different slug -> different key", a.plannedKey !== c.plannedKey);

console.log("Traversal / unsafe input is neutralised:");
const trav = planStorageKeyForStaticAsset("mc01", "/static/../../etc/passwd");
check("no '..' in key", !trav.plannedKey.includes(".."));
check("stays under credential prefix", trav.plannedKey.startsWith("courses/mc01/assets/"));
const win = planStorageKeyForStaticAsset("mc01", "C:\\Windows\\system32\\x.pdf");
check("windows path stripped to basename", win.plannedKey.startsWith("courses/mc01/assets/x-") && !win.plannedKey.includes(":"));
const weird = planStorageKeyForStaticAsset("MC 01!!", "/static/weird name (1).pdf");
check("slug normalised", weird.plannedKey.startsWith("courses/mc-01/assets/"));
check("filename normalised (no spaces/parens)", !/[ ()]/.test(weird.plannedKey));

console.log("");
if (failures > 0) {
  console.error(`${failures} olx-mapping check(s) FAILED.`);
  process.exit(1);
}
console.log("All olx-mapping checks PASSED.");
