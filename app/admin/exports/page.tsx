import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listOlxExportJobs } from "@/lib/olx/export/jobs";
import { AdminAlert, AdminBreadcrumb } from "@/components/admin/AdminUi";

export const dynamic = "force-dynamic";

function StatusPill({ status }: { status: string }) {
  return <span className={`olx-status olx-status-${status}`}>{status}</span>;
}

export default async function AdminExportsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await requireAdmin();
  const { ok, err } = await searchParams;
  const jobs = await listOlxExportJobs(50);

  return (
    <main className="admin-main">
      <AdminBreadcrumb items={[{ href: "/admin", label: "Dashboard" }, { label: "OLX Exports" }]} />
      <header className="admin-header">
        <h1>OLX Exports</h1>
        <p className="admin-user">{jobs.length} export job(s).</p>
      </header>

      <AdminAlert ok={ok} err={err} />

      <p className="admin-actions">
        <Link className="admin-btn admin-btn-primary" href="/admin/exports/new">
          New OLX export
        </Link>
      </p>

      <div className="olx-note">
        Exporting builds an Open edX OLX archive from a Micro Credential and stores it{" "}
        <strong>privately</strong>. It is never published, and the archive is only reachable
        from this console. Draft Micro Credentials may be exported.
      </div>

      {jobs.length === 0 ? (
        <p className="admin-empty">
          No exports yet. <Link href="/admin/exports/new">Export a Micro Credential</Link>.
        </p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Created</th>
              <th>Micro Credential</th>
              <th>Status</th>
              <th>Units</th>
              <th>Warnings</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id}>
                <td className="admin-mono">{new Date(job.createdAt).toLocaleString()}</td>
                <td>{job.summary?.credentialTitle ?? "—"}</td>
                <td>
                  <StatusPill status={job.status} />
                </td>
                <td>{job.summary?.counts?.units ?? "—"}</td>
                <td>
                  {job.summary && job.summary.warnings.length > 0 ? (
                    <span className="olx-warn-count">{job.summary.warnings.length}</span>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <span className="admin-row-actions">
                    <Link className="admin-btn admin-btn-small" href={`/admin/exports/${job.id}`}>
                      View
                    </Link>
                    {job.status === "succeeded" && job.summary?.archiveFileId ? (
                      <a
                        className="admin-btn admin-btn-small"
                        href={`/admin/exports/${job.id}/download`}
                      >
                        Download
                      </a>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p className="admin-foot">
        <Link href="/admin">← Dashboard</Link>
      </p>
    </main>
  );
}
