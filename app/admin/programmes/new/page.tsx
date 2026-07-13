import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminCredentials } from "@/lib/admin/content/credentials";
import { AdminAlert, AdminBreadcrumb, StatusBadge } from "@/components/admin/AdminUi";
import { createProgrammeAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewProgrammePage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; fields?: string }>;
}) {
  const admin = await requireAdmin();
  const { err, fields } = await searchParams;

  const credentialsResult = await listAdminCredentials(admin.id);
  const credentials = credentialsResult.ok ? credentialsResult.value : [];

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/content", label: "Content" },
          { href: "/admin/programmes", label: "Micro Programmes" },
          { label: "New" },
        ]}
      />
      <header className="admin-header">
        <h1>New Micro Programme</h1>
        <p className="admin-user">
          Created as a <strong>draft</strong>. Publishing a programme does <strong>not</strong>{" "}
          publish its Micro Credentials — learners only ever register into credentials that are
          themselves published and visible.
        </p>
      </header>

      <AdminAlert err={err} fields={fields} />

      <form action={createProgrammeAction} className="admin-form">
        <label>
          <span>Name *</span>
          <input name="title" required maxLength={200} />
        </label>
        <label>
          <span>Number</span>
          <input name="code" maxLength={32} placeholder="MP01" />
        </label>
        <label>
          <span>Organisation *</span>
          <input name="organisation" required maxLength={200} />
        </label>
        <label>
          <span>About / context *</span>
          <textarea name="summary" rows={6} required maxLength={5000} />
        </label>
        <label>
          <span>Slug</span>
          <input name="slug" maxLength={120} placeholder="Auto-generated from the name" />
        </label>

        <fieldset className="admin-fieldset">
          <legend>Linked Micro Credentials</legend>
          {credentials.length === 0 ? (
            <p className="admin-empty">
              No Micro Credentials exist yet.{" "}
              <Link href="/admin/credentials/new">Create one</Link>.
            </p>
          ) : (
            <ul className="admin-checklist">
              {credentials.map((credential) => (
                <li key={credential.id}>
                  <label className="admin-check">
                    <input type="checkbox" name="credentialIds" value={credential.id} />
                    <span>
                      {credential.title}{" "}
                      <span className="admin-mono">{credential.code ?? "—"}</span>{" "}
                      <StatusBadge
                        status={credential.publication_status}
                        visibility={credential.visibility}
                      />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="admin-hint">
            Selected credentials are stored in the order shown. At least one is required before the
            programme can be published.
          </p>
        </fieldset>

        <div className="admin-actions">
          <button type="submit" className="admin-btn admin-btn-primary">
            Save as draft
          </button>
          <Link className="admin-btn" href="/admin/programmes">
            Cancel
          </Link>
        </div>
      </form>
    </main>
  );
}
