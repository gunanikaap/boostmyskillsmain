// Day 7 — the learner-facing maintenance page.
//
// Deliberately NOT gated: it is the redirect target, so gating it would loop. It renders
// whether or not maintenance is actually on (a learner who bookmarks it simply sees the
// notice and a way home).
//
// Styled inline in the same plain, centred way as app/forbidden/page.tsx, and it renders
// inside the root layout so it keeps the ordinary BoostMySkills header, footer and green
// theme — a learner should feel they are still on the site, not on an error page.
//
// force-dynamic so the admin's message is always current.

import Link from "next/link";
import type { Metadata } from "next";
import { getMaintenanceState } from "@/lib/settings/maintenance";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Maintenance | BoostMySkills",
  robots: { index: false, follow: false },
};

export default async function MaintenancePage() {
  const state = await getMaintenanceState();

  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "4rem 1.5rem",
        textAlign: "center",
      }}
    >
      <p style={{ fontSize: "3rem", margin: "0 0 0.5rem" }} aria-hidden="true">
        🛠️
      </p>
      <h1 style={{ fontSize: "1.6rem", fontWeight: 700, margin: "0 0 0.75rem" }}>
        {state.message}
      </h1>
      <p style={{ color: "#475569", margin: "0 0 2rem" }}>Please check back soon.</p>
      <Link
        href="/"
        style={{
          display: "inline-block",
          background: "#16a34a",
          color: "#fff",
          padding: "0.7rem 1.4rem",
          borderRadius: 999,
          fontWeight: 600,
          textDecoration: "none",
        }}
      >
        Return to the home page
      </Link>
    </main>
  );
}
