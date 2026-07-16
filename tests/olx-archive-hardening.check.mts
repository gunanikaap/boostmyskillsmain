// Day 8 REMEDIATION (D8-CX-002) — strict tar / Windows-path hardening tests.
//
// Every malformed archive is built by direct byte assembly in tests/helpers/targz.mts
// (which never imports the production validator) and then run through the REAL
// production `validateArchiveBytes`, so each case exercises the actual gate. Every
// malformed archive must be REJECTED before extraction (validation is pure and returns
// a typed failure; extraction is only reachable on ok:true).
//
// Run: node --import tsx tests/olx-archive-hardening.check.mts

import { readFileSync } from "node:fs";
import { validateArchiveBytes } from "@/lib/olx/import/archiveSafety";
import {
  buildTar,
  buildTarGz,
  gzipBytes,
  concatGzipMembers,
  paxEntry,
  paxRecord,
  gnuLongName,
  minimalOlxSpecs,
  type TarEntrySpec,
} from "@/tests/helpers/targz.mts";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

function reject(name: string, gz: Uint8Array, code?: string): void {
  const r = validateArchiveBytes(gz, "x.tar.gz", "");
  const ok = !r.ok && (code === undefined || r.code === code);
  check(`${name} -> rejected${code ? " (" + code + ")" : ""}${!r.ok ? "" : " [ACCEPTED!]"}${!r.ok && code && r.code !== code ? " got " + r.code : ""}`, ok);
}

function rejectSpecs(name: string, specs: TarEntrySpec[], code?: string, opts = {}): void {
  reject(name, buildTarGz(specs, opts), code);
}

const NUL = String.fromCharCode(0);

// ---------------------------------------------------------------------------
console.log("Valid archives still accepted (regression):");
{
  const min = validateArchiveBytes(buildTarGz(minimalOlxSpecs()), "x.tar.gz", "");
  check("minimal OLX -> ok", min.ok && min.entryCount === 10);
  const mc36 = validateArchiveBytes(
    new Uint8Array(readFileSync("D:/boostmyskillsmain/olx_samples/MC36.tar.gz")),
    "MC36.tar.gz",
    "application/gzip",
  );
  check("MC36 (147 PAX headers, dirs) -> ok", mc36.ok && mc36.entryCount === 132);
}

console.log("NTFS alternate data streams + colons:");
rejectSpecs("ADS path file.txt:ads", [{ name: "course/asset.txt:ads", data: "x" }], "unsafe_path");
rejectSpecs("ADS ::$DATA", [{ name: "course/name::$DATA", data: "x" }], "unsafe_path");

console.log("Windows reserved device names (with/without extension):");
rejectSpecs("CON", [{ name: "course/CON", data: "x" }], "unsafe_path");
rejectSpecs("NUL.xml", [{ name: "course/NUL.xml", data: "x" }], "unsafe_path");
rejectSpecs("COM1.txt", [{ name: "course/COM1.txt", data: "x" }], "unsafe_path");
rejectSpecs("lpt9.tar (case-insensitive)", [{ name: "course/lpt9.tar", data: "x" }], "unsafe_path");
rejectSpecs("PRN as a directory segment", [{ name: "course/PRN/file.xml", data: "x" }], "unsafe_path");

console.log("Trailing dot / space segments:");
rejectSpecs("trailing period", [{ name: "course/trailing.", data: "x" }], "unsafe_path");
rejectSpecs("trailing space", [{ name: "course/trailing ", data: "x" }], "unsafe_path");

console.log("Duplicate / colliding destinations:");
rejectSpecs("exact duplicate", [
  { name: "course/dup.xml", data: "a" },
  { name: "course/dup.xml", data: "b" },
], "unsafe_path");
rejectSpecs("normalized duplicate (./)", [
  { name: "course/dup.xml", data: "a" },
  { name: "./course/dup.xml", data: "b" },
], "unsafe_path");
rejectSpecs("case-only duplicate", [
  { name: "course/Dup.xml", data: "a" },
  { name: "course/dup.xml", data: "b" },
], "unsafe_path");
rejectSpecs("file then directory collision", [
  { name: "course/a", data: "a" },
  { name: "course/a/", typeflag: "5" },
], "unsafe_path");
rejectSpecs("directory then file collision", [
  { name: "course/a/", typeflag: "5" },
  { name: "course/a", data: "a" },
], "unsafe_path");
rejectSpecs("parent path is a file", [
  { name: "course/a", data: "a" },
  { name: "course/a/b.xml", data: "b" },
], "unsafe_path");

console.log("Malformed tar headers — checksum & numeric fields:");
rejectSpecs("invalid checksum (corrupted)", [
  { name: "course/course.xml", data: "x", mutateHeader: (h) => { h[148] = "9".charCodeAt(0); h[149] = "9".charCodeAt(0); } },
], "malformed_tar");
rejectSpecs("non-octal size field", [
  { name: "course/course.xml", data: "x", rawSizeField: new TextEncoder().encode("0000000012x3") },
], "malformed_tar");
rejectSpecs("partially valid octal (8/9 digit)", [
  { name: "course/course.xml", data: "x", rawSizeField: new TextEncoder().encode("00000000019" + NUL) },
], "malformed_tar");
{
  // GNU base-256 numeric: high bit of the first size byte set.
  const raw = new Uint8Array(12);
  raw[0] = 0x80;
  raw[1] = 0xff;
  rejectSpecs("unsupported base-256 size", [
    { name: "course/course.xml", data: "x", rawSizeField: raw },
  ], "malformed_tar");
}
{
  // Overflow-ish: a 12-digit octal that exceeds the buffer -> truncation/malformed.
  rejectSpecs("oversized declared size (overflow)", [
    { name: "course/course.xml", data: "x", rawSizeField: new TextEncoder().encode("777777777777") },
  ], "malformed_tar");
}

console.log("Truncation & padding:");
reject("truncated 512-byte header", buildTarGz([{ name: "course/course.xml", data: "x" }], { eof: false, truncateTail: 900 }), "malformed_tar");
reject("truncated entry body", buildTarGz([{ name: "course/big.xml", data: "y".repeat(600) }], { eof: false, truncateTail: 520 }), "malformed_tar");
reject("declared size exceeds body (missing padding/body)", buildTarGz([{ name: "course/course.xml", data: "short", sizeOverride: 4000 }]), "malformed_tar");

console.log("End-of-archive & trailing data:");
reject("non-zero data after EOF markers", buildTarGz([{ name: "course/course.xml", data: "x" }], { trailing: new TextEncoder().encode("EXTRAJUNKAFTEREOF") }), "malformed_tar");
{
  const secondTar = buildTar([{ name: "course/evil.xml", data: "z" }], { eof: true });
  reject("second tar payload after EOF", buildTarGz([{ name: "course/course.xml", data: "x" }], { trailing: secondTar }), "malformed_tar");
}
{
  const first = buildTar([{ name: "course/course.xml", data: "x" }], { eof: true });
  const second = buildTar([{ name: "course/hidden.xml", data: "z" }], { eof: true });
  const concatenated = concatGzipMembers(gzipBytes(first), gzipBytes(second));
  reject("concatenated gzip member hides a second payload", concatenated, "malformed_tar");
}
reject("no end-of-archive marker at all", buildTarGz([{ name: "course/course.xml", data: "x" }], { eof: false }), "malformed_tar");

console.log("PAX overrides receive the same validation:");
rejectSpecs("PAX path override -> ADS", [
  paxEntry(paxRecord("path", "course/asset.txt:ads")),
  { name: "course/placeholder.xml", data: "x" },
], "unsafe_path");
rejectSpecs("PAX path override -> reserved NUL", [
  paxEntry(paxRecord("path", "course/NUL.xml")),
  { name: "course/placeholder.xml", data: "x" },
], "unsafe_path");
rejectSpecs("PAX path override -> traversal", [
  paxEntry(paxRecord("path", "../../evil")),
  { name: "course/placeholder.xml", data: "x" },
], "unsafe_path");
rejectSpecs("PAX size override (unsupported) rejected", [
  paxEntry(paxRecord("size", "999999999")),
  { name: "course/course.xml", data: "x" },
], "malformed_tar");
rejectSpecs("PAX linkpath override (unsupported) rejected", [
  paxEntry(paxRecord("linkpath", "/etc/passwd")),
  { name: "course/course.xml", data: "x" },
], "malformed_tar");
rejectSpecs("PAX path override causes a duplicate collision", [
  { name: "course/course.xml", data: "a" },
  paxEntry(paxRecord("path", "course/course.xml")),
  { name: "course/other.xml", data: "b" },
], "unsafe_path");
rejectSpecs("invalid checksum on a PAX metadata header", [
  { ...paxEntry(paxRecord("path", "course/ok.xml")), mutateHeader: (h) => { h[148] = "0".charCodeAt(0); h[149] = "0".charCodeAt(0); h[150] = "0".charCodeAt(0); } },
  { name: "course/course.xml", data: "x" },
], "malformed_tar");

console.log("GNU long-name overrides receive the same validation:");
rejectSpecs("GNU long name -> ADS", [
  gnuLongName("course/asset.txt:ads"),
  { name: "course/placeholder.xml", data: "x" },
], "unsafe_path");
rejectSpecs("GNU long name -> reserved CON", [
  gnuLongName("course/CON"),
  { name: "course/placeholder.xml", data: "x" },
], "unsafe_path");
rejectSpecs("GNU long name -> traversal", [
  gnuLongName("../escape"),
  { name: "course/placeholder.xml", data: "x" },
], "unsafe_path");

console.log("Unsupported entry types still rejected:");
rejectSpecs("symlink", [{ name: "course/course.xml", data: "x" }, { name: "course/l", typeflag: "2", linkname: "/etc/passwd" }], "unsafe_entry_type");
rejectSpecs("hardlink", [{ name: "course/course.xml", data: "x" }, { name: "course/l", typeflag: "1", linkname: "course/course.xml" }], "unsafe_entry_type");
rejectSpecs("fifo", [{ name: "course/f", typeflag: "6" }], "unsafe_entry_type");

console.log("Rejected archives never reach extraction (validation is pure, returns typed failure):");
{
  const r = validateArchiveBytes(buildTarGz([{ name: "course/NUL.xml", data: "x" }]), "x.tar.gz", "");
  check("malformed archive returns ok:false (no entries handed onward)", !r.ok && !("entries" in r));
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} olx-archive-hardening check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} olx-archive-hardening checks PASSED.`);
