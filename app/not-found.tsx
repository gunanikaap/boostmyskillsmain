import Link from "next/link";
import type { Metadata } from "next";
import PageState from "@/components/learner/PageState";
import { ArrowRight } from "@/components/learner/icons";

export const metadata: Metadata = {
  title: "Page not found | BoostMySkills",
  // A 404 must never be indexed, and there is nothing here worth following.
  robots: { index: false, follow: false },
};

/**
 * The site-wide 404.
 *
 * Until now there was no `not-found.tsx` at all, so every miss fell through to the
 * framework's bare default page — no header, no footer, no brand. This renders inside
 * the root layout, and shares the centred PageState component with the signed-out
 * account pages so the site has ONE empty-state design.
 *
 * The links are deliberate rather than decorative: the most likely way to land here is
 * an old or mistyped catalogue URL, so the catalogue is the useful next step. Day 9
 * knowingly leaves all 80 legacy course-about URLs unmapped (the course -> credential
 * decision does not exist yet), which makes this page the real landing spot for those
 * visitors — see docs/ai-findings/day9_redirect_report.md.
 */
export default function NotFound() {
  return (
    <PageState
      chip="404"
      title="We can’t find that page"
      text="This page doesn’t exist, or it may have moved. If you followed an older link, the course or programme you want is most likely in our catalogue."
      actions={
        <>
          <Link href="/courses" className="pill">
            Explore Micro-credentials
            <ArrowRight size={16} />
          </Link>
          <Link href="/programs" className="pill pill-ghost">
            Explore Micro-programmes
            <ArrowRight size={16} />
          </Link>
        </>
      }
      note={
        <>
          Or go back to the <Link href="/">home page</Link>.
        </>
      }
    />
  );
}
