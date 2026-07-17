import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";

export const dynamic = "force-dynamic";

// Day 6 built Content (Projects + Micro Credentials) and Programmes; Day 7 adds the
// native builder (reached from a Micro Credential) and Settings. The rest are still
// placeholders for later days.
const SECTIONS: Array<{ title: string; desc: string; href?: string }> = [
  {
    title: "Content",
    desc: "Projects and Micro Credentials — create, edit, publish, hide.",
    href: "/admin/content",
  },
  {
    title: "Programmes",
    desc: "Micro Programmes and their credential membership.",
    href: "/admin/programmes",
  },
  {
    title: "Builder",
    desc: "Sections, Subsections and Units — open a Micro Credential and choose Builder.",
    href: "/admin/credentials",
  },
  {
    title: "Settings",
    desc: "Maintenance mode and platform configuration.",
    href: "/admin/settings",
  },
  {
    // Day 8 SHIPPED this (app/admin/imports/*) and the nav has linked it since — the card
    // was still saying "Coming soon", which sent admins looking for a feature that exists.
    title: "OLX Import",
    desc: "Import an Open edX OLX archive as a draft, and review past import jobs.",
    href: "/admin/imports",
  },
  {
    title: "OLX Export",
    desc: "Export a Micro Credential to a private Open edX OLX archive, and download it.",
    href: "/admin/exports",
  },
  { title: "Reports", desc: "Enrolment and progress analytics (later)." },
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
            {s.href ? (
              <Link className="admin-btn admin-btn-primary" href={s.href}>
                Open
              </Link>
            ) : (
              <span className="admin-soon">Coming soon</span>
            )}
          </article>
        ))}
      </section>

      <p className="admin-foot">
        <Link href="/">← Back to public site</Link>
      </p>
    </main>
  );
}
