import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminCredentials } from "@/lib/admin/content/credentials";
import { AdminAlert, AdminBreadcrumb } from "@/components/admin/AdminUi";
import { runOlxExportAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewOlxExportPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; credentialId?: string }>;
}) {
  const admin = await requireAdmin();
  const { err, credentialId } = await searchParams;

  const result = await listAdminCredentials(admin.id);
  const credentials = result.ok ? result.value : [];

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin", label: "Dashboard" },
          { href: "/admin/exports", label: "OLX Exports" },
          { label: "New" },
        ]}
      />
      <header className="admin-header">
        <h1>New OLX export</h1>
        <p className="admin-user">
          Build an Open edX OLX archive from one Micro Credential.
        </p>
      </header>

      <AdminAlert err={err} />

      {credentials.length === 0 ? (
        <p className="admin-empty">
          No Micro Credentials exist yet.{" "}
          <Link href="/admin/credentials/new">Create one</Link>.
        </p>
      ) : (
        <form action={runOlxExportAction} className="admin-form">
          <label>
            <span>Micro Credential *</span>
            <select name="credentialId" required defaultValue={credentialId ?? ""}>
              <option value="" disabled>
                Select a Micro Credential
              </option>
              {credentials.map((c) => {
                // The publication state is on the label because it changes what the export
                // MEANS, and it is the one thing an admin cannot infer from the title.
                const state =
                  c.publication_status !== "published"
                    ? c.publication_status
                    : c.visibility === "visible"
                      ? "published"
                      : "hidden";
                return (
                  <option key={c.id} value={c.id}>
                    {c.title}
                    {c.code ? ` (${c.code})` : ""} — {state}
                  </option>
                );
              })}
            </select>
          </label>

          <p className="admin-hint">
            The archive is stored privately and is only downloadable from this console. Nothing
            about the Micro Credential is changed by exporting it: this reads content, and does
            not publish, hide or modify anything.
          </p>

          <div className="admin-form-actions">
            <button type="submit" className="admin-btn admin-btn-primary">
              Run export
            </button>
            <Link className="admin-btn" href="/admin/exports">
              Cancel
            </Link>
          </div>
        </form>
      )}

      <section className="admin-panel">
        <h2>What gets exported</h2>
        <ul className="admin-list">
          <li>
            <strong>Sections and Subsections</strong> become OLX chapters and sequentials, in the
            order set in the Builder.
          </li>
          <li>
            <strong>Reading, Video and MCQ units</strong> become html, video and problem blocks.
          </li>
          <li>
            <strong>PDF units are not supported by the OLX export</strong> and are written as inert
            placeholders. Each one is reported as a warning on the job — nothing is dropped
            silently, but the PDF itself is not in the archive.
          </li>
          <li>
            <strong>No learner data</strong> — no enrolments, progress, attempts or certificates —
            and no internal ids are ever written into an archive.
          </li>
        </ul>
        <p className="admin-hint">
          Every archive is re-validated through this platform&rsquo;s own OLX import gate before it
          is stored. An export the importer would reject fails loudly instead of being handed to
          you.
        </p>
      </section>

      <p className="admin-foot">
        <Link href="/admin/exports">← OLX Exports</Link>
      </p>
    </main>
  );
}
