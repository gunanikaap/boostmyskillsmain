import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublishedCredentialBySlug } from "@/lib/db/content";
import { SetHeaderCourse } from "@/components/learner/HeaderCourse";
import {
  ArrowRight,
  InfoIcon,
  ClockIcon,
  TwitterIcon,
  FacebookIcon,
  LinkedInIcon,
} from "@/components/learner/icons";

export const dynamic = "force-dynamic";

// Memoised per request so generateMetadata and the page share one DB read.
const loadCourse = cache((slug: string) => getPublishedCredentialBySlug(slug));

// The document title changes per micro-credential, mirroring the live site
// (Open edX `pagetitle` = course display name).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const course = await loadCourse(slug);
  if (!course) return { title: "Micro-credential not found | BoostMySkills" };
  return {
    title: `${course.title} | BoostMySkills`,
    description: course.summary ?? undefined,
  };
}

// Layout mirrors res4city courseware/course_about.html + course_template_about_sidebar.html.
export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const course = await loadCourse(slug);

  // Draft / hidden / ancestor-hidden credentials resolve to null -> 404.
  if (!course) notFound();

  const codeLabel = [course.code, course.project_code].filter(Boolean).join(" | ");
  const byline = course.subtitle
    ? course.subtitle
    : course.organisation
      ? `by ${course.organisation.replace(/^by\s+/i, "")}`
      : null;
  const org = course.organisation?.replace(/^by\s+/i, "") ?? null;
  const headerMeta = [org, codeLabel].filter(Boolean).join(": ") || null;

  return (
    <article>
      {/* Shows this course's name in the site header — only while this page is open. */}
      <SetHeaderCourse meta={headerMeta} title={course.title} />
      <header className="course_header">
        <div className="course_inner_wrapper">
          <div className="course_media">
            {course.banner_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="course_img" src={course.banner_url} alt={course.title} />
            ) : (
              <div className="course_img" style={{ background: "var(--tint)" }} />
            )}
          </div>
          <div className="course_header_intro">
            <h1 className="course_header_h1">{course.title}</h1>
            {byline ? <div className="course_by_university">{byline}</div> : null}
            <div className="course_main_cta">
              <a href="#" className="course_not_enrolle_btn">
                Enrol
                <ArrowRight size={16} />
              </a>
              {/* Social share placeholders (no behaviour on Day 1). */}
              <div className="social-sharing">
                <a href="#" aria-label="Share on Twitter"><TwitterIcon size={18} /></a>
                <a href="#" aria-label="Share on Facebook"><FacebookIcon size={18} /></a>
                <a href="#" aria-label="Share on LinkedIn"><LinkedInIcon size={18} /></a>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="course-detail-body">
        <div className="course-overview">
          {course.summary ? (
            <>
              <h2 className="course_h2">Context and overview</h2>
              <p className="course_paragraph">{course.summary}</p>
            </>
          ) : null}
          {course.learning_objectives ? (
            <>
              <h2 className="course_h2">Learning objectives</h2>
              <p className="course_paragraph">{course.learning_objectives}</p>
            </>
          ) : null}
        </div>

        <aside>
          <div className="r4c_course_sidebar">
            <ol className="important-dates">
              {codeLabel ? (
                <li className="important-dates-item">
                  <span className="icon"><InfoIcon size={20} /></span>
                  <span className="important-dates-item-title">Course Number:</span>
                  <span className="important-dates-item-text">{codeLabel}</span>
                </li>
              ) : null}
              {course.duration_text ? (
                <li className="important-dates-item">
                  <span className="icon"><ClockIcon size={20} /></span>
                  <span className="important-dates-item-text">{course.duration_text}</span>
                </li>
              ) : null}
            </ol>
          </div>

          <div className="sections_sidebar">
            <div className="sections_title">Sections</div>
            {course.sections.length === 0 ? (
              <p className="course_paragraph">Section content is being prepared.</p>
            ) : (
              <ol className="course_content_sections">
                {course.sections.map((section) => (
                  <li className="course_content_section_item" key={section.id}>
                    <span className="num" aria-hidden="true" />
                    <span>{section.title}</span>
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
