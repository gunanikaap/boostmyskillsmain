import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getOlxExportJob } from "@/lib/olx/export/jobs";
import { AdminBreadcrumb } from "@/components/admin/AdminUi";

export const dynamic = "force-dynamic";

function kb(bytes: number | null): string {
  if (bytes === null) return "—";
  return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}

export default async function OlxExportJobPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  await requireAdmin();
  const { jobId } = await params;

  const job = await getOlxExportJob(jobId);
  if (!job) notFound();

  const s = job.summary;
  const counts = s?.counts ?? null;

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin", label: "Dashboard" },
          { href: "/admin/exports", label: "OLX Exports" },
          { label: s?.credentialTitle ?? "Export" },
        ]}
      />
      <header className="admin-header">
        <h1>{s?.credentialTitle ?? "OLX export"}</h1>
        <p className="admin-user">
          <span className={`olx-status olx-status-${job.status}`}>{job.status}</span>{" "}
          {s?.credentialCode ? <span className="admin-mono">{s.credentialCode}</span> : null}{" "}
          {s?.courseKey ? (
            <>
              · course key <span className="admin-mono">{s.courseKey}</span>
            </>
          ) : null}
        </p>
      </header>

      {job.status === "failed" && (
        <div className="admin-alert admin-alert-err">
          <p>This export failed. Nothing was stored.</p>
          {(s?.failureReason ?? job.errorMessage) && <p>{s?.failureReason ?? job.errorMessage}</p>}
        </div>
      )}

      {job.status === "succeeded" && (
        <div className="admin-detail">
          <div className="admin-detail-main">
            <section className="admin-panel">
              <h2>Contents</h2>
              <div className="olx-summary-grid">
                <div className="olx-metric">
                  <b>{counts?.sections ?? 0}</b>
                  <span>Sections</span>
                </div>
                <div className="olx-metric">
                  <b>{counts?.subsections ?? 0}</b>
                  <span>Subsections</span>
                </div>
                <div className="olx-metric">
                  <b>{counts?.units ?? 0}</b>
                  <span>Units</span>
                </div>
                <div className="olx-metric">
                  <b>{counts?.readingUnits ?? 0}</b>
                  <span>Reading</span>
                </div>
                <div className="olx-metric">
                  <b>{counts?.videoUnits ?? 0}</b>
                  <span>Video</span>
                </div>
                <div className="olx-metric">
                  <b>{counts?.mcqUnits ?? 0}</b>
                  <span>MCQ</span>
                </div>
                <div className="olx-metric">
                  <b>{counts?.placeholderUnits ?? 0}</b>
                  <span>Placeholders</span>
                </div>
                <div className="olx-metric">
                  <b>{counts?.files ?? 0}</b>
                  <span>Files in archive</span>
                </div>
              </div>
            </section>

            {s && s.warnings.length > 0 && (
              <section className="admin-panel">
                <h2>Warnings ({s.warnings.length})</h2>
                <p className="admin-hint">
                  These units could not be exported faithfully and were written as inert
                  placeholders. Nothing was dropped silently — but the archive does not carry
                  what is listed here.
                </p>
                {s.warnings.map((w) => (
                  <div className="olx-warn" key={`${w.unitSlug}-${w.kind}`}>
                    <strong>{w.unitTitle}</strong> <span className="admin-mono">{w.kind}</span>
                    <br />
                    {w.message}
                  </div>
                ))}
              </section>
            )}
          </div>

          <aside className="admin-side">
            <section className="admin-panel">
              <h2>Archive</h2>
              <dl className="admin-dl">
                <dt>File</dt>
                <dd className="admin-mono">{s?.archiveFilename ?? "—"}</dd>
                <dt>Size</dt>
                <dd>{kb(s?.archiveBytes ?? null)}</dd>
                <dt>State</dt>
                <dd>
                  {s?.publicationStatus}
                  {s?.visibility ? ` / ${s.visibility}` : ""}
                </dd>
              </dl>
              <p className="admin-actions">
                {s?.archiveFileId ? (
                  <a className="admin-btn admin-btn-primary" href={`/admin/exports/${job.id}/download`}>
                    Download archive
                  </a>
                ) : (
                  <span className="admin-hint">No archive was stored.</span>
                )}
              </p>
              <p className="admin-hint">
                Private — this link is admin-only and the archive has no public URL.
              </p>
            </section>

            <section className="admin-panel">
              <h2>Self-check</h2>
              {s?.selfCheck ? (
                <p className="admin-alert admin-alert-ok">
                  Re-validated through this platform&rsquo;s own OLX import gate before it was
                  stored: archive accepted, parsed back successfully.
                </p>
              ) : (
                <p className="admin-hint">Not recorded.</p>
              )}
            </section>

            <section className="admin-panel">
              <h2>Checksum</h2>
              <p className="admin-mono olx-checksum">{s?.archiveSha256 ?? "—"}</p>
              <p className="admin-hint">SHA-256 of the archive, as stored.</p>
            </section>
          </aside>
        </div>
      )}

      <section className="admin-panel">
        <h2>Job</h2>
        <dl className="admin-dl">
          <dt>Job id</dt>
          <dd className="admin-mono">{job.id}</dd>
          <dt>Created</dt>
          <dd>{new Date(job.createdAt).toLocaleString()}</dd>
          <dt>Finished</dt>
          <dd>{job.finishedAt ? new Date(job.finishedAt).toLocaleString() : "—"}</dd>
        </dl>
      </section>

      <p className="admin-actions">
        {s?.credentialId ? (
          <Link className="admin-btn" href={`/admin/credentials/${s.credentialId}`}>
            Open Micro Credential
          </Link>
        ) : null}
        {s?.credentialId ? (
          <Link className="admin-btn" href={`/admin/exports/new?credentialId=${s.credentialId}`}>
            Export again
          </Link>
        ) : null}
      </p>

      <p className="admin-foot">
        <Link href="/admin/exports">← OLX Exports</Link>
      </p>
    </main>
  );
}
