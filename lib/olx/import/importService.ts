// Day 8 OLX import — pipeline orchestration + transactional draft creation.
//
// SECURITY POSTURE (identical to the Day 6/7 services):
//   * every entry point starts with requireAdminActor() — the actor id is only used
//     to LOOK UP the row; authorization is decided by users.role in the database, never
//     by anything a client sent;
//   * validation happens BEFORE storage and BEFORE any content is written;
//   * the whole draft tree is created in ONE transaction with its audit row, so a failed
//     import leaves NO learner-visible partial content;
//   * the imported Credential is born draft+hidden and is NEVER auto-published.
//
// NO NEW TABLE. Uses content_nodes / content_links (the draft tree), the existing
// storage adapter (private raw archive), admin_jobs (status + summary) and audit_events.

import { createHash } from "node:crypto";
import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "@/lib/admin/content/guard";
import { recordAuditEvent } from "@/lib/admin/content/audit";
import {
  generateUniqueSlug,
  getNodeById,
  insertNode,
  isUniqueViolation,
  linkNodes,
} from "@/lib/admin/content/nodes";
import { validateUnitPayload } from "@/lib/admin/builder/validators";
import { getPublishReadinessReport } from "@/lib/admin/builder/publishReadiness";
import { listCredentialStructure } from "@/lib/admin/builder/structure";
import { getStorageProvider, resolveStorageProviderName, StorageError } from "@/lib/storage";
import { sanitizeFilename } from "@/lib/storage/filePolicy";
import type { AdminResult } from "@/lib/admin/content/types";
import type { CredentialStructure } from "@/lib/admin/builder/types";
import { validateArchiveBytes } from "./archiveSafety";
import { parseOlxToPlan } from "./courseParser";
import { extractToTempDir } from "./tempExtract";
import {
  createOlxImportJob,
  finishJob,
  getOlxImportJob,
  markJobRunning,
  type OlxImportJobView,
} from "./jobs";
import type { OlxArchiveLimits } from "./limits";
import type { OlxImportPlan, OlxImportStatus, OlxImportSummary } from "./types";

export interface RunImportInput {
  bytes: Uint8Array;
  filename: string;
  contentType: string;
  /** Optional existing Project to attach the draft credential under. */
  projectId?: string | null;
}

export interface RunImportResult {
  jobId: string;
  status: OlxImportStatus;
  credentialId: string | null;
  summary: OlxImportSummary;
}

const EMPTY_SUMMARY = (originalFilename: string | null): OlxImportSummary => ({
  originalFilename,
  rawArchiveFileId: null,
  rawArchiveStored: false,
  outputNodeId: null,
  outputSlug: null,
  course: null,
  counts: null,
  warnings: [],
  readiness: null,
  rejectionReason: null,
});

/** Public wrapper around the archive-safety gate (used by tests + the CLI). */
export function validateOlxArchive(
  bytes: Uint8Array,
  filename: string,
  contentType: string,
  overrides: Partial<OlxArchiveLimits> = {},
) {
  return validateArchiveBytes(bytes, filename, contentType, overrides);
}

// ---------------------------------------------------------------------------
// Private raw-archive storage
// ---------------------------------------------------------------------------

/**
 * Store the ORIGINAL archive privately through the existing storage adapter and record
 * traceable metadata on the files row. The storage key is server-controlled (never the
 * raw filename), the object is private (no public URL), and the content type is forced
 * to the verified `application/gzip` (the archive already passed the magic-byte check),
 * so a blank/mislabelled browser type can't defeat the file-class policy.
 */
export async function storeRawOlxArchive(
  actorId: string,
  jobId: string,
  input: { bytes: Uint8Array; filename: string; contentType: string },
): Promise<{ fileId: string; storageKey: string }> {
  const provider = getStorageProvider();
  const meta = await provider.putObject({
    fileClass: "olx_archive",
    // A NEUTRAL, server-chosen name — never the raw upload filename — so the storage key
    // (private/olx_archive/<uuid>-olx-archive.tar.gz) cannot embed attacker-controlled text.
    // The real original filename is preserved (sanitised) in files.metadata below.
    filename: "olx-archive.tar.gz",
    contentType: "application/gzip",
    body: input.bytes,
    nodeId: null,
  });

  const checksum = createHash("sha256").update(Buffer.from(input.bytes)).digest("hex");
  // Enrich the files.metadata jsonb with import traceability (private, never public).
  await query(
    `UPDATE files SET metadata = metadata || $2::jsonb WHERE id = $1`,
    [
      meta.id,
      JSON.stringify({
        import_job_id: jobId,
        uploaded_by: actorId,
        original_filename: sanitizeFilename(input.filename),
        checksum_sha256: checksum,
        provider: resolveStorageProviderName(),
        visibility: "private",
      }),
    ],
  );
  return { fileId: meta.id, storageKey: meta.storageKey };
}

// ---------------------------------------------------------------------------
// Transactional draft creation
// ---------------------------------------------------------------------------

/** Insert a structure node (section/subsection/unit) born published+visible, tx-scoped. */
async function insertStructureTx(
  tx: Queryable,
  nodeType: "section" | "subsection" | "unit",
  slug: string,
  title: string,
  metadata: object,
): Promise<{ id: string }> {
  const rows = await tx.query<{ id: string }>(
    `INSERT INTO content_nodes
       (node_type, slug, title, metadata, publication_status, visibility, published_at)
     VALUES ($1::node_type, $2, $3, $4::jsonb,
             'published'::publication_status, 'visible'::visibility_status, now())
     RETURNING id`,
    [nodeType, slug, title.trim(), JSON.stringify(metadata)],
  );
  return rows[0];
}

function fallbackTitleFromFilename(filename: string | null): string {
  if (!filename) return "Imported Micro Credential";
  const base = filename.replace(/\.(tar\.gz|tgz)$/i, "").replace(/[._-]+/g, " ").trim();
  return base.length > 0 ? `Imported: ${base}` : "Imported Micro Credential";
}

function safeCode(courseId: string | null): string {
  const cleaned = (courseId ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return cleaned.length > 0 ? cleaned : `OLX${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

/**
 * Create exactly one draft Micro Credential and its Section/Subsection/Unit tree from a
 * parsed plan, in a SINGLE transaction. The Credential is draft+hidden (learner-invisible);
 * structure nodes are born published+visible so the whole subtree becomes live only when an
 * admin later publishes the Credential through the existing Day 6 flow. Source ordering is
 * preserved. Reused builder validators guarantee every unit payload is identical to a
 * natively-authored one.
 */
export async function mapOlxCourseToDraftCredential(
  actorId: string,
  plan: OlxImportPlan,
  ctx: { jobId: string; rawArchiveFileId: string | null; originalFilename: string | null; projectId?: string | null },
): Promise<AdminResult<{ credentialId: string; slug: string; title: string }>> {
  return withTransaction(async (tx) => {
    const title = plan.courseTitle?.trim() || fallbackTitleFromFilename(ctx.originalFilename);
    const organisation = plan.courseOrg?.trim() || null;
    const author = organisation || "Imported from Open edX";
    const slug = await generateUniqueSlug("credential", plan.courseId || title, {}, tx);

    const credentialMetadata = {
      author,
      source: {
        system: "open_edx_olx",
        course_id: plan.courseId,
        course_org: plan.courseOrg,
        course_run: plan.courseRunUrlName,
        imported_by: actorId,
        import_job_id: ctx.jobId,
        raw_archive_file_id: ctx.rawArchiveFileId,
        imported_at: new Date().toISOString(),
        warnings: plan.warnings.slice(0, 50),
      },
    };

    const credential = await insertNode(
      {
        nodeType: "credential",
        slug,
        title,
        code: safeCode(plan.courseId),
        organisation,
        summary:
          `Imported from an Open edX OLX archive` +
          (plan.courseId ? ` (course ${plan.courseId}).` : ".") +
          ` Review the structure and content, then publish through the standard flow.`,
        metadata: credentialMetadata,
        initialState: "draft_hidden", // learner-invisible until an admin publishes it
      },
      tx,
    );

    // Optional Project attachment (validated as a real project of the right kind).
    if (ctx.projectId) {
      const project = await getNodeById("project", ctx.projectId, tx);
      if (project) await linkNodes(project.id, credential.id, "contains", 0, tx);
    }

    let sectionPos = 0;
    for (const section of plan.sections) {
      sectionPos += 1;
      const secSlug = await generateUniqueSlug("section", section.title, {}, tx);
      const sec = await insertStructureTx(tx, "section", secSlug, section.title, {
        import: { source_url_name: section.sourceUrlName },
      });
      await linkNodes(credential.id, sec.id, "contains", sectionPos, tx);

      let subPos = 0;
      for (const sub of section.subsections) {
        subPos += 1;
        const subSlug = await generateUniqueSlug("subsection", sub.title, {}, tx);
        const subNode = await insertStructureTx(tx, "subsection", subSlug, sub.title, {
          import: { source_url_name: sub.sourceUrlName },
        });
        await linkNodes(sec.id, subNode.id, "contains", subPos, tx);

        let unitPos = 0;
        for (const unit of sub.units) {
          unitPos += 1;
          const payload = validateUnitPayload(unit.unitInput);
          if (!payload.ok) {
            // Should never happen (validated during parse); fail the whole import safely.
            throw new Error("imported unit payload failed validation at write time");
          }
          const unitMeta: Record<string, unknown> = {
            ...payload.metadata,
            import: {
              kind: unit.kind,
              source_path: unit.sourcePath,
              source_url_name: unit.sourceUrlName,
              ...(unit.unsupported ? { unsupported: unit.unsupported } : {}),
              ...(unit.warnings.length ? { warnings: unit.warnings.slice(0, 10) } : {}),
            },
          };
          const uSlug = await generateUniqueSlug("unit", unit.title, {}, tx);
          const un = await insertStructureTx(tx, "unit", uSlug, unit.title, unitMeta);
          await linkNodes(subNode.id, un.id, "contains", unitPos, tx);
        }
      }
    }

    // Audit INSIDE the transaction — a draft that cannot be audited does not happen.
    await recordAuditEvent(
      actorId,
      "olx_import_succeeded",
      "credential",
      credential.id,
      {
        job_id: ctx.jobId,
        source_course: plan.courseId ?? "",
        sections: plan.counts.sections,
        subsections: plan.counts.subsections,
        units: plan.counts.units,
        unsupported_units: plan.counts.unsupportedUnits,
      },
      tx,
    );

    return { ok: true as const, value: { credentialId: credential.id, slug: credential.slug, title: credential.title } };
  }).catch((err) => {
    if (isUniqueViolation(err)) {
      return { ok: false as const, code: "slug_taken" as const };
    }
    throw err;
  });
}

// ---------------------------------------------------------------------------
// Full lifecycle
// ---------------------------------------------------------------------------

/**
 * Run the whole import: authorize → create job → validate → parse → store privately →
 * create the draft in one transaction → snapshot publish-readiness → finish. Temp
 * extraction is always cleaned up. Returns the job id + terminal status + summary.
 *
 * `forbidden` is returned (not thrown) when the actor is not an admin, so the route/CLI
 * can respond without leaking anything.
 */
export async function runOlxImport(
  actorId: string | null,
  input: RunImportInput,
  overrides: Partial<OlxArchiveLimits> = {},
): Promise<AdminResult<RunImportResult>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const originalFilename = input.filename ?? null;
  const jobId = await createOlxImportJob(actor.value.id, {
    originalFilename,
    compressedBytes: input.bytes?.byteLength ?? 0,
  });

  const rejectAudit = async (action: "olx_import_rejected" | "olx_import_failed", reason: string) => {
    try {
      await recordAuditEvent(actor.value.id, action, "olx_import", null, { job_id: jobId, reason });
    } catch {
      // Best-effort: a rejected/failed job has no content to be atomic with.
    }
  };

  // 1) Validate the archive BEFORE any storage or parsing.
  const validation = validateArchiveBytes(input.bytes, input.filename, input.contentType, overrides);
  if (!validation.ok) {
    const summary = { ...EMPTY_SUMMARY(originalFilename), rejectionReason: validation.message };
    await finishJob(jobId, "rejected", summary, validation.message);
    await rejectAudit("olx_import_rejected", validation.message);
    return { ok: true, value: { jobId, status: "rejected", credentialId: null, summary } };
  }

  // 2) Parse to a plan. A missing/broken course root is a safe rejection — no storage.
  const parsed = parseOlxToPlan(validation.entries);
  if (!parsed.ok) {
    const summary = { ...EMPTY_SUMMARY(originalFilename), rejectionReason: parsed.message };
    await finishJob(jobId, "rejected", summary, parsed.message);
    await rejectAudit("olx_import_rejected", parsed.message);
    return { ok: true, value: { jobId, status: "rejected", credentialId: null, summary } };
  }
  const plan = parsed.plan;

  // 3) Store the ORIGINAL archive privately. A storage failure fails the import safely
  //    (no untraceable content is created).
  let rawArchiveFileId: string;
  try {
    const stored = await storeRawOlxArchive(actor.value.id, jobId, {
      bytes: input.bytes,
      filename: input.filename,
      contentType: input.contentType,
    });
    rawArchiveFileId = stored.fileId;
  } catch (err) {
    const reason =
      err instanceof StorageError
        ? `Private archive storage failed (${err.code}).`
        : "Private archive storage failed.";
    const summary = { ...EMPTY_SUMMARY(originalFilename), rejectionReason: reason };
    await finishJob(jobId, "failed", summary, reason);
    await rejectAudit("olx_import_failed", reason);
    return { ok: true, value: { jobId, status: "failed", credentialId: null, summary } };
  }

  await markJobRunning(jobId, rawArchiveFileId);

  // 4) Materialise the validated entries to a unique temp dir (independent containment
  //    check), then create the draft in ONE transaction. Temp dir is always cleaned up.
  const extraction = await extractToTempDir(validation.entries);
  try {
    const draft = await mapOlxCourseToDraftCredential(
      actor.value.id,
      plan,
      { jobId, rawArchiveFileId, originalFilename, projectId: input.projectId ?? null },
    );
    if (!draft.ok) {
      const reason = "Draft creation failed and was rolled back; no content was created.";
      const summary = {
        ...EMPTY_SUMMARY(originalFilename),
        rawArchiveFileId,
        rawArchiveStored: true,
        counts: plan.counts,
        warnings: plan.warnings.slice(0, 50),
        rejectionReason: reason,
      };
      await finishJob(jobId, "failed", summary, reason);
      await rejectAudit("olx_import_failed", reason);
      return { ok: true, value: { jobId, status: "failed", credentialId: null, summary } };
    }

    // 5) Snapshot publish-readiness (never publishes) and finish succeeded.
    const readinessReport = await getPublishReadinessReport(actor.value.id, draft.value.credentialId);
    const readiness = readinessReport.ok
      ? {
          ok: readinessReport.value.ok,
          errorCount: Object.keys(readinessReport.value.errors).length,
          structureErrorCount: readinessReport.value.structureErrors.length,
          messages: [
            ...Object.values(readinessReport.value.errors),
            ...readinessReport.value.structureErrors.map((e) => e.message),
          ].slice(0, 50),
        }
      : null;

    const summary: OlxImportSummary = {
      originalFilename,
      rawArchiveFileId,
      rawArchiveStored: true,
      outputNodeId: draft.value.credentialId,
      outputSlug: draft.value.slug,
      course: {
        id: plan.courseId,
        org: plan.courseOrg,
        run: plan.courseRunUrlName,
        title: plan.courseTitle,
      },
      counts: plan.counts,
      warnings: plan.warnings.slice(0, 50),
      readiness,
      rejectionReason: null,
    };
    await finishJob(jobId, "succeeded", summary, null);
    return {
      ok: true,
      value: { jobId, status: "succeeded", credentialId: draft.value.credentialId, summary },
    };
  } catch {
    // Any unexpected fault: the transaction already rolled back; record safely.
    const reason = "The import failed due to an internal error; no content was created.";
    const summary = {
      ...EMPTY_SUMMARY(originalFilename),
      rawArchiveFileId,
      rawArchiveStored: true,
      rejectionReason: reason,
    };
    await finishJob(jobId, "failed", summary, reason);
    await rejectAudit("olx_import_failed", reason);
    return { ok: true, value: { jobId, status: "failed", credentialId: null, summary } };
  } finally {
    await extraction.cleanup();
  }
}

// ---------------------------------------------------------------------------
// Review reads
// ---------------------------------------------------------------------------

export interface ImportedUnsupportedUnit {
  id: string;
  title: string;
  blockType: string;
  reason: string;
  sourcePath: string;
}

/** Placeholder (unsupported) units under an imported draft credential, admin-only. */
export async function listImportedUnsupportedUnits(
  actorId: string | null,
  credentialId: string,
): Promise<AdminResult<ImportedUnsupportedUnit[]>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  let rows: Array<{ id: string; title: string; metadata: Record<string, unknown> | null }>;
  try {
    rows = await query(
      `WITH RECURSIVE d(id) AS (
         SELECT $1::uuid
         UNION
         SELECT cl.child_id FROM d JOIN content_links cl ON cl.parent_id = d.id AND cl.relation = 'contains'
       )
       SELECT cn.id, cn.title, cn.metadata
         FROM content_nodes cn
         JOIN d ON d.id = cn.id
        WHERE cn.node_type = 'unit'
          AND cn.deleted_at IS NULL
          AND cn.metadata -> 'import' ->> 'kind' = 'unsupported'
        ORDER BY cn.title`,
      [credentialId],
    );
  } catch {
    return { ok: false, code: "not_found" };
  }

  const out: ImportedUnsupportedUnit[] = rows.map((r) => {
    const imp = ((r.metadata?.import ?? {}) as Record<string, unknown>) ?? {};
    const unsup = (imp.unsupported ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      title: r.title,
      blockType: typeof unsup.blockType === "string" ? unsup.blockType : "unknown",
      reason: typeof unsup.reason === "string" ? unsup.reason : "Unsupported block.",
      sourcePath: typeof unsup.sourcePath === "string" ? unsup.sourcePath : "",
    };
  });
  return { ok: true, value: out };
}

export interface OlxImportReview {
  job: OlxImportJobView;
  structure: CredentialStructure | null;
}

/** Job + (if it produced a draft) the credential's builder structure, admin-only. */
export async function getOlxImportReview(
  actorId: string | null,
  jobId: string,
): Promise<AdminResult<OlxImportReview>> {
  const actor = await requireAdminActor(actorId);
  if (!actor.ok) return actor;

  const job = await getOlxImportJob(jobId);
  if (!job) return { ok: false, code: "not_found" };

  let structure: CredentialStructure | null = null;
  const nodeId = job.summary?.outputNodeId ?? null;
  if (nodeId) {
    const result = await listCredentialStructure(actor.value.id, nodeId);
    if (result.ok) structure = result.value;
  }
  return { ok: true, value: { job, structure } };
}
