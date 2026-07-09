import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";

export const dynamic = "force-dynamic";

// Placeholders/links for future days. These are NOT built on Day 2.
const SECTIONS = [
  { title: "Content", desc: "Projects, credentials & sections authoring (Day 3+)." },
  { title: "Programmes", desc: "Micro-programmes and credential membership (Day 3+)." },
  { title: "OLX Import", desc: "Open edX OLX import jobs (Day 8+)." },
  { title: "Reports", desc: "Enrolment and progress analytics (later)." },
  { title: "Settings", desc: "Platform configuration (later)." },
];

export default async function AdminDashboardPage() {
  // requireAdmin also runs in the layout; calling it here returns the verified
  // admin user for display (and keeps the page self-guarding if reused).
  const admin = await requireAdmin();

  return (
    <main className="admin-main">
      <header className="admin-header">
        <p className="admin-eyebrow">Admin console</p>
        <h1>BoostMySkills Admin</h1>
        <p className="admin-user">
          Signed in as <strong>{admin.displayName ?? admin.email}</strong>{" "}
          <span className="admin-badge">{admin.role}</span> — {admin.email}
        </p>
      </header>

      <section className="admin-grid">
        {SECTIONS.map((s) => (
          <article key={s.title} className="admin-card">
            <h2>{s.title}</h2>
            <p>{s.desc}</p>
            <span className="admin-soon">Coming soon</span>
          </article>
        ))}
      </section>

      <p className="admin-foot">
        <Link href="/">← Back to public site</Link>
      </p>
    </main>
  );
}
