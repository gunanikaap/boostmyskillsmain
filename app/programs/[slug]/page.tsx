import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublishedProgrammeBySlug } from "@/lib/db/content";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { enrolInProgrammeAction } from "@/app/courses/[slug]/actions";
import { ArrowRight } from "@/components/learner/icons";

export const dynamic = "force-dynamic";

// Shared per request so generateMetadata and the page issue one DB read.
const loadProgramme = cache((slug: string) => getPublishedProgrammeBySlug(slug));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const programme = await loadProgramme(slug);
  if (!programme) return { title: "Micro-programme not found | BoostMySkills" };
  return {
    title: `${programme.title} | BoostMySkills`,
    description: programme.summary ?? undefined,
  };
}

export default async function ProgrammeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ enrol?: string }>;
}) {
  const { slug } = await params;
  const programme = await loadProgramme(slug);

  // Draft / hidden / ancestor-hidden programmes resolve to null -> 404.
  if (!programme) notFound();

  const user = await getCurrentUser();
  const registered = user ? await isUserEnrolledInCredential(user.id, programme.id) : false;
  const enrolFeedback = (await searchParams).enrol;

  const codeLabel = [programme.code, programme.project_code].filter(Boolean).join(" | ");
  const org = programme.organisation?.replace(/^by\s+/i, "") ?? null;

  return (
    <div className="container">
      <section className="programs_section">
        <div className="page-head">
          <span className="eyebrow">Micro-programme</span>
          <h1 className="page-title">{programme.title}</h1>
          {codeLabel || org ? (
            <p className="card_detail_header code-line">
              {[codeLabel, org].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>

        {/* Banner (US-A-03 / US-L-07). The credential detail page already did this;
            the programme page was the one place it was missing. Falls back to the
            theme's empty-image tint when no banner has been uploaded. */}
        {programme.banner_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="course_img" src={programme.banner_url} alt={programme.title} />
        ) : (
          <div className="course_img" style={{ background: "var(--tint)" }} />
        )}

        {programme.summary ? <p className="course_paragraph">{programme.summary}</p> : null}

        <div className="course_main_cta">
          {registered ? (
            <span className="course_not_enrolle_btn" data-state="enrolled" aria-live="polite">
              You&rsquo;re registered
              <Link href="/account/learning" className="cta-secondary-link">
                Go to My learning
                <ArrowRight size={16} />
              </Link>
            </span>
          ) : user ? (
            <form action={enrolInProgrammeAction}>
              <input type="hidden" name="slug" value={programme.slug} />
              <button type="submit" className="course_not_enrolle_btn">
                Register for free
                <ArrowRight size={16} />
              </button>
            </form>
          ) : (
            <Link
              href="/local-auth"
              className="course_not_enrolle_btn"
              aria-label="Sign in to register for this micro-programme"
            >
              Sign in to register
              <ArrowRight size={16} />
            </Link>
          )}
          {enrolFeedback === "error" ? (
            <p className="cta-feedback" role="alert">
              Sorry, we couldn&rsquo;t complete that just now. Please try again.
            </p>
          ) : null}
        </div>

        <h2 className="course_h2">Included micro-credentials</h2>
        {programme.credentials.length === 0 ? (
          <p className="course_paragraph">
            No published micro-credentials are linked to this programme yet.
          </p>
        ) : (
          <ol className="card_detail_list">
            {programme.credentials.map((c) => (
              <li key={c.id} className="card_detail_list_item">
                <Link href={`/courses/${c.slug}`}>{c.title}</Link>
              </li>
            ))}
          </ol>
        )}
        <p className="facet-note">
          Registering fans out into every published, visible micro-credential above.
        </p>
      </section>
    </div>
  );
}
