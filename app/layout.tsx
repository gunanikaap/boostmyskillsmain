import type { Metadata } from "next";
import { Urbanist } from "next/font/google";
import "./globals.css";
import SiteHeader from "@/components/learner/SiteHeader";
import SiteFooter from "@/components/learner/SiteFooter";
import { HeaderCourseProvider } from "@/components/learner/HeaderCourse";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";

// Urbanist is the exact typeface used by the live BoostMySkills theme
// ($font-family-sans-serif: 'Urbanist' in res4city-theme _variables.scss).
const urbanist = Urbanist({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-urbanist",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BoostMySkills — Fully funded sustainability courses",
  description:
    "Micro-credentials and micro-programmes to become a leader in sustainability.",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Resolve auth server-side (never from a client cookie) so the header shows the
  // right thing for the right person: learner-only links ("My learning"), the admin
  // link, and "Register for free" / "Sign in" only for signed-out visitors.
  const user = await getCurrentUser();

  // Pass ONLY what the header renders. The id and provider stay on the server.
  const headerUser = user
    ? { name: user.displayName?.trim() || user.email, isAdmin: user.role === "admin" }
    : null;

  return (
    <html lang="en" className={urbanist.variable}>
      <body>
        <HeaderCourseProvider>
          <SiteHeader user={headerUser} />
          <main>{children}</main>
          <SiteFooter />
        </HeaderCourseProvider>
      </body>
    </html>
  );
}
