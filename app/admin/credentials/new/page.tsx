import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminProjects } from "@/lib/admin/content/projects";
import { AdminAlert, AdminBreadcrumb } from "@/components/admin/AdminUi";
import { createCredentialAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewCredentialPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; fields?: string }>;
}) {
  const admin = await requireAdmin();
  const { err, fields } = await searchParams;

  const projectsResult = await listAdminProjects(admin.id);
  const projects = projectsResult.ok ? projectsResult.value : [];

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/content", label: "Content" },
          { href: "/admin/credentials", label: "Micro Credentials" },
          { label: "New" },
        ]}
      />
      <header className="admin-header">
        <h1>New Micro Credential</h1>
        <p className="admin-user">
          Created as a <strong>draft</strong> — learners cannot see it until you publish it.
          Upload a banner after saving.
        </p>
      </header>

      <AdminAlert err={err} fields={fields} />

      {projects.length === 0 ? (
        <p className="admin-empty">
          No Projects exist yet. <Link href="/admin/projects/new">Create a Project</Link> first —
          every Micro Credential belongs to one.
        </p>
      ) : (
        <form action={createCredentialAction} className="admin-form">
          <label>
            <span>Project *</span>
            <select name="projectId" required defaultValue="">
              <option value="" disabled>
                Select a Project
              </option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </select>
          </label>
          <p className="admin-hint">
            Missing a Project? <Link href="/admin/projects/new">Create one</Link>.
          </p>

          <label>
            <span>Name *</span>
            <input name="title" required maxLength={200} />
          </label>
          <label>
            <span>Number * (e.g. MC01)</span>
            <input name="code" required maxLength={32} placeholder="MC01" />
          </label>
          <label>
            <span>Organisation *</span>
            <input name="organisation" required maxLength={200} />
          </label>
          <label>
            <span>Author *</span>
            <input name="author" required maxLength={200} />
          </label>
          <label>
            <span>About / context *</span>
            <textarea name="summary" rows={6} required maxLength={5000} />
          </label>
          <label>
            <span>Slug</span>
            <input name="slug" maxLength={120} placeholder="Auto-generated from the name" />
          </label>

          <div className="admin-actions">
            <button type="submit" className="admin-btn admin-btn-primary">
              Save as draft
            </button>
            <Link className="admin-btn" href="/admin/credentials">
              Cancel
            </Link>
          </div>
        </form>
      )}
    </main>
  );
}
