// Day 9 — OLX export admin_jobs data access (job_type = 'olx_export').
//
// NO NEW TABLE and NO NEW COLUMN — exactly like Day 8's import jobs. The Day 1 `admin_jobs`
// table already carries job_type, status, requested_by, payload/result (jsonb),
// error_message and the three timestamps. The export summary lives in `result`.
//
// A DISTINCT job_type keeps export jobs from ever being read by the Day 8 import job
// queries (which all filter on job_type = 'olx_import'), so the Day 8 admin screens are
// unaffected by Day 9 rows.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import type { OlxExportStatus, OlxExportSummary } from "./types";

export const OLX_EXPORT_JOB_TYPE = "olx_export";

export interface OlxExportJobView {
  id: string;
  status: OlxExportStatus;
  requestedBy: string | null;
  summary: OlxExportSummary | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

interface JobRow {
  id: string;
  status: string;
  requested_by: string | null;
  result: OlxExportSummary | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

function mapRow(row: JobRow): OlxExportJobView {
  return {
    id: row.id,
    status: (row.status as OlxExportStatus) ?? "running",
    requestedBy: row.requested_by,
    summary: row.result && Object.keys(row.result).length > 0 ? row.result : null,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

/** Create an export job in `running` and return its id. */
export async function createOlxExportJob(
  requestedBy: string,
  input: { credentialId: string; credentialSlug: string },
  db: Queryable = { query },
): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO admin_jobs (job_type, status, requested_by, payload, started_at)
     VALUES ($1, 'running', $2, $3::jsonb, now())
     RETURNING id`,
    [
      OLX_EXPORT_JOB_TYPE,
      requestedBy,
      JSON.stringify({ credential_id: input.credentialId, credential_slug: input.credentialSlug }),
    ],
  );
  return rows[0].id;
}

/** Terminal state writer: succeeded / failed with the full safe summary. */
export async function finishOlxExportJob(
  jobId: string,
  status: Extract<OlxExportStatus, "succeeded" | "failed">,
  summary: OlxExportSummary,
  errorMessage: string | null,
  db: Queryable = { query },
): Promise<void> {
  await db.query(
    `UPDATE admin_jobs
        SET status = $2,
            result = COALESCE(result, '{}'::jsonb) || $3::jsonb,
            error_message = $4,
            started_at = COALESCE(started_at, now()),
            finished_at = now()
      WHERE id = $1 AND job_type = $5`,
    [jobId, status, JSON.stringify(summary), errorMessage, OLX_EXPORT_JOB_TYPE],
  );
}

export async function getOlxExportJob(
  jobId: string,
  db: Queryable = { query },
): Promise<OlxExportJobView | null> {
  let rows: JobRow[];
  try {
    rows = await db.query<JobRow>(
      `SELECT id, status, requested_by, result, error_message, created_at, started_at, finished_at
         FROM admin_jobs
        WHERE id = $1 AND job_type = $2
        LIMIT 1`,
      [jobId, OLX_EXPORT_JOB_TYPE],
    );
  } catch {
    return null; // malformed uuid -> not found
  }
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function listOlxExportJobs(
  limit = 50,
  db: Queryable = { query },
): Promise<OlxExportJobView[]> {
  const rows = await db.query<JobRow>(
    `SELECT id, status, requested_by, result, error_message, created_at, started_at, finished_at
       FROM admin_jobs
      WHERE job_type = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [OLX_EXPORT_JOB_TYPE, Math.max(1, Math.min(200, Math.floor(limit)))],
  );
  return rows.map(mapRow);
}
