import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminProjects } from "@/lib/admin/content/projects";
import { listAdminCredentials } from "@/lib/admin/content/credentials";
import { listAdminProgrammes } from "@/lib/admin/content/programmes";

export const dynamic = "force-dynamic";

/** Content hub — the entry point the /admin dashboard's "Content" card links to. */
export default async function AdminContentPage() {
  const admin = await requireAdmin();

  const [projects, credentials, programmes] = await Promise.all([
    listAdminProjects(admin.id),
    listAdminCredentials(admin.id),
    listAdminProgrammes(admin.id),
  ]);

  const counts = {
    projects: projects.ok ? projects.value.length : 0,
    credentials: credentials.ok ? credentials.value.length : 0,
    programmes: programmes.ok ? programmes.value.length : 0,
  };
  const drafts = {
    credentials: credentials.ok
      ? credentials.value.filter((c) => c.publication_status === "draft").length
      : 0,
    programmes: programmes.ok
      ? programmes.value.filter((p) => p.publication_status === "draft").length
      : 0,
  };

  return (
    <main className="admin-main">
      <header className="admin-header">
        <p className="admin-eyebrow">Content</p>
        <h1>Content management</h1>
        <p className="admin-user">Create, edit, publish and hide the business objects.</p>
      </header>

      <section className="admin-grid">
        <article className="admin-card">
          <h2>Projects</h2>
          <p>{counts.projects} project(s). Projects group Micro Credentials.</p>
          <Link className="admin-btn admin-btn-primary" href="/admin/projects">
            Manage Projects
          </Link>
        </article>

        <article className="admin-card">
          <h2>Micro Credentials</h2>
          <p>
            {counts.credentials} credential(s), {drafts.credentials} draft.
          </p>
          <Link className="admin-btn admin-btn-primary" href="/admin/credentials">
            Manage Micro Credentials
          </Link>
        </article>

        <article className="admin-card">
          <h2>Micro Programmes</h2>
          <p>
            {counts.programmes} programme(s), {drafts.programmes} draft.
          </p>
          <Link className="admin-btn admin-btn-primary" href="/admin/programmes">
            Manage Micro Programmes
          </Link>
        </article>
      </section>

      <p className="admin-foot">
        <Link href="/admin">← Admin dashboard</Link>
      </p>
    </main>
  );
}
