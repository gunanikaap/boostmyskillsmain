// tests/admin-content.check.mjs
// Day 6 — pure admin-content validators.
//
// Imports the REAL production module (lib/admin/content/validators.ts), which has
// no relative value imports, so the node runner loads it directly as code — the
// same discipline as tests/storage.check.mjs and tests/admin-guard.check.mjs.
// No database and no credentials, so it runs with plain `node`.
//
// Run with: node tests/admin-content.check.mjs
import {
  BANNER_MAX_BYTES,
  bannerRejectionMessage,
  checkPublishReadiness,
  isUuid,
  isValidSlug,
  slugify,
  sniffImageType,
  validateBanner,
  validateCredentialInput,
  validateProgrammeInput,
  validateProjectInput,
} from "../lib/admin/content/validators.ts";

let failures = 0;
let total = 0;
function check(name, cond) {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}
function section(title) {
  console.log(title);
}

// --- helpers ---------------------------------------------------------------
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
]);
// A PE/EXE header — the classic "renamed to .png" upload.
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00]);
// "<svg onload=alert(1)>" — an image extension that is really markup.
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');

const validCredential = {
  title: "Sustainable Cities",
  code: "MC01",
  organisation: "Res4City",
  author: "A. Author",
  projectId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  summary: "About this credential.",
};
const validProgramme = {
  title: "Green Skills",
  organisation: "Res4City",
  summary: "About this programme.",
};

// --- slugs -----------------------------------------------------------------
section("Slug generation and validation:");
check("slugify lowercases and hyphenates", slugify("Sustainable Cities 101") === "sustainable-cities-101");
check("slugify strips accents", slugify("Éco-Design") === "eco-design");
check("slugify collapses punctuation", slugify("A -- B // C") === "a-b-c");
check("slugify trims leading/trailing hyphens", slugify("  --Hello--  ") === "hello");
check("slugify of empty input is empty", slugify("   ") === "");
check("isValidSlug accepts a clean slug", isValidSlug("micro-credential-01"));
check("isValidSlug rejects uppercase", !isValidSlug("Micro-Credential"));
check("isValidSlug rejects spaces", !isValidSlug("micro credential"));
check("isValidSlug rejects a path traversal attempt", !isValidSlug("../../etc/passwd"));
check("isValidSlug rejects a slug with a slash", !isValidSlug("a/b"));
check("isValidSlug rejects empty", !isValidSlug(""));

section("UUID guard:");
check("isUuid accepts a v4 uuid", isUuid("3f2504e0-4f89-41d3-9a0c-0305e82c3301"));
// Regression: the Day 1 seed uses readable ids whose RFC version/variant nibbles
// are 0. An RFC-strict guard rejected every seeded id, so a seeded Micro
// Credential could not be linked to a Programme. Shape is what matters here.
check(
  "isUuid accepts a SEED-STYLE uuid (version nibble 0)",
  isUuid("c0000000-0000-0000-0000-000000000001"),
);
check("isUuid accepts an all-zero uuid", isUuid("00000000-0000-0000-0000-000000000000"));
check("isUuid accepts uppercase hex", isUuid("C0000000-0000-0000-0000-000000000001"));
check("isUuid rejects a non-uuid", !isUuid("1; DROP TABLE users"));
check("isUuid rejects a number", !isUuid(42));
check("isUuid rejects empty", !isUuid(""));
check("isUuid rejects a truncated uuid", !isUuid("c0000000-0000-0000-0000-00000000000"));
check("isUuid rejects an over-long uuid", !isUuid("c0000000-0000-0000-0000-0000000000011"));
check("isUuid rejects non-hex characters", !isUuid("g0000000-0000-0000-0000-000000000001"));
check("isUuid rejects a uuid with wrong grouping", !isUuid("c00000000-000-0000-0000-000000000001"));

// The same rule must hold through the programme validator, which is the path that
// actually blocked linking a seeded credential.
check(
  "a programme accepts a SEED-STYLE credential id",
  validateProgrammeInput({
    ...validProgramme,
    credentialIds: ["c0000000-0000-0000-0000-000000000001"],
  }).ok,
);

// --- project ---------------------------------------------------------------
section("Project input:");
check("valid project accepted", validateProjectInput({ title: "Res4City" }).ok);
check("project requires a title", !validateProjectInput({ title: "" }).ok);
check(
  "project title error names the field",
  validateProjectInput({ title: "" }).errors.title !== undefined,
);
check(
  "project rejects an invalid explicit slug",
  !validateProjectInput({ title: "Ok", slug: "Not A Slug" }).ok,
);
check(
  "project accepts a valid explicit slug",
  validateProjectInput({ title: "Ok", slug: "res4city" }).ok,
);
check(
  "project rejects an over-long title",
  !validateProjectInput({ title: "x".repeat(201) }).ok,
);

// --- credential (US-A-01 required fields) -----------------------------------
section("Micro Credential input (US-A-01):");
check("valid credential accepted", validateCredentialInput(validCredential).ok);
for (const field of ["title", "code", "organisation", "author", "summary"]) {
  const input = { ...validCredential, [field]: "" };
  const result = validateCredentialInput(input);
  check(`credential requires ${field}`, !result.ok && result.errors[field] !== undefined);
}
check(
  "credential requires a project",
  !validateCredentialInput({ ...validCredential, projectId: "" }).ok,
);
check(
  "credential rejects a non-uuid project id",
  !validateCredentialInput({ ...validCredential, projectId: "not-a-uuid" }).ok,
);
check(
  "credential rejects whitespace-only title",
  !validateCredentialInput({ ...validCredential, title: "   " }).ok,
);

// --- programme --------------------------------------------------------------
section("Micro Programme input:");
check("valid programme accepted", validateProgrammeInput(validProgramme).ok);
check("programme requires a title", !validateProgrammeInput({ ...validProgramme, title: "" }).ok);
check(
  "programme requires an organisation",
  !validateProgrammeInput({ ...validProgramme, organisation: "" }).ok,
);
check(
  "programme requires about/context",
  !validateProgrammeInput({ ...validProgramme, summary: "" }).ok,
);
check("programme code is optional", validateProgrammeInput({ ...validProgramme, code: "" }).ok);
check(
  "programme rejects a non-uuid credential id",
  !validateProgrammeInput({ ...validProgramme, credentialIds: ["nope"] }).ok,
);
check(
  "programme accepts uuid credential ids",
  validateProgrammeInput({
    ...validProgramme,
    credentialIds: ["3f2504e0-4f89-41d3-9a0c-0305e82c3301"],
  }).ok,
);

// --- publish readiness -------------------------------------------------------
section("Publish readiness:");
const readyCredential = {
  node_type: "credential",
  title: "Sustainable Cities",
  slug: "sustainable-cities",
  code: "MC01",
  organisation: "Res4City",
  summary: "About.",
};
check("a complete credential is publishable", checkPublishReadiness(readyCredential).ok);
check(
  "a credential with no code is not publishable",
  !checkPublishReadiness({ ...readyCredential, code: "" }).ok,
);
check(
  "a credential with no organisation is not publishable",
  !checkPublishReadiness({ ...readyCredential, organisation: "" }).ok,
);
check(
  "a credential with no about/context is not publishable",
  !checkPublishReadiness({ ...readyCredential, summary: "" }).ok,
);
check(
  "a credential with a bad slug is not publishable",
  !checkPublishReadiness({ ...readyCredential, slug: "Bad Slug" }).ok,
);

const readyProgramme = {
  node_type: "programme",
  title: "Green Skills",
  slug: "green-skills",
  code: null,
  organisation: "Res4City",
  summary: "About.",
  linkedCredentialCount: 1,
};
check("a programme with a linked credential is publishable", checkPublishReadiness(readyProgramme).ok);
check(
  "a programme with no linked credential is NOT publishable",
  !checkPublishReadiness({ ...readyProgramme, linkedCredentialCount: 0 }).ok,
);
check(
  "a programme needs no code to publish",
  checkPublishReadiness({ ...readyProgramme, code: null }).ok,
);
check(
  "a project publishes with just a title and slug",
  checkPublishReadiness({
    node_type: "project",
    title: "Res4City",
    slug: "res4city",
    code: null,
    organisation: null,
    summary: null,
  }).ok,
);

// --- banner: magic bytes ------------------------------------------------------
section("Banner magic-byte sniffing:");
check("JPEG detected", sniffImageType(JPEG) === "image/jpeg");
check("PNG detected", sniffImageType(PNG) === "image/png");
check("WEBP detected", sniffImageType(WEBP) === "image/webp");
check("an EXE is not an image", sniffImageType(EXE) === null);
check("an SVG is not an accepted image", sniffImageType(SVG) === null);
check("empty bytes are not an image", sniffImageType(new Uint8Array()) === null);

section("Banner validation (type + size + content):");
check(
  "a real JPEG declared as JPEG is accepted",
  validateBanner({ contentType: "image/jpeg", bytes: JPEG }).ok,
);
check(
  "a real PNG declared as PNG is accepted",
  validateBanner({ contentType: "image/png", bytes: PNG }).ok,
);
check(
  "a real WEBP declared as WEBP is accepted",
  validateBanner({ contentType: "image/webp", bytes: WEBP }).ok,
);
check(
  "content type is matched case-insensitively",
  validateBanner({ contentType: "IMAGE/PNG", bytes: PNG }).ok,
);

const gif = validateBanner({ contentType: "image/gif", bytes: PNG });
check("a disallowed type (GIF) is rejected", !gif.ok && gif.code === "content_type_not_allowed");

const pdf = validateBanner({ contentType: "application/pdf", bytes: PNG });
check("a PDF content type is rejected", !pdf.ok && pdf.code === "content_type_not_allowed");

const svg = validateBanner({ contentType: "image/svg+xml", bytes: SVG });
check("an SVG is rejected (not an allowed type)", !svg.ok && svg.code === "content_type_not_allowed");

// The security case: a client can always LIE about Content-Type.
const disguised = validateBanner({ contentType: "image/png", bytes: EXE });
check(
  "an EXE renamed/declared as image/png is rejected on its bytes",
  !disguised.ok && disguised.code === "content_mismatch",
);
const svgAsPng = validateBanner({ contentType: "image/png", bytes: SVG });
check(
  "an SVG declared as image/png is rejected on its bytes",
  !svgAsPng.ok && svgAsPng.code === "content_mismatch",
);
const jpegAsPng = validateBanner({ contentType: "image/png", bytes: JPEG });
check(
  "a real JPEG declared as image/png is rejected (type must match content)",
  !jpegAsPng.ok && jpegAsPng.code === "content_mismatch",
);

const empty = validateBanner({ contentType: "image/png", bytes: new Uint8Array() });
check("an empty file is rejected", !empty.ok && empty.code === "empty_file");

// Size: 2 MB cap, stricter than filePolicy's 5 MB backstop.
check("the Day 6 cap is 2 MB", BANNER_MAX_BYTES === 2 * 1024 * 1024);
const atLimit = new Uint8Array(BANNER_MAX_BYTES);
atLimit.set(PNG, 0);
check("a file exactly at the 2 MB limit is accepted", validateBanner({ contentType: "image/png", bytes: atLimit }).ok);
const overLimit = new Uint8Array(BANNER_MAX_BYTES + 1);
overLimit.set(PNG, 0);
const tooBig = validateBanner({ contentType: "image/png", bytes: overLimit });
check("a file one byte over 2 MB is rejected", !tooBig.ok && tooBig.code === "too_large");
check(
  "an oversized file is rejected BEFORE its type is considered",
  (() => {
    const junk = new Uint8Array(BANNER_MAX_BYTES + 1); // not an image at all
    const r = validateBanner({ contentType: "image/png", bytes: junk });
    return !r.ok && r.code === "too_large";
  })(),
);

section("Rejection messages are safe:");
for (const code of ["empty_file", "too_large", "content_type_not_allowed", "content_mismatch"]) {
  const message = bannerRejectionMessage(code);
  check(
    `${code} yields a message with no path/internals`,
    typeof message === "string" &&
      message.length > 0 &&
      !message.includes("/") &&
      !message.includes("\\") &&
      !message.includes("Error"),
  );
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} admin-content check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} admin-content checks PASSED.`);
