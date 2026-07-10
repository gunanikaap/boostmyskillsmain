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
  // Resolve auth server-side so the header only shows learner-only links (e.g.
  // "My learning") when someone is actually signed in.
  const user = await getCurrentUser();

  return (
    <html lang="en" className={urbanist.variable}>
      <body>
        <HeaderCourseProvider>
          <SiteHeader isAuthenticated={user !== null} />
          <main>{children}</main>
          <SiteFooter />
        </HeaderCourseProvider>
      </body>
    </html>
  );
}
