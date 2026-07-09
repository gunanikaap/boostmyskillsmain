import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { resolveAuthProvider } from "@/lib/auth/getCurrentUser";
import { LOCAL_USER_COOKIE, isProduction } from "@/lib/auth/localAuth";
import { query } from "@/lib/db/pool";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Local auth (dev) | BoostMySkills",
  robots: { index: false, follow: false },
};

interface UserOption {
  email: string;
  display_name: string | null;
  role: string;
}

// This dev-only switcher is available ONLY when AUTH_PROVIDER=local and we are
// not in production. In production it 404s (and the local driver fails closed
// regardless), so it can never be a production sign-in surface.
function localAuthEnabled(): boolean {
  return !isProduction() && resolveAuthProvider() === "local";
}

export default async function LocalAuthPage() {
  if (!localAuthEnabled()) notFound();

  const users = await query<UserOption>(
    `SELECT email, display_name, role
       FROM users
      WHERE deleted_at IS NULL AND is_active = true
      ORDER BY role, email`,
  );
  const current = (await cookies()).get(LOCAL_USER_COOKIE)?.value ?? null;

  async function signInAs(formData: FormData) {
    "use server";
    if (!localAuthEnabled()) notFound();
    const email = String(formData.get("email") ?? "");
    // Only allow selecting a real, active user — never an arbitrary cookie value.
    const rows = await query(
      `SELECT 1 FROM users
        WHERE lower(email) = lower($1) AND deleted_at IS NULL AND is_active = true
        LIMIT 1`,
      [email],
    );
    if (rows.length === 0) notFound();
    (await cookies()).set(LOCAL_USER_COOKIE, email, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    redirect("/local-auth");
  }

  async function signOut() {
    "use server";
    (await cookies()).delete(LOCAL_USER_COOKIE);
    redirect("/local-auth");
  }

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "2.5rem 1.5rem" }}>
      <p
        style={{
          textTransform: "uppercase",
          letterSpacing: "0.12em",
          fontSize: "0.72rem",
          color: "#16a34a",
          margin: "0 0 0.25rem",
        }}
      >
        Development only
      </p>
      <h1 style={{ margin: "0 0 0.5rem" }}>Local demo sign-in</h1>
      <p style={{ color: "#475569", lineHeight: 1.6, marginTop: 0 }}>
        Choose which seeded user to act as. This is a local fallback for demos
        while Clerk is not yet connected. The role is always read from the
        database — this switcher never grants admin by itself.
      </p>

      <p style={{ fontSize: "0.9rem", color: "#334155" }}>
        Current:{" "}
        <strong>{current ? current : "anonymous (not signed in)"}</strong>
      </p>

      <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: "0.6rem" }}>
        {users.map((u) => {
          const active = current?.toLowerCase() === u.email.toLowerCase();
          return (
            <li key={u.email}>
              <form action={signInAs}>
                <input type="hidden" name="email" value={u.email} />
                <button
                  type="submit"
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "0.75rem 1rem",
                    borderRadius: 10,
                    border: active ? "2px solid #16a34a" : "1px solid #cbd5e1",
                    background: active ? "#f0fdf4" : "#fff",
                    cursor: "pointer",
                    font: "inherit",
                  }}
                >
                  <strong>{u.display_name ?? u.email}</strong>{" "}
                  <span
                    style={{
                      fontSize: "0.72rem",
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                      color: u.role === "admin" ? "#166534" : "#475569",
                    }}
                  >
                    [{u.role}]
                  </span>
                  <br />
                  <span style={{ fontSize: "0.82rem", color: "#64748b" }}>
                    {u.email}
                    {active ? " — active" : ""}
                  </span>
                </button>
              </form>
            </li>
          );
        })}
      </ul>

      <form action={signOut} style={{ marginTop: "1rem" }}>
        <button
          type="submit"
          style={{
            padding: "0.6rem 1rem",
            borderRadius: 10,
            border: "1px solid #cbd5e1",
            background: "#fff",
            cursor: "pointer",
            font: "inherit",
          }}
        >
          Sign out (become anonymous)
        </button>
      </form>

      <p style={{ marginTop: "1.5rem", fontSize: "0.9rem" }}>
        <Link href="/admin">Go to /admin</Link>
        {" · "}
        <Link href="/courses">Browse courses</Link>
        {" · "}
        <Link href="/">Home</Link>
      </p>
    </main>
  );
}
