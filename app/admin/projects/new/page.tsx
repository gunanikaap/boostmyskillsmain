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
        <label>
          <span>Organisation</span>
          <input name="organisation" maxLength={200} />
        </label>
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
