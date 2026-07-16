import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getOlxImportReview, listImportedUnsupportedUnits } from "@/lib/olx/import/importService";
import { AdminBreadcrumb, StatusBadge } from "@/components/admin/AdminUi";

export const dynamic = "force-dynamic";

export default async function OlxImportReviewPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const admin = await requireAdmin();
  const { jobId } = await params;

  const result = await getOlxImportReview(admin.id, jobId);
  if (!result.ok) notFound();
  const { job, structure } = result.value;
  const s = job.summary;

  const unsupportedResult = structure
    ? await listImportedUnsupportedUnits(admin.id, structure.credentialId)
    : null;
  const unsupported = unsupportedResult?.ok ? unsupportedResult.value : [];

  const totalUnits =
    structure?.sections.reduce(
      (n, sec) => n + sec.subsections.reduce((m, sub) => m + sub.units.length, 0),
      0,
    ) ?? 0;

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/imports", label: "OLX Imports" },
          { href: `/admin/imports/${job.id}`, label: "Import job" },
          { label: "Review" },
        ]}
      />
      <header className="admin-header">
        <h1>Review import</h1>
        <p className="admin-user">
          {structure ? (
            <>
              {structure.credentialTitle} &middot;{" "}
              <StatusBadge
                status={structure.publication_status}
                visibility={structure.visibility}
              />
            </>
          ) : (
            "No draft was produced by this job."
          )}
        </p>
      </header>

      <div className="olx-note">
        <strong>Import never publishes automatically.</strong> This draft is invisible and
        inaccessible to learners until an administrator publishes it through the standard flow —
        and only if it passes publish-readiness.
      </div>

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
          </dl>
        </section>
      )}

      {structure && (
        <section className="admin-panel">
          <h2>Parsed hierarchy ({structure.sections.length} sections, {totalUnits} units)</h2>
          <ul>
            {structure.sections.map((sec) => (
              <li key={sec.id}>
                <strong>{sec.title}</strong>
                <ul>
                  {sec.subsections.map((sub) => (
                    <li key={sub.id}>
                      {sub.title}{" "}
                      <span className="admin-hint">
                        ({sub.units.length} unit{sub.units.length === 1 ? "" : "s"})
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="admin-panel">
        <h2>Unsupported blocks ({unsupported.length})</h2>
        {unsupported.length === 0 ? (
          <p className="admin-hint">No unsupported blocks — everything mapped to a supported unit.</p>
        ) : (
          <ul>
            {unsupported.map((u) => (
              <li key={u.id}>
                <strong>{u.title}</strong> — <code>{u.blockType}</code>: {u.reason}
              </li>
            ))}
          </ul>
        )}
        <p className="admin-hint">
          Unsupported blocks are preserved as inert placeholder units (never dropped). The original
          archive remains the private recovery source.
        </p>
      </section>

      {s && (s.warnings.length > 0 || (s.readiness && !s.readiness.ok)) && (
        <section className="admin-panel">
          <h2>Warnings &amp; unresolved assets</h2>
          {s.warnings.map((w, i) => (
            <p key={i} className="olx-warn">
              {w}
            </p>
          ))}
          {s.readiness && !s.readiness.ok && (
            <>
              <h3>Publish-readiness blockers</h3>
              <ul>
                {s.readiness.messages.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {structure && (
        <div className="admin-actions">
          <Link className="admin-btn" href={`/admin/credentials/${structure.credentialId}`}>
            Edit draft (Day 6)
          </Link>
          <Link
            className="admin-btn"
            href={`/admin/credentials/${structure.credentialId}/builder`}
          >
            Open in builder
          </Link>
        </div>
      )}

      <p className="admin-foot">
        <Link href={`/admin/imports/${job.id}`}>← Import job</Link>
      </p>
    </main>
  );
}
