// Day 8 OLX import — admin_jobs data access (job_type = 'olx_import').
//
// NO NEW TABLE and NO NEW COLUMN. The existing Day 1 `admin_jobs` table already has
// exactly the shape an import job needs: job_type, status, requested_by, payload
// (jsonb), result (jsonb), error_message, created_at, started_at, finished_at. The
// import summary + output node id + raw archive file id all live in `result` (per the
// brief's "extend via existing JSON fields" rule); nothing Open-edX-specific is added.
//
// All SQL is parameterised; every function takes the optional trailing `db: Queryable`
// so a caller can run it inside a transaction (the house pattern).

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import type { OlxImportStatus, OlxImportSummary } from "./types";

export const OLX_IMPORT_JOB_TYPE = "olx_import";

export interface OlxImportJobView {
  id: string;
  status: OlxImportStatus;
  requestedBy: string | null;
  originalFilename: string | null;
  summary: OlxImportSummary | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

interface JobRow {
  id: string;
  status: string;
  requested_by: string | null;
  payload: { original_filename?: string | null } | null;
  result: OlxImportSummary | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

function mapRow(row: JobRow): OlxImportJobView {
  return {
    id: row.id,
    status: (row.status as OlxImportStatus) ?? "validating",
    requestedBy: row.requested_by,
    originalFilename: row.payload?.original_filename ?? row.result?.originalFilename ?? null,
    summary: row.result && Object.keys(row.result).length > 0 ? row.result : null,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

/** Create an import job in the initial `validating` state and return its id. */
export async function createOlxImportJob(
  requestedBy: string,
  input: { originalFilename: string | null; compressedBytes: number },
  db: Queryable = { query },
): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO admin_jobs (job_type, status, requested_by, payload)
     VALUES ($1, 'validating', $2, $3::jsonb)
     RETURNING id`,
    [
      OLX_IMPORT_JOB_TYPE,
      requestedBy,
      JSON.stringify({
        original_filename: input.originalFilename,
        compressed_bytes: input.compressedBytes,
      }),
    ],
  );
  return rows[0].id;
}

/** Move a job to `running` and stamp started_at, recording the stored raw archive file id. */
export async function markJobRunning(
  jobId: string,
  rawArchiveFileId: string | null,
  db: Queryable = { query },
): Promise<void> {
  await db.query(
    `UPDATE admin_jobs
        SET status = 'running',
            started_at = COALESCE(started_at, now()),
            result = COALESCE(result, '{}'::jsonb) || $2::jsonb
      WHERE id = $1 AND job_type = $3`,
    [jobId, JSON.stringify({ rawArchiveFileId, rawArchiveStored: rawArchiveFileId != null }), OLX_IMPORT_JOB_TYPE],
  );
}

/** Terminal state writer: succeeded / rejected / failed with the full safe summary. */
export async function finishJob(
  jobId: string,
  status: Extract<OlxImportStatus, "succeeded" | "rejected" | "failed">,
  summary: OlxImportSummary,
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
    [jobId, status, JSON.stringify(summary), errorMessage, OLX_IMPORT_JOB_TYPE],
  );
}

export async function getOlxImportJob(
  jobId: string,
  db: Queryable = { query },
): Promise<OlxImportJobView | null> {
  let rows: JobRow[];
  try {
    rows = await db.query<JobRow>(
      `SELECT id, status, requested_by, payload, result, error_message,
              created_at, started_at, finished_at
         FROM admin_jobs
        WHERE id = $1 AND job_type = $2
        LIMIT 1`,
      [jobId, OLX_IMPORT_JOB_TYPE],
    );
  } catch {
    return null; // malformed uuid → not found
  }
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function listOlxImportJobs(
  limit = 50,
  db: Queryable = { query },
): Promise<OlxImportJobView[]> {
  const rows = await db.query<JobRow>(
    `SELECT id, status, requested_by, payload, result, error_message,
            created_at, started_at, finished_at
       FROM admin_jobs
      WHERE job_type = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [OLX_IMPORT_JOB_TYPE, Math.max(1, Math.min(200, Math.floor(limit)))],
  );
  return rows.map(mapRow);
}
