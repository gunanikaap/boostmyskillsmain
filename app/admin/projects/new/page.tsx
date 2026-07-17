import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { AdminAlert, AdminBreadcrumb } from "@/components/admin/AdminUi";
import { createProjectAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewProjectPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; fields?: string }>;
}) {
  await requireAdmin();
  const { err, fields } = await searchParams;

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/content", label: "Content" },
          { href: "/admin/projects", label: "Projects" },
          { label: "New" },
        ]}
      />
      <header className="admin-header">
        <h1>New Project</h1>
        <p className="admin-user">Created as a draft. Publish it when it is ready.</p>
      </header>

      <AdminAlert err={err} fields={fields} />

      <form action={createProjectAction} className="admin-form">
        <label>
          <span>Name *</span>
          <input name="title" required maxLength={200} />
        </label>
        <label>
          <span>Slug</span>
          <input name="slug" maxLength={120} placeholder="Auto-generated from the name" />
        </label>
        {/* No Organisation field: a Project is the umbrella (RES4CITY, SHERLOCK...), and the
            delivering organisation belongs to the Micro Credential / Micro Programme under
            it — which is where it is required at publish time. The column was never shown
            anywhere for a Project, so it only ever collected a value nobody read. */}
        <label>
          <span>Description</span>
          <textarea name="summary" rows={4} maxLength={5000} />
        </label>

        <div className="admin-actions">
          <button type="submit" className="admin-btn admin-btn-primary">
            Create Project
          </button>
          <Link className="admin-btn" href="/admin/projects">
            Cancel
          </Link>
        </div>
      </form>
    </main>
  );
}
