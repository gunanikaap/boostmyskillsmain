import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getOlxImportJob } from "@/lib/olx/import/jobs";
import { AdminBreadcrumb } from "@/components/admin/AdminUi";

export const dynamic = "force-dynamic";

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="olx-metric">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

export default async function OlxImportJobPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const admin = await requireAdmin();
  const { jobId } = await params;
  void admin;

  const job = await getOlxImportJob(jobId);
  if (!job) notFound();

  const s = job.summary;
  const counts = s?.counts ?? null;
  const nodeId = s?.outputNodeId ?? null;
  const isTerminalBad = job.status === "rejected" || job.status === "failed";

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[{ href: "/admin/imports", label: "OLX Imports" }, { label: "Import job" }]}
      />
      <header className="admin-header">
        <h1>Import job</h1>
        <p className="admin-user">
          <span className={`olx-status olx-status-${job.status}`}>{job.status}</span>{" "}
          &middot; {job.originalFilename ?? "—"} &middot;{" "}
          {new Date(job.createdAt).toLocaleString()}
        </p>
      </header>

      {isTerminalBad && (
        <div className="admin-alert admin-alert-err">
          <p>
            <strong>Import {job.status}.</strong> {s?.rejectionReason ?? job.errorMessage ?? ""}
          </p>
          <p>No content was created and no learner-visible data exists for this job.</p>
        </div>
      )}

      {job.status === "succeeded" && (
        <div className="olx-note">
          A <strong>draft</strong> Micro Credential was created. It is <strong>not published</strong>{" "}
          and is invisible to learners until you publish it through the standard flow.
        </div>
      )}

      {s?.course && (
        <section className="admin-panel">
          <h2>Source course</h2>
          <dl className="admin-dl">
            <dt>Title</dt>
            <dd>{s.course.title ?? "—"}</dd>
            <dt>Course id</dt>
            <dd className="admin-mono">{s.course.id ?? "—"}</dd>
            <dt>Organisation</dt>
            <dd>{s.course.org ?? "—"}</dd>
            <dt>Run</dt>
            <dd className="admin-mono">{s.course.run ?? "—"}</dd>
          </dl>
        </section>
      )}

      {counts && (
        <section className="admin-panel">
          <h2>Import summary</h2>
          <div className="olx-summary-grid">
            <Metric label="Sections" value={counts.sections} />
            <Metric label="Subsections" value={counts.subsections} />
            <Metric label="Units (total)" value={counts.units} />
            <Metric label="Reading" value={counts.readingUnits} />
            <Metric label="Video" value={counts.videoUnits} />
            <Metric label="MCQ" value={counts.mcqUnits} />
            <Metric label="Unsupported" value={counts.unsupportedUnits} />
            <Metric label="/static refs" value={counts.staticReferences} />
            <Metric label="PDF refs" value={counts.pdfReferences} />
            <Metric label="Warnings" value={counts.warnings} />
          </div>
        </section>
      )}

      {s?.readiness && (
        <section className="admin-panel">
          <h2>Publish readiness</h2>
          <p>
            {s.readiness.ok
              ? "Ready to publish. Publishing is still a manual step."
              : `Not yet publishable — ${s.readiness.errorCount + s.readiness.structureErrorCount} item(s) to fix before publishing.`}
          </p>
          {s.readiness.messages.length > 0 && (
            <ul>
              {s.readiness.messages.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="admin-panel">
        <h2>Raw archive</h2>
        <p>
          {s?.rawArchiveStored
            ? "The original archive is preserved privately (no public URL, server-controlled key)."
            : "No archive was stored for this job."}
        </p>
        {s?.originalFilename && (
          <p className="admin-hint">Original filename: {s.originalFilename}</p>
        )}
      </section>

      {job.status === "succeeded" && nodeId && (
        <div className="admin-actions">
          <Link className="admin-btn admin-btn-primary" href={`/admin/imports/${job.id}/review`}>
            Review import
          </Link>
          <Link className="admin-btn" href={`/admin/credentials/${nodeId}`}>
            Edit draft (Day 6)
          </Link>
          <Link className="admin-btn" href={`/admin/credentials/${nodeId}/builder`}>
            Open in builder
          </Link>
        </div>
      )}

      <p className="admin-foot">
        <Link href="/admin/imports">← All imports</Link>
      </p>
    </main>
  );
}
