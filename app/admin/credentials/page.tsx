import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listAdminCredentials } from "@/lib/admin/content/credentials";
import { AdminBreadcrumb, StatusBadge } from "@/components/admin/AdminUi";
import type { PublicationStatus } from "@/lib/admin/content/types";

export const dynamic = "force-dynamic";

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "published", label: "Published" },
];

export default async function AdminCredentialsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const admin = await requireAdmin();
  const { status } = await searchParams;

  const filter =
    status === "draft" || status === "published" || status === "archived"
      ? (status as PublicationStatus)
      : undefined;

  const result = await listAdminCredentials(admin.id, { status: filter });
  const credentials = result.ok ? result.value : [];

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[{ href: "/admin/content", label: "Content" }, { label: "Micro Credentials" }]}
      />
      <header className="admin-header">
        <h1>Micro Credentials</h1>
        <p className="admin-user">{credentials.length} shown.</p>
      </header>

      <p className="admin-actions">
        <Link className="admin-btn admin-btn-primary" href="/admin/credentials/new">
          New Micro Credential
        </Link>
      </p>

      <p className="admin-filters">
        {STATUS_FILTERS.map((f) => (
          <Link
            key={f.label}
            href={f.value ? `/admin/credentials?status=${f.value}` : "/admin/credentials"}
            className={
              (f.value || undefined) === filter ? "admin-filter admin-filter-on" : "admin-filter"
            }
          >
            {f.label}
          </Link>
        ))}
      </p>

      {credentials.length === 0 ? (
        <p className="admin-empty">No Micro Credentials match.</p>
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
            {credentials.map((credential) => (
              <tr key={credential.id}>
                <td>{credential.title}</td>
                <td className="admin-mono">{credential.code ?? "—"}</td>
                <td>{credential.organisation ?? "—"}</td>
                <td>
                  <StatusBadge
                    status={credential.publication_status}
                    visibility={credential.visibility}
                  />
                </td>
                <td>
                  {/* The Builder is where the actual authoring happens, so it gets a link of
                      its own: reaching it used to mean opening Details first and hunting for
                      the button, on every credential, every time. */}
                  <span className="admin-row-actions">
                    <Link
                      className="admin-btn admin-btn-small"
                      href={`/admin/credentials/${credential.id}`}
                    >
                      Details
                    </Link>
                    <Link
                      className="admin-btn admin-btn-small"
                      href={`/admin/credentials/${credential.id}/builder`}
                    >
                      Builder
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
