import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getAdminProject } from "@/lib/admin/content/projects";
import { getPublishReadiness } from "@/lib/admin/content/publishing";
import { AdminAlert, AdminBreadcrumb, PublishControls, StatusBadge } from "@/components/admin/AdminUi";
import {
  hideProjectAction,
  publishProjectAction,
  unhideProjectAction,
  updateProjectAction,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function EditProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string; fields?: string }>;
}) {
  const admin = await requireAdmin();
  const { id } = await params;
  const { ok, err, fields } = await searchParams;

  const result = await getAdminProject(admin.id, id);
  if (!result.ok) notFound();
  const project = result.value;

  const readiness = await getPublishReadiness(admin.id, "project", id);
  const blockers = readiness.ok && !readiness.value.ok ? readiness.value.errors : {};

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/content", label: "Content" },
          { href: "/admin/projects", label: "Projects" },
          { label: project.title },
        ]}
      />
      <header className="admin-header">
        <h1>{project.title}</h1>
        <p className="admin-user">
          <StatusBadge status={project.publication_status} visibility={project.visibility} />{" "}
          <span className="admin-mono">{project.slug}</span>
        </p>
      </header>

      <AdminAlert ok={ok} err={err} fields={fields} />

      {Object.keys(blockers).length > 0 && (
        <div className="admin-alert admin-alert-warn">
          <p>Cannot be published yet:</p>
          <ul>
            {Object.entries(blockers).map(([field, message]) => (
              <li key={field}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <PublishControls
        nodeType="project"
        id={project.id}
        status={project.publication_status}
        visibility={project.visibility}
        publishAction={publishProjectAction}
        hideAction={hideProjectAction}
        unhideAction={unhideProjectAction}
      />

      <form action={updateProjectAction} className="admin-form">
        <input type="hidden" name="id" value={project.id} />
        <label>
          <span>Name *</span>
          <input name="title" defaultValue={project.title} required maxLength={200} />
        </label>
        <label>
          <span>Slug</span>
          <input name="slug" defaultValue={project.slug} maxLength={120} />
        </label>
        {/* No Organisation field — see the New Project form. updateProject leaves any value
            already stored untouched rather than nulling it, so removing the input cannot
            silently erase data on the next save. */}
        <label>
          <span>Description</span>
          <textarea name="summary" defaultValue={project.summary ?? ""} rows={4} maxLength={5000} />
        </label>

        <div className="admin-actions">
          <button type="submit" className="admin-btn admin-btn-primary">
            Save changes
          </button>
        </div>
      </form>

      <p className="admin-foot">
        <Link href="/admin/projects">← Projects</Link>
      </p>
    </main>
  );
}
