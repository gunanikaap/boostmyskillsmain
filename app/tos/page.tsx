import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service | BoostMySkills",
};

// Destination of the /terms -> /tos redirect (see app/terms/route.ts). This is
// a placeholder page that exists so the redirect resolves to a real location.
export default function TosPage() {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "2.5rem 1.5rem" }}>
      <h1>Terms of Service</h1>
      <p style={{ color: "#475569", lineHeight: 1.6 }}>
        This is a placeholder Terms of Service page. If you arrived here from
        <code> /terms</code>, that legacy path was resolved through the Day 2
        redirect resolver (<code>/terms → /tos</code>).
      </p>
    </main>
  );
}
