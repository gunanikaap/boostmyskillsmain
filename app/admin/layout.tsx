import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import "./admin.css";

// Every /admin/* route re-runs on the server (no static caching of gated pages).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "BoostMySkills Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Server-side gate for the whole admin area. Anonymous/learner users are
  // redirected to /forbidden before any admin markup is produced.
  await requireAdmin();
  return (
    <div className="admin-shell">
      <nav className="admin-nav">
        <Link href="/admin">Dashboard</Link>
        <Link href="/admin/projects">Projects</Link>
        <Link href="/admin/credentials">Micro Credentials</Link>
        <Link href="/admin/programmes">Micro Programmes</Link>
        <Link href="/admin/imports">OLX Imports</Link>
        <Link href="/admin/exports">OLX Exports</Link>
        <Link href="/admin/settings">Settings</Link>
      </nav>
      {children}
    </div>
  );
}
