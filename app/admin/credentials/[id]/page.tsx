import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getAdminCredential } from "@/lib/admin/content/credentials";
import { listAdminProjects } from "@/lib/admin/content/projects";
import { getPublishReadiness } from "@/lib/admin/content/publishing";
import {
  AdminAlert,
  AdminBreadcrumb,
  BannerField,
  PublishControls,
  StatusBadge,
} from "@/components/admin/AdminUi";
import {
  hideCredentialAction,
  publishCredentialAction,
  unhideCredentialAction,
  updateCredentialAction,
  uploadCredentialBannerAction,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function EditCredentialPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string; fields?: string }>;
}) {
  const admin = await requireAdmin();
  const { id } = await params;
  const { ok, err, fields } = await searchParams;

  const result = await getAdminCredential(admin.id, id);
  if (!result.ok) notFound();
  const credential = result.value;

  const projectsResult = await listAdminProjects(admin.id);
  const projects = projectsResult.ok ? projectsResult.value : [];

  const readiness = await getPublishReadiness(admin.id, "credential", id);
  const blockers = readiness.ok && !readiness.value.ok ? readiness.value.errors : {};

  const isLive =
    credential.publication_status === "published" && credential.visibility === "visible";

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/content", label: "Content" },
          { href: "/admin/credentials", label: "Micro Credentials" },
          { label: credential.title },
        ]}
      />
      <header className="admin-header">
        <h1>{credential.title}</h1>
        <p className="admin-user">
          <StatusBadge
            status={credential.publication_status}
            visibility={credential.visibility}
          />{" "}
          <span className="admin-mono">{credential.code ?? "—"}</span> ·{" "}
          <span className="admin-mono">{credential.slug}</span>
          {isLive && (
            <>
              {" "}
              ·{" "}
              <Link href={`/courses/${credential.slug}`} target="_blank">
                View public page ↗
              </Link>
            </>
          )}
        </p>
      </header>

      <AdminAlert ok={ok} err={err} fields={fields} />

      {/* Day 7: the native structure builder. The readiness blockers listed below now
          include structure and unit-payload problems, all of which are fixed in here. */}
      <section className="admin-panel">
        <h2>Course structure</h2>
        <p>Add and reorder Sections, Subsections and Units, and set the certification rule.</p>
        <Link
          className="admin-btn admin-btn-primary"
          href={`/admin/credentials/${credential.id}/builder`}
        >
          Open Builder
        </Link>
      </section>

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
        nodeType="credential"
        id={credential.id}
        status={credential.publication_status}
        visibility={credential.visibility}
        publishAction={publishCredentialAction}
        hideAction={hideCredentialAction}
        unhideAction={unhideCredentialAction}
      />

      <form action={updateCredentialAction} className="admin-form">
        <input type="hidden" name="id" value={credential.id} />
        <label>
          <span>Project *</span>
          <select name="projectId" required defaultValue={credential.projectId ?? ""}>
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
        <label>
          <span>Name *</span>
          <input name="title" defaultValue={credential.title} required maxLength={200} />
        </label>
        <label>
          <span>Number * (e.g. MC01)</span>
          <input name="code" defaultValue={credential.code ?? ""} required maxLength={32} />
        </label>
        <label>
          <span>Organisation *</span>
          <input
            name="organisation"
            defaultValue={credential.organisation ?? ""}
            required
            maxLength={200}
          />
        </label>
        <label>
          <span>Author *</span>
          <input
            name="author"
            defaultValue={credential.metadata.author ?? ""}
            required
            maxLength={200}
          />
        </label>
        <label>
          <span>About / context *</span>
          <textarea
            name="summary"
            defaultValue={credential.summary ?? ""}
            rows={6}
            required
            maxLength={5000}
          />
        </label>
        <label>
          <span>Slug</span>
          <input name="slug" defaultValue={credential.slug} maxLength={120} />
        </label>

        <div className="admin-actions">
          <button type="submit" className="admin-btn admin-btn-primary">
            Save changes
          </button>
        </div>
      </form>

      <BannerField
        nodeType="credential"
        id={credential.id}
        bannerUrl={credential.banner_url}
        action={uploadCredentialBannerAction}
      />

      <p className="admin-hint">
        Course units (sections, subsections, MCQs) are not edited here. Existing seeded units are
        preserved by publishing.
      </p>

      <p className="admin-foot">
        <Link href="/admin/credentials">← Micro Credentials</Link>
      </p>
    </main>
  );
}
