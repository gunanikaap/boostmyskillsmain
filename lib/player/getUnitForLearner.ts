// Server-side unit authorization + learner-safe content resolution.
//
// SECURITY: `userId` is ALWAYS the server-derived authenticated user id. This is
// the single gate every unit read goes through. It enforces, in order:
//   1. the node exists and is a `unit`
//   2. the unit (and its whole `contains` ancestry) is effectively visible
//      (published + visible + not deleted) — draft/hidden/ancestor-hidden 404s
//   3. the unit has a `credential` ancestor
//   4. the learner has an ACTIVE enrolment in that credential (programme fan-out
//      enrolments count — they are ordinary active rows)
// Only then does it return the unit — and for MCQ it returns the LEARNER-SAFE
// payload (answer key stripped). Inaccessible units never leak metadata.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { isNodeEffectivelyVisible, VISIBLE_CTE } from "@/lib/content/visibility";
import { assertExactUnitPathInCredential } from "@/lib/content/hierarchyIntegrity";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import {
  readMcqContent,
  readPdfContent,
  readReadingContent,
  readVideoContent,
  readUnitType,
  toLearnerSafeMcq,
} from "./unitContent";
import type {
  McqContentSafe,
  PdfContent,
  PlayerUnitType,
  ReadingContent,
  VideoContent,
} from "./types";

export type UnitAccessError =
  | "not_found"
  | "wrong_node_type"
  | "not_visible"
  | "no_credential"
  | "credential_mismatch"
  | "not_enrolled";

interface UnitRow {
  id: string;
  slug: string;
  title: string;
  metadata: unknown;
}

export interface LearnerUnit {
  id: string;
  slug: string;
  title: string;
  credentialId: string;
  unitType: PlayerUnitType;
  reading: ReadingContent | null;
  video: VideoContent | null;
  /** PDF reference — a `files` row id only, never a URL or storage key. */
  pdf: PdfContent | null;
  /** LEARNER-SAFE MCQ (no answer key) — the only MCQ shape that leaves the server. */
  mcq: McqContentSafe | null;
}

export type UnitAccessResult =
  | { ok: true; unit: LearnerUnit }
  | { ok: false; code: UnitAccessError };

async function loadUnitRow(unitId: string, db: Queryable): Promise<UnitRow | null> {
  const rows = await db.query<UnitRow>(
    `SELECT id, slug, title, metadata
       FROM content_nodes
      WHERE id = $1 AND node_type = 'unit' LIMIT 1`,
    [unitId],
  );
  return rows[0] ?? null;
}

/** The effectively-visible credential id for a slug, or null. Server-authoritative. */
export async function resolveVisibleCredentialIdBySlug(
  credentialSlug: string,
  db: Queryable = { query },
): Promise<string | null> {
  const rows = await db.query<{ id: string }>(
    `${VISIBLE_CTE}
     SELECT cn.id
       FROM content_nodes cn
       JOIN effective_visibility ev ON ev.node_id = cn.id
      WHERE cn.node_type = 'credential' AND cn.slug = $1
      LIMIT 1`,
    [credentialSlug],
  );
  return rows[0]?.id ?? null;
}

/**
 * Resolve a unit for a learner with full authorization. Returns a learner-safe
 * unit or a typed error code (never throws for the expected denial paths).
 *
 * SECURITY (D4-CODEX-001): the caller supplies the ROUTE credential slug. The
 * unit's own credential ancestor must equal the credential that slug resolves
 * to — otherwise a learner enrolled in both credential A and B could open
 * `/learn/<A>/<unit-of-B>`. A client-supplied slug is never trusted on its own;
 * it is re-resolved to a credential id server-side and compared to the unit's
 * real ancestry.
 */
export async function getUnitForLearner(
  userId: string,
  credentialSlug: string,
  unitId: string,
  db: Queryable = { query },
): Promise<UnitAccessResult> {
  if (!isUuid(unitId)) return { ok: false, code: "not_found" };

  const row = await loadUnitRow(unitId, db);
  if (!row) return { ok: false, code: "wrong_node_type" }; // not a unit / missing

  if (!(await isNodeEffectivelyVisible(unitId, db))) return { ok: false, code: "not_visible" };

  // The route credential is authoritative (resolved from the slug, server-side).
  const requestedCredentialId = await resolveVisibleCredentialIdBySlug(credentialSlug, db);
  if (!requestedCredentialId) return { ok: false, code: "credential_mismatch" };

  // D7-RR2-001: the unit must sit on the EXACT authored path
  // Credential -> Section -> Subsection -> Unit under the route credential — NOT merely be
  // reachable via some `contains` edge. This replaces the old nearest-ancestor resolution
  // (`getCredentialAncestorId`, ORDER BY depth LIMIT 1), which accepted a direct
  // `Credential -> Unit` shortcut and was nondeterministic for a two-full-path unit. A
  // shortcut, wrong-kind intermediate, orphan, multi-parent/ambiguous unit, or foreign
  // credential all fail closed here — before any content is resolved or returned.
  const path = await assertExactUnitPathInCredential(requestedCredentialId, unitId, db);
  if (!path.ok) return { ok: false, code: "credential_mismatch" };
  const credentialId = requestedCredentialId;

  if (!(await isUserEnrolledInCredential(userId, credentialId, db))) {
    return { ok: false, code: "not_enrolled" };
  }

  const unitType = readUnitType(row.metadata);
  const mcqServer = unitType === "mcq" ? readMcqContent(row.metadata) : null;

  return {
    ok: true,
    unit: {
      id: row.id,
      slug: row.slug,
      title: row.title,
      credentialId,
      unitType,
      reading: unitType === "reading" ? readReadingContent(row.metadata) : null,
      video: unitType === "video" ? readVideoContent(row.metadata) : null,
      pdf: unitType === "pdf" ? readPdfContent(row.metadata) : null,
      mcq: mcqServer ? toLearnerSafeMcq(mcqServer) : null,
    },
  };
}

function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
