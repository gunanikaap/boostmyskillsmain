import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listOlxImportJobs } from "@/lib/olx/import/jobs";
import { AdminBreadcrumb } from "@/components/admin/AdminUi";

export const dynamic = "force-dynamic";

function StatusPill({ status }: { status: string }) {
  return <span className={`olx-status olx-status-${status}`}>{status}</span>;
}

export default async function AdminImportsPage() {
  const admin = await requireAdmin();
  const jobs = await listOlxImportJobs(50);
  void admin;

  return (
    <main className="admin-main">
      <AdminBreadcrumb items={[{ href: "/admin", label: "Dashboard" }, { label: "OLX Imports" }]} />
      <header className="admin-header">
        <h1>OLX Imports</h1>
        <p className="admin-user">{jobs.length} import job(s).</p>
      </header>

      <p className="admin-actions">
        <Link className="admin-btn admin-btn-primary" href="/admin/imports/new">
          New OLX import
        </Link>
      </p>

      <div className="olx-note">
        Importing an Open edX OLX archive creates a <strong>draft</strong> Micro Credential. It is
        never published automatically and stays invisible to learners until you publish it through
        the standard flow.
      </div>

      {jobs.length === 0 ? (
        <p className="admin-empty">No imports yet.</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Created</th>
              <th>File</th>
              <th>Status</th>
              <th>Course</th>
              <th>Units</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id}>
                <td className="admin-mono">{new Date(job.createdAt).toLocaleString()}</td>
                <td>{job.originalFilename ?? "—"}</td>
                <td>
                  <StatusPill status={job.status} />
                </td>
                <td>{job.summary?.course?.title ?? "—"}</td>
                <td>{job.summary?.counts?.units ?? "—"}</td>
                <td>
                  <Link href={`/admin/imports/${job.id}`}>View</Link>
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
