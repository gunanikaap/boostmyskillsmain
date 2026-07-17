import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminProjects } from "@/lib/admin/content/projects";
import { AdminBreadcrumb, StatusBadge } from "@/components/admin/AdminUi";

export const dynamic = "force-dynamic";

export default async function AdminProjectsPage() {
  const admin = await requireAdmin();
  const result = await listAdminProjects(admin.id);
  const projects = result.ok ? result.value : [];

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[{ href: "/admin/content", label: "Content" }, { label: "Projects" }]}
      />
      <header className="admin-header">
        <h1>Projects</h1>
        <p className="admin-user">{projects.length} project(s).</p>
      </header>

      <p className="admin-actions">
        <Link className="admin-btn admin-btn-primary" href="/admin/projects/new">
          New Project
        </Link>
      </p>

      {projects.length === 0 ? (
        <p className="admin-empty">No projects yet.</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Slug</th>
              <th>Micro Credentials</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {projects.map((project) => (
              <tr key={project.id}>
                <td>{project.title}</td>
                <td className="admin-mono">{project.slug}</td>
                <td>{project.credentialCount}</td>
                <td>
                  <StatusBadge
                    status={project.publication_status}
                    visibility={project.visibility}
                  />
                </td>
                <td>
                  <span className="admin-row-actions">
                    <Link className="admin-btn admin-btn-small" href={`/admin/projects/${project.id}`}>
                      Edit
                    </Link>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p className="admin-foot">
        <Link href="/admin/content">← Content</Link>
      </p>
    </main>
  );
}
