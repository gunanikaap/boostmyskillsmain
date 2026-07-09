import Link from "next/link";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "403 — Forbidden | BoostMySkills",
  robots: { index: false, follow: false },
};

// Denial landing page. The admin area is enforced server-side in
// app/admin/layout.tsx (requireAdmin) — a non-admin never receives admin markup;
// they are redirected here instead.
export default function ForbiddenPage() {
  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "4rem 1.5rem",
        textAlign: "center",
      }}
    >
      <p
        style={{
          fontSize: "3rem",
          fontWeight: 800,
          color: "#16a34a",
          margin: "0 0 0.25rem",
        }}
      >
        403
      </p>
      <h1 style={{ margin: "0 0 0.75rem" }}>Forbidden</h1>
      <p style={{ color: "#475569", lineHeight: 1.6 }}>
        You don&rsquo;t have permission to view this area. The admin dashboard is
        restricted to administrators.
      </p>
      <p style={{ marginTop: "1.5rem" }}>
        <Link href="/">Return to the public site</Link>
        {" · "}
        <Link href="/local-auth">Switch demo user</Link>
      </p>
    </main>
  );
}
