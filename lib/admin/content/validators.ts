// Day 6 admin content validators — PURE logic with NO relative value imports
// (only erasable `import type`), so the node-based test runner loads this module
// directly as real code, exactly like lib/auth/roles.ts, lib/content/validators.ts
// and lib/storage/filePolicy.ts.
//
// SECURITY: every admin mutation is validated here on the server. Nothing a form
// posts is trusted — not the status, not the publication state, not the file's
// declared Content-Type (see sniffImageType), and never an actor id or role.

import type {
  AdminFieldErrors,
  AdminNodeType,
  CredentialInput,
  ProgrammeInput,
  ProjectInput,
  PublishReadiness,
} from "./types";

/** Day 6 banner cap. Deliberately stricter than the 5 MB in lib/storage/filePolicy.ts,
 *  which stays untouched as a defence-in-depth backstop (see day6_banner_spec.md). */
export const BANNER_MAX_BYTES = 2 * 1024 * 1024;

export const BANNER_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type BannerContentType = (typeof BANNER_CONTENT_TYPES)[number];

export type BannerRejection =
  | "empty_file"
  | "too_large"
  | "content_type_not_allowed"
  | "content_mismatch"; // declared type contradicts the actual bytes

const TITLE_MAX = 200;
const CODE_MAX = 32;
const ORG_MAX = 200;
const SUMMARY_MAX = 5000;
const SLUG_MAX = 120;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Lowercase, hyphenated, ASCII-only slug. Never empty for non-empty input. */
export function slugify(input: string): string {
  const base = text(input)
    .toLowerCase()
    .normalize("NFKD")
    // NFKD splits accents into combining marks; drop them, then anything left that
    // is not [a-z0-9] becomes a hyphen. So "Éco-Design" -> "eco-design".
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
  return base;
}

/** A slug is acceptable only if it round-trips through slugify (no smuggled characters). */
export function isValidSlug(slug: string): boolean {
  const s = text(slug);
  if (s.length === 0 || s.length > SLUG_MAX) return false;
  return slugify(s) === s;
}

function requireField(
  errors: AdminFieldErrors,
  field: string,
  value: string,
  label: string,
  max: number,
): void {
  if (value.length === 0) {
    errors[field] = `${label} is required.`;
  } else if (value.length > max) {
    errors[field] = `${label} must be ${max} characters or fewer.`;
  }
}

/**
 * A UUID is the only shape we ever accept for an id coming off a form.
 *
 * This checks the SHAPE (8-4-4-4-12 hex), not RFC-4122 version/variant bits.
 * That distinction matters: a Postgres `uuid` column stores any 128-bit value,
 * and the Day 1 seed deliberately uses readable ids such as
 * `c0000000-0000-0000-0000-000000000001`, whose version nibble is `0`. An
 * RFC-strict check ([1-5] / [89ab]) rejected every seeded id, so an admin could
 * not link a seeded Micro Credential to a Programme at all. The integration
 * fixtures used randomUUID() (real v4), which hid the bug.
 *
 * Shape is all this guard needs to do: it keeps non-uuid junk out of a parameter
 * that is cast to `uuid`, and the database remains the final authority.
 */
export function isUuid(value: unknown): boolean {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

export function validateProjectInput(input: ProjectInput): {
  ok: boolean;
  errors: AdminFieldErrors;
} {
  const errors: AdminFieldErrors = {};
  requireField(errors, "title", text(input.title), "Name", TITLE_MAX);

  const slug = text(input.slug);
  if (slug.length > 0 && !isValidSlug(slug)) {
    errors.slug = "Slug may contain only lowercase letters, numbers and hyphens.";
  }
  if (text(input.organisation).length > ORG_MAX) {
    errors.organisation = `Organisation must be ${ORG_MAX} characters or fewer.`;
  }
  if (text(input.summary).length > SUMMARY_MAX) {
    errors.summary = `Description must be ${SUMMARY_MAX} characters or fewer.`;
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

/** US-A-01: a Micro Credential needs Name, Number (e.g. MC01), Organisation, Author and a Project. */
export function validateCredentialInput(input: CredentialInput): {
  ok: boolean;
  errors: AdminFieldErrors;
} {
  const errors: AdminFieldErrors = {};
  requireField(errors, "title", text(input.title), "Name", TITLE_MAX);
  requireField(errors, "code", text(input.code), "Number", CODE_MAX);
  requireField(errors, "organisation", text(input.organisation), "Organisation", ORG_MAX);
  requireField(errors, "author", text(input.author), "Author", TITLE_MAX);
  requireField(errors, "summary", text(input.summary), "About / context", SUMMARY_MAX);

  if (!isUuid(input.projectId)) {
    errors.projectId = "Select a Project.";
  }
  const slug = text(input.slug);
  if (slug.length > 0 && !isValidSlug(slug)) {
    errors.slug = "Slug may contain only lowercase letters, numbers and hyphens.";
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

export function validateProgrammeInput(input: ProgrammeInput): {
  ok: boolean;
  errors: AdminFieldErrors;
} {
  const errors: AdminFieldErrors = {};
  requireField(errors, "title", text(input.title), "Name", TITLE_MAX);
  requireField(errors, "organisation", text(input.organisation), "Organisation", ORG_MAX);
  requireField(errors, "summary", text(input.summary), "About / context", SUMMARY_MAX);

  if (text(input.code).length > CODE_MAX) {
    errors.code = `Number must be ${CODE_MAX} characters or fewer.`;
  }
  const slug = text(input.slug);
  if (slug.length > 0 && !isValidSlug(slug)) {
    errors.slug = "Slug may contain only lowercase letters, numbers and hyphens.";
  }
  const ids = input.credentialIds ?? [];
  if (ids.some((id) => !isUuid(id))) {
    errors.credentialIds = "One or more selected Micro Credentials are invalid.";
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

/**
 * Publish-readiness (Step 4 / Step 10). Publishing is refused unless the node
 * carries the fields a learner is promised on the catalogue (US-L-07: banner,
 * title, organisation, about) — minus the banner, which stays optional so a
 * credential can go live before design supplies artwork (a placeholder renders).
 */
export function checkPublishReadiness(node: {
  node_type: AdminNodeType;
  title: string | null;
  slug: string | null;
  code: string | null;
  organisation: string | null;
  summary: string | null;
  linkedCredentialCount?: number;
}): PublishReadiness {
  const errors: AdminFieldErrors = {};

  if (text(node.title).length === 0) errors.title = "A title is required before publishing.";
  if (!isValidSlug(text(node.slug))) errors.slug = "A valid slug is required before publishing.";

  if (node.node_type === "credential" || node.node_type === "programme") {
    if (text(node.organisation).length === 0) {
      errors.organisation = "An organisation is required before publishing.";
    }
    if (text(node.summary).length === 0) {
      errors.summary = "About / context details are required before publishing.";
    }
  }
  if (node.node_type === "credential" && text(node.code).length === 0) {
    errors.code = "A number (e.g. MC01) is required before publishing.";
  }
  if (node.node_type === "programme" && (node.linkedCredentialCount ?? 0) === 0) {
    errors.credentialIds = "Link at least one Micro Credential before publishing.";
  }

  return { ok: Object.keys(errors).length === 0, errors };
}

/**
 * Identify an image from its MAGIC BYTES. The browser-supplied Content-Type is
 * an assertion, not evidence — a .exe renamed to .png arrives as "image/png".
 * The upload is accepted only when the declared type and the real bytes agree.
 */
export function sniffImageType(bytes: Uint8Array): BannerContentType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 && // P
    bytes[2] === 0x4e && // N
    bytes[3] === 0x47 && // G
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // WEBP: "RIFF" <4-byte size> "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return "image/webp";
  }
  return null;
}

/** Server-side banner gate: size, declared type, and real content must all agree. */
export function validateBanner(input: {
  contentType: string;
  bytes: Uint8Array;
}): { ok: true; contentType: BannerContentType } | { ok: false; code: BannerRejection } {
  const size = input.bytes.byteLength;
  if (size === 0) return { ok: false, code: "empty_file" };
  if (size > BANNER_MAX_BYTES) return { ok: false, code: "too_large" };

  const declared = text(input.contentType).toLowerCase();
  if (!(BANNER_CONTENT_TYPES as readonly string[]).includes(declared)) {
    return { ok: false, code: "content_type_not_allowed" };
  }

  const actual = sniffImageType(input.bytes);
  if (actual === null) return { ok: false, code: "content_mismatch" };
  // JPEG is served under exactly one type here, so a straight comparison is enough.
  if (actual !== declared) return { ok: false, code: "content_mismatch" };

  return { ok: true, contentType: actual };
}

/** Human-safe message for a rejected banner (no internals, no paths). */
export function bannerRejectionMessage(code: BannerRejection): string {
  switch (code) {
    case "empty_file":
      return "The banner file is empty.";
    case "too_large":
      return "The banner must be 2 MB or smaller.";
    case "content_type_not_allowed":
      return "The banner must be a JPEG, PNG or WEBP image.";
    case "content_mismatch":
      return "The file contents are not a valid JPEG, PNG or WEBP image.";
  }
}
