import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublishedProgrammeBySlug } from "@/lib/db/content";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { enrolInProgrammeAction, unenrolFromProgrammeAction } from "@/app/courses/[slug]/actions";
import { SetHeaderCourse } from "@/components/learner/HeaderCourse";
import CourseCard from "@/components/learner/CourseCard";
import {
  ArrowRight,
  InfoIcon,
  ClockIcon,
  TwitterIcon,
  FacebookIcon,
  LinkedInIcon,
} from "@/components/learner/icons";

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

/**
 * Micro-programme detail.
 *
 * Uses the SAME course-detail template as /courses/[slug] (course_header ->
 * course_inner_wrapper -> course_media + course_header_intro, then the two-column
 * course-detail-body with the r4c sidebar). Previously this page was a flat
 * single-column stack that did not match the rest of the site.
 *
 * The one structural difference is deliberate: a programme's substance is the
 * micro-credentials it includes, so the body leads with those as real catalogue
 * CARDS — the exact `CourseCard` the /courses catalogue renders — rather than a
 * bare list of links. Reusing the component (instead of restyling a list) is what
 * keeps a credential looking identical wherever a learner meets it, and it means
 * this page needs no new CSS at all.
 */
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

  // The byline sits directly under the title (the template class is literally
  // `course_by_university`), so it should say WHO delivers this — not repeat the
  // code. The seeded programmes set `subtitle` to the code label itself
  // ("MP1 | RES4CITY"), which the sidebar already shows as "Programme Number", so
  // an unconditional `subtitle ?? org` byline renders the same string twice on one
  // screen. Prefer a subtitle only when it actually adds something.
  const meaningfulSubtitle =
    programme.subtitle && programme.subtitle.trim() !== codeLabel ? programme.subtitle : null;
  const byline = meaningfulSubtitle ?? (org ? `by ${org}` : null);

  const headerMeta = [org, codeLabel].filter(Boolean).join(": ") || null;
  const count = programme.credentials.length;

  return (
    <article>
      {/* Mirrors the credential page: this programme's name sits in the site header
          only while this page is open. */}
      <SetHeaderCourse meta={headerMeta} title={programme.title} />

      <header className="course_header">
        <div className="course_inner_wrapper">
          <div className="course_media">
            {programme.banner_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="course_img" src={programme.banner_url} alt={programme.title} />
            ) : (
              <div className="course_img" style={{ background: "var(--tint)" }} />
            )}
          </div>
          <div className="course_header_intro">
            {/* Keeps the page type legible now that the template is shared with
                micro-credentials — the two would otherwise look identical. */}
            <span className="eyebrow">Micro-programme</span>
            <h1 className="course_header_h1">{programme.title}</h1>
            {byline ? <div className="course_by_university">{byline}</div> : null}
            <div className="course_main_cta">
              {registered ? (
                // Same shape as the credential page. A programme has no player of its own —
                // it is a set of credentials, each with its own — so My learning IS the
                // action here, and it gets to be a real button rather than a link hidden
                // inside a pill that only looked like one.
                <div className="course-cta-group">
                  <div className="course-cta-actions">
                    <Link href="/account/learning" className="course_not_enrolle_btn">
                      My learning
                      <ArrowRight size={16} />
                    </Link>
                  </div>
                  <p className="course-cta-meta" aria-live="polite">
                    <span className="course-cta-chip">Registered</span>
                    <span className="course-cta-note">
                      Start any micro-credential below.
                    </span>
                  </p>

                  {/* Leaving is a two-step confirmation, and it is a <details> rather than a
                      window.confirm() so it needs no client JavaScript — the rest of this
                      page is server-rendered and works without it. The panel spells out what
                      actually happens BEFORE the button, because "unenrol" alone does not
                      tell a learner whether they are about to lose their progress. */}
                  <details className="unenrol">
                    <summary className="unenrol-trigger">Unenrol from this micro-programme</summary>
                    <div className="unenrol-panel">
                      <p className="unenrol-title">Unenrol from {programme.title}?</p>
                      {/* Every line here is asserted by tests/integration/withdraw.itest.mts.
                          Micro-credentials are independent of programmes, so leaving takes
                          away the programme and nothing else. */}
                      <ul className="unenrol-facts">
                        <li>
                          <strong>Your progress is kept.</strong> Any certificate you have already
                          earned stays yours and stays in My certificates.
                        </li>
                        <li>
                          <strong>Your micro-credentials are not affected.</strong>{" "}
                          {count === 0
                            ? "Only this programme is removed from My learning."
                            : `The ${count} micro-credential${count === 1 ? "" : "s"} in this programme stay${count === 1 ? "s" : ""} in My learning — leave ${count === 1 ? "it" : "them"} separately if you want to.`}
                        </li>
                        <li>Only this micro-programme is removed from My learning.</li>
                        <li>You can register again at any time and pick up where you left off.</li>
                      </ul>
                      <div className="unenrol-actions">
                        <form action={unenrolFromProgrammeAction}>
                          <input type="hidden" name="slug" value={programme.slug} />
                          <button type="submit" className="pill pill-danger">
                            Yes, unenrol
                          </button>
                        </form>
                        {/* Reloading the page closes the panel — a JS-free Cancel. */}
                        <Link href={`/programs/${programme.slug}`} className="pill pill-ghost">
                          Cancel
                        </Link>
                      </div>
                    </div>
                  </details>
                </div>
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
              {/* Social share placeholders — parity with the credential page. */}
              <div className="social-sharing">
                <a href="#" aria-label="Share on Twitter"><TwitterIcon size={18} /></a>
                <a href="#" aria-label="Share on Facebook"><FacebookIcon size={18} /></a>
                <a href="#" aria-label="Share on LinkedIn"><LinkedInIcon size={18} /></a>
              </div>
            </div>
            {enrolFeedback === "error" ? (
              <p className="cta-feedback" role="alert">
                Sorry, we couldn&rsquo;t complete that just now. Please try again.
              </p>
            ) : null}
            {/* Leaving otherwise looks like nothing happened: the CTA quietly flips back to
                "Register for free" with no acknowledgement, which reads as a bug. */}
            {enrolFeedback === "left" ? (
              <p className="cta-left" role="status">
                You&rsquo;ve unenrolled from this micro-programme. Your micro-credentials,
                progress and certificates are all kept — register again whenever you like.
              </p>
            ) : null}
          </div>
        </div>
      </header>

      <div className="course-detail-body">
        <div className="course-overview">
          {programme.summary ? (
            <>
              <h2 className="course_h2">Context and overview</h2>
              <p className="course_paragraph">{programme.summary}</p>
            </>
          ) : null}
          {programme.learning_objectives ? (
            <>
              <h2 className="course_h2">Learning objectives</h2>
              <p className="course_paragraph">{programme.learning_objectives}</p>
            </>
          ) : null}

          <h2 className="course_h2">Included micro-credentials</h2>
          {count === 0 ? (
            <p className="course_paragraph">
              No published micro-credentials are linked to this programme yet.
            </p>
          ) : (
            <>
              <ul className="r4c-courses-list">
                {programme.credentials.map((credential) => (
                  <li key={credential.id} className="courses-listing-item">
                    <CourseCard course={credential} />
                  </li>
                ))}
              </ul>
              <p className="facet-note">
                Registering for this micro-programme enrols you in every micro-credential above.
                You can also enrol in any single micro-credential on its own.
              </p>
            </>
          )}
        </div>

        <aside>
          <div className="r4c_course_sidebar">
            <ol className="important-dates">
              {codeLabel ? (
                <li className="important-dates-item">
                  <span className="icon"><InfoIcon size={20} /></span>
                  <span className="important-dates-item-title">Programme Number:</span>
                  <span className="important-dates-item-text">{codeLabel}</span>
                </li>
              ) : null}
              <li className="important-dates-item">
                <span className="icon"><InfoIcon size={20} /></span>
                <span className="important-dates-item-title">Includes:</span>
                <span className="important-dates-item-text">
                  {count} micro-credential{count === 1 ? "" : "s"}
                </span>
              </li>
              {programme.duration_text ? (
                <li className="important-dates-item">
                  <span className="icon"><ClockIcon size={20} /></span>
                  <span className="important-dates-item-text">{programme.duration_text}</span>
                </li>
              ) : null}
            </ol>
          </div>

          {/* Compact index of the same credentials — mirrors the credential page's
              "Sections" block, and gives a way to jump straight to one. */}
          <div className="sections_sidebar">
            <div className="sections_title">Micro-credentials</div>
            {count === 0 ? (
              <p className="course_paragraph">Programme content is being prepared.</p>
            ) : (
              <ol className="course_content_sections">
                {programme.credentials.map((credential) => (
                  <li className="course_content_section_item" key={credential.id}>
                    <span className="num" aria-hidden="true" />
                    <span>
                      <Link href={`/courses/${credential.slug}`}>{credential.title}</Link>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {org ? (
              <>
                <div className="created_delivered_title">Created and delivered by:</div>
                <div className="course_author">{org}</div>
              </>
            ) : null}
          </div>
        </aside>
      </div>
    </article>
  );
}
