// Day 9 — OLX export orchestration.
//
// SECURITY POSTURE (identical to Day 6/7/8):
//   * every entry point starts with requireAdminActor() — the actor id only LOOKS UP the
//     row; authorization is decided by users.role in the database, never by client input;
//   * the archive is stored PRIVATELY through the existing storage adapter, under the
//     existing `olx_archive` file class (policy: private, no public URL);
//   * a job row records the outcome; an audit event records who exported what;
//   * NO learner data, NO secret and NO internal uuid is ever written into the archive.
//
// NO NEW TABLE, NO NEW COLUMN, NO NEW FILE CLASS, NO NEW DEPENDENCY. It reuses
// admin_jobs (job_type='olx_export'), files (via the storage adapter), audit_events, and
// node:zlib.
//
// DRAFT CREDENTIALS MAY BE EXPORTED. That is deliberate (admin/UAT readiness) and safe:
// the archive is private, admin-only, and never reachable by a learner route. The
// credential's publication state is recorded on the summary so a reviewer can see it.
//
// SELF-CHECK: before the archive is stored, it is re-validated through the REAL Day 8
// import gate (validateArchiveBytes + parseOlxToPlan). An export this platform's own
// importer would reject never reaches storage — the export cannot drift from the importer
// without a job failing loudly.

import { createHash } from "node:crypto";
import { query } from "@/lib/db/pool";
import { requireAdminActor } from "@/lib/admin/content/guard";
import { recordAuditEvent } from "@/lib/admin/content/audit";
import { getStorageProvider, resolveStorageProviderName, StorageError } from "@/lib/storage";
import { validateArchiveBytes } from "@/lib/olx/import/archiveSafety";
import { parseOlxToPlan } from "@/lib/olx/import/courseParser";
import type { AdminResult } from "@/lib/admin/content/types";
import { mapCredentialToOlx, type ExportableCredential } from "./mapContentNodesToOlx";
import { buildTarGz, TarWriteError } from "./tarArchive";
import { createOlxExportJob, finishOlxExportJob } from "./jobs";
import type { OlxExportSummary, RunExportResult } from "./types";

// ---------------------------------------------------------------------------
// Reading the credential (the ONLY data the archive is built from)
// ---------------------------------------------------------------------------

interface CredentialRow {
  id: string;
  slug: string;
  title: string;
  code: string | null;
  organisation: string | null;
  project_code: string | null;
  metadata: unknown;
  publication_status: string;
  visibility: string;
}

interface TreeRow {
  id: string;
  node_type: string;
  slug: string;
  title: string;
  metadata: unknown;
  parent_id: string;
  position: number;
}

/**
 * Load one credential and its ordered Section/Subsection/Unit tree.
 *
 * SELECTs are restricted to content columns — no join to users, enrollments,
 * progress_records, assessment_attempts or certificates exists here, so learner data
 * cannot reach the archive even by accident.
 *
 * Ordering mirrors the builder/player exactly: content_links.position, tie-broken by title.
 */
async function loadExportableCredential(
  idOrSlug: string,
): Promise<{ row: CredentialRow; credential: ExportableCredential } | null> {
  let rows: CredentialRow[];
  const byId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
  try {
    rows = await query<CredentialRow>(
      `SELECT id, slug, title, code, organisation, project_code, metadata,
              publication_status::text AS publication_status, visibility::text AS visibility
         FROM content_nodes
        WHERE node_type = 'credential' AND deleted_at IS NULL AND ${byId ? "id = $1::uuid" : "slug = $1"}
        LIMIT 1`,
      [idOrSlug],
    );
  } catch {
    return null;
  }
  const row = rows[0];
  if (!row) return null;

  const tree = await query<TreeRow>(
    `WITH RECURSIVE d(id, node_type, slug, title, metadata, parent_id, position) AS (
       SELECT cn.id, cn.node_type::text, cn.slug, cn.title, cn.metadata, cl.parent_id, cl.position
         FROM content_links cl
         JOIN content_nodes cn ON cn.id = cl.child_id
        WHERE cl.parent_id = $1::uuid AND cl.relation = 'contains' AND cn.deleted_at IS NULL
       UNION ALL
       SELECT cn.id, cn.node_type::text, cn.slug, cn.title, cn.metadata, cl.parent_id, cl.position
         FROM d
         JOIN content_links cl ON cl.parent_id = d.id AND cl.relation = 'contains'
         JOIN content_nodes cn ON cn.id = cl.child_id
        WHERE cn.deleted_at IS NULL
     )
     SELECT id, node_type, slug, title, metadata, parent_id, position FROM d
      ORDER BY position, title`,
    [row.id],
  );

  const childrenOf = (parentId: string, type: string): TreeRow[] =>
    tree.filter((t) => t.parent_id === parentId && t.node_type === type);

  const credential: ExportableCredential = {
    slug: row.slug,
    title: row.title,
    code: row.code,
    organisation: row.organisation,
    projectCode: row.project_code,
    metadata: row.metadata,
    sections: childrenOf(row.id, "section").map((section) => ({
      slug: section.slug,
      title: section.title,
      subsections: childrenOf(section.id, "subsection").map((sub) => ({
        slug: sub.slug,
        title: sub.title,
        units: childrenOf(sub.id, "unit").map((unit) => ({
          slug: unit.slug,
          title: unit.title,
          metadata: unit.metadata,
        })),
      })),
    })),
  };
  return { row, credential };
}

// ---------------------------------------------------------------------------
// Private archive storage
// ---------------------------------------------------------------------------

/**
 * Store the export privately through the existing storage adapter.
 *
 * The storage key is server-controlled (never a user-supplied name), the object is private
 * (the `olx_archive` file class has policy `private` and gets no public URL), and the
 * content type is the verified `application/gzip`.
 */
async function storeExportArchive(
  actorId: string,
  jobId: string,
  credentialSlug: string,
  bytes: Uint8Array,
): Promise<{ fileId: string; storageKey: string; filename: string; sha256: string }> {
  const provider = getStorageProvider();
  // A NEUTRAL, server-chosen filename. The slug is already [a-z0-9-], and sanitizeFilename
  // inside the provider is the backstop.
  const filename = `olx-export-${credentialSlug}.tar.gz`;
  const meta = await provider.putObject({
    fileClass: "olx_archive",
    filename,
    contentType: "application/gzip",
    body: bytes,
    nodeId: null,
  });

  const sha256 = createHash("sha256").update(Buffer.from(bytes)).digest("hex");
  await query(`UPDATE files SET metadata = metadata || $2::jsonb WHERE id = $1`, [
    meta.id,
    JSON.stringify({
      export_job_id: jobId,
      exported_by: actorId,
      credential_slug: credentialSlug,
      checksum_sha256: sha256,
      provider: resolveStorageProviderName(),
      visibility: "private",
      direction: "export",
    }),
  ]);
  return { fileId: meta.id, storageKey: meta.storageKey, filename, sha256 };
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

function emptySummary(): OlxExportSummary {
  return {
    credentialId: "",
    credentialSlug: "",
    credentialTitle: "",
    credentialCode: null,
    publicationStatus: "",
    visibility: "",
    courseKey: null,
    archiveFileId: null,
    archiveFilename: null,
    archiveBytes: null,
    archiveSha256: null,
    counts: null,
    warnings: [],
    selfCheck: null,
    failureReason: null,
  };
}

/**
 * Export one Micro Credential to a private OLX archive.
 *
 * Returns `forbidden` (not throws) when the actor is not an admin, and `not_found` when the
 * credential does not exist — the caller cannot tell the two apart from the outside, by
 * design. A job is only created AFTER authorization succeeds, so an anonymous or learner
 * caller leaves no trace and cannot enumerate credentials via job rows.
 */
export async function runOlxExport(
  actorId: string | null,
  idOrSlug: string,
): Promise<AdminResult<RunExportResult>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const loaded = await loadExportableCredential(idOrSlug);
  if (!loaded) return { ok: false, code: "not_found" };
  const { row, credential } = loaded;

  const jobId = await createOlxExportJob(actor.value.id, { credentialId: row.id, credentialSlug: row.slug });

  const base: OlxExportSummary = {
    ...emptySummary(),
    credentialId: row.id,
    credentialSlug: row.slug,
    credentialTitle: row.title,
    credentialCode: row.code,
    publicationStatus: row.publication_status,
    visibility: row.visibility,
  };

  const fail = async (reason: string): Promise<AdminResult<RunExportResult>> => {
    const summary = { ...base, failureReason: reason };
    await finishOlxExportJob(jobId, "failed", summary, reason);
    try {
      await recordAuditEvent(actor.value.id, "olx_export_failed", "credential", row.id, {
        job_id: jobId,
        reason,
      });
    } catch {
      // Best-effort: a failed export has no content to be atomic with.
    }
    return { ok: true, value: { jobId, status: "failed", summary } };
  };

  // 1) Build the plan + archive.
  let plan;
  let bytes: Uint8Array;
  try {
    plan = mapCredentialToOlx(credential);
    bytes = buildTarGz(plan.files.map((f) => ({ path: f.path, data: new TextEncoder().encode(f.content) })));
  } catch (err) {
    return fail(
      err instanceof TarWriteError
        ? `Archive construction rejected an unsafe entry (${err.code}).`
        : "The export could not be built.",
    );
  }

  // 2) SELF-CHECK through the REAL Day 8 import gate, BEFORE storing anything. An archive
  //    our own importer would reject must never be handed to an admin as a deliverable.
  const validated = validateArchiveBytes(bytes, `olx-export-${row.slug}.tar.gz`, "application/gzip");
  if (!validated.ok) {
    return fail(`Self-check failed: the generated archive was rejected by the import gate (${validated.code}).`);
  }
  const reparsed = parseOlxToPlan(validated.entries);
  if (!reparsed.ok) {
    return fail(`Self-check failed: the generated archive could not be parsed back (${reparsed.code}).`);
  }

  const summaryWithPlan: OlxExportSummary = {
    ...base,
    courseKey: plan.courseKey,
    counts: plan.counts,
    warnings: plan.warnings,
    archiveBytes: bytes.byteLength,
    selfCheck: { archiveAccepted: true, parseAccepted: true, message: null },
  };

  // 3) Store privately.
  let stored: Awaited<ReturnType<typeof storeExportArchive>>;
  try {
    stored = await storeExportArchive(actor.value.id, jobId, row.slug, bytes);
  } catch (err) {
    const reason =
      err instanceof StorageError ? `Private archive storage failed (${err.code}).` : "Private archive storage failed.";
    const summary = { ...summaryWithPlan, failureReason: reason };
    await finishOlxExportJob(jobId, "failed", summary, reason);
    return { ok: true, value: { jobId, status: "failed", summary } };
  }

  const summary: OlxExportSummary = {
    ...summaryWithPlan,
    archiveFileId: stored.fileId,
    archiveFilename: stored.filename,
    archiveSha256: stored.sha256,
  };

  await finishOlxExportJob(jobId, "succeeded", summary, null);
  try {
    await recordAuditEvent(actor.value.id, "olx_export_succeeded", "credential", row.id, {
      job_id: jobId,
      course_key: plan.courseKey,
      sections: plan.counts.sections,
      subsections: plan.counts.subsections,
      units: plan.counts.units,
      placeholder_units: plan.counts.placeholderUnits,
      archive_file_id: stored.fileId,
    });
  } catch {
    // Best-effort (the Day 8 rule): a post-success audit failure must not flip a
    // succeeded job or delete a stored archive.
  }

  return { ok: true, value: { jobId, status: "succeeded", summary } };
}

/**
 * Build an export WITHOUT storing it — admin-only, used by the CLI's --dry-run and by the
 * round-trip verification. Creates no job, writes no file, stores nothing.
 */
export async function buildOlxExportPreview(
  actorId: string | null,
  idOrSlug: string,
): Promise<AdminResult<{ bytes: Uint8Array; plan: ReturnType<typeof mapCredentialToOlx> }>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const loaded = await loadExportableCredential(idOrSlug);
  if (!loaded) return { ok: false, code: "not_found" };

  const plan = mapCredentialToOlx(loaded.credential);
  const bytes = buildTarGz(plan.files.map((f) => ({ path: f.path, data: new TextEncoder().encode(f.content) })));
  return { ok: true, value: { bytes, plan } };
}
