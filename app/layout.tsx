import type { Metadata } from "next";
import { Urbanist } from "next/font/google";
import "./globals.css";
import SiteHeader from "@/components/learner/SiteHeader";
import SiteFooter from "@/components/learner/SiteFooter";
import { HeaderCourseProvider } from "@/components/learner/HeaderCourse";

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

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={urbanist.variable}>
      <body>
        <HeaderCourseProvider>
          <SiteHeader />
          <main>{children}</main>
          <SiteFooter />
        </HeaderCourseProvider>
      </body>
    </html>
  );
}
