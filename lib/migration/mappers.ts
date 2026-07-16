// Day 9 — deterministic source-id + mapping rules. PURE.
//
// The identity strategy a real migration would rely on. It is deliberately DETERMINISTIC:
// the same Open edX record always yields the same source id, so a migration can be re-run
// safely (idempotency) and a partially-completed run can be resumed without duplicating
// anything.
//
// This reuses the convention Day 8 ALREADY established when importing OLX — the imported
// credential stores:
//
//   content_nodes.metadata.source = { system: "open_edx_olx", course_id, course_org, ... }
//
// so Day 9 does not invent a second identity scheme, and does not need a new column: the
// key lives in the existing `metadata` jsonb.

/** The source systems a migration would read from. */
export type SourceSystem = "open_edx_olx" | "open_edx_lms" | "open_edx_credentials";

/**
 * Build the deterministic source id for a record.
 *
 * Format: `<system>:<type>:<natural-key>`. The natural key is the Open edX identifier
 * that is already globally unique within its system (a course key, a user id, a
 * verify_uuid) — never a positional index, never a hash of mutable display text, and
 * never anything derived from a clock. Two runs over the same input therefore agree.
 *
 * Returns null when the natural key is missing, so a caller must treat the record as
 * unmappable rather than fabricate an id.
 */
export function deterministicSourceId(
  system: SourceSystem,
  type: "course" | "user" | "enrolment" | "certificate" | "programme",
  naturalKey: string | null | undefined,
): string | null {
  if (typeof naturalKey !== "string") return null;
  const key = naturalKey.trim();
  if (key === "") return null;
  return `${system}:${type}:${key}`;
}

/**
 * The metadata patch a real migration would write onto a migrated node.
 * Shaped to match what Day 8's importer already writes, so the two cannot drift.
 */
export function sourceMetadataPatch(input: {
  system: SourceSystem;
  sourceId: string;
  courseId?: string | null;
  courseOrg?: string | null;
}): { source: Record<string, unknown> } {
  return {
    source: {
      system: input.system,
      source_id: input.sourceId,
      ...(input.courseId ? { course_id: input.courseId } : {}),
      ...(input.courseOrg ? { course_org: input.courseOrg } : {}),
    },
  };
}

/**
 * The upsert key a real migration would use for idempotency.
 *
 * A re-run must UPDATE the previously-migrated node rather than insert a duplicate, so the
 * lookup is on the stored source id, not on the slug or title (both of which an admin can
 * edit after import).
 *
 * NOTE FOR A REAL MIGRATION: `metadata->'source'->>'source_id'` currently has no unique
 * index. Before a real run, add one additive migration creating a UNIQUE index on that
 * expression (partial, WHERE deleted_at IS NULL). Day 9 does NOT add it, because no
 * migration is being performed and the index would be dead weight until one is.
 */
export function idempotencyLookupSql(): string {
  return `SELECT id FROM content_nodes
           WHERE metadata -> 'source' ->> 'source_id' = $1
             AND deleted_at IS NULL
           LIMIT 1`;
}

/** Open edX course keys look like `course-v1:ORG+CODE+RUN`. */
export function isCourseKey(value: string): boolean {
  return /^course-v1:[^+\s]+\+[^+\s]+\+[^+\s]+$/.test(value);
}

/**
 * Rebuild the FULL Open edX course key from an OLX root element.
 *
 * This matters more than it looks. `course/course.xml` carries three separate attributes:
 *
 *   <course org="UNIGE" course="SC-MC03" url_name="2026-T2">
 *
 * The `course` attribute alone is only the course NUMBER ("SC-MC03") — it is NOT unique
 * across organisations or runs. The identifier that the live site's URLs, the LMS and the
 * certificate records all key on is the composite:
 *
 *   course-v1:UNIGE+SC-MC03+2026-T2
 *
 * Using the bare number as a migration source id would collide across runs and would not
 * join to the audited course-about URLs. Returns null if any part is missing, so the
 * caller must treat the course as unmappable rather than invent a key.
 */
export function buildCourseKey(
  org: string | null | undefined,
  courseNumber: string | null | undefined,
  run: string | null | undefined,
): string | null {
  const parts = [org, courseNumber, run].map((p) => (typeof p === "string" ? p.trim() : ""));
  if (parts.some((p) => p === "")) return null;
  const key = `course-v1:${parts[0]}+${parts[1]}+${parts[2]}`;
  return isCourseKey(key) ? key : null;
}

/**
 * Fields that must NEVER appear in a migration report or an export.
 *
 * The dry-run asserts its own output against this list, so a future change that starts
 * echoing a learner's email into a report fails a test instead of shipping.
 */
export const FORBIDDEN_PII_FIELDS = [
  "email",
  "password",
  "password_hash",
  "username",
  "full_name",
  "first_name",
  "last_name",
  "date_of_birth",
  "address",
  "phone",
  "ip_address",
] as const;

/** Redact a record to the non-identifying fields a report may safely carry. */
export function redactForReport<T extends Record<string, unknown>>(record: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if ((FORBIDDEN_PII_FIELDS as readonly string[]).includes(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out as Partial<T>;
}
