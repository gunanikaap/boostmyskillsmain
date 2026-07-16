import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminProjects } from "@/lib/admin/content/projects";
import { AdminBreadcrumb } from "@/components/admin/AdminUi";
import { resolveOlxArchiveLimits } from "@/lib/olx/import/limits";
import { uploadOlxImportAction } from "../actions";

export const dynamic = "force-dynamic";

const IMPORT_ERROR: Record<string, string> = {
  empty_file: "Please choose a non-empty .tar.gz or .tgz archive.",
  compressed_too_large: "That archive is larger than the allowed upload size.",
  forbidden: "You are not allowed to perform that action.",
};

export default async function NewOlxImportPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string }>;
}) {
  const admin = await requireAdmin();
  const { err } = await searchParams;
  const limits = resolveOlxArchiveLimits();
  const maxMb = Math.round(limits.maxCompressedBytes / (1024 * 1024));

  const projectsResult = await listAdminProjects(admin.id);
  const projects = projectsResult.ok ? projectsResult.value : [];

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/imports", label: "OLX Imports" },
          { label: "New" },
        ]}
      />
      <header className="admin-header">
        <h1>New OLX import</h1>
        <p className="admin-user">
          Upload a valid Open edX OLX <strong>.tar.gz</strong> or <strong>.tgz</strong> archive. It
          is validated for safety before anything is extracted, then imported as a{" "}
          <strong>draft</strong> Micro Credential — never published automatically.
        </p>
      </header>

      {err && <div className="admin-alert admin-alert-err">{IMPORT_ERROR[err] ?? "Upload failed."}</div>}

      <form action={uploadOlxImportAction} encType="multipart/form-data" className="admin-form">
        <label>
          <span>OLX archive *</span>
          <input type="file" name="archive" accept=".tar.gz,.tgz,application/gzip" required />
        </label>
        <p className="admin-hint">
          Accepted: <code>.tar.gz</code> / <code>.tgz</code>. Maximum {maxMb} MB. Symlinks, path
          traversal, oversized or unsafe archives are rejected before extraction.
        </p>

        <label>
          <span>Attach to Project (optional)</span>
          <select name="projectId" defaultValue="">
            <option value="">— None (assign later before publishing) —</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
              </option>
            ))}
          </select>
        </label>
        <p className="admin-hint">
          A Micro Credential must belong to a Project before it can be published. You can also set
          this later on the credential’s edit screen.
        </p>

        <div className="admin-actions">
          <button type="submit" className="admin-btn admin-btn-primary">
            Validate &amp; import
          </button>
          <Link className="admin-btn" href="/admin/imports">
            Cancel
          </Link>
        </div>
      </form>
    </main>
  );
}
