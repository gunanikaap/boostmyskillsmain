import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminProgrammes } from "@/lib/admin/content/programmes";
import { AdminBreadcrumb, StatusBadge } from "@/components/admin/AdminUi";

export const dynamic = "force-dynamic";

export default async function AdminProgrammesPage() {
  const admin = await requireAdmin();
  const result = await listAdminProgrammes(admin.id);
  const programmes = result.ok ? result.value : [];

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[{ href: "/admin/content", label: "Content" }, { label: "Micro Programmes" }]}
      />
      <header className="admin-header">
        <h1>Micro Programmes</h1>
        <p className="admin-user">{programmes.length} programme(s).</p>
      </header>

      <p className="admin-actions">
        <Link className="admin-btn admin-btn-primary" href="/admin/programmes/new">
          New Micro Programme
        </Link>
      </p>

      {programmes.length === 0 ? (
        <p className="admin-empty">No Micro Programmes yet.</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Number</th>
              <th>Organisation</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {programmes.map((programme) => (
              <tr key={programme.id}>
                <td>{programme.title}</td>
                <td className="admin-mono">{programme.code ?? "—"}</td>
                <td>{programme.organisation ?? "—"}</td>
                <td>
                  <StatusBadge
                    status={programme.publication_status}
                    visibility={programme.visibility}
                  />
                </td>
                <td>
                  <span className="admin-row-actions">
                    <Link
                      className="admin-btn admin-btn-small"
                      href={`/admin/programmes/${programme.id}`}
                    >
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
