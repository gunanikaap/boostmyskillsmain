import Link from "next/link";
import type { ContentNode } from "@/lib/db/content";
import MediaPlaceholder from "./MediaPlaceholder";
import { ArrowRight } from "./icons";

// Markup mirrors res4city discovery/course_card.underscore:
// image_wrapper > course-info(org, code, title) > more-info(Enrol, More info).
export default function CourseCard({ course }: { course: ContentNode }) {
  const codeLabel = [course.code, course.project_code].filter(Boolean).join(" | ");
  const href = `/courses/${course.slug}`;

  return (
    <article className="card course-card" aria-label={course.title}>
      <Link href={href} className="image_wrapper" aria-hidden="true" tabIndex={-1}>
        <MediaPlaceholder bannerUrl={course.banner_url} alt={course.title} />
      </Link>
      <div className="course-card-body">
        {course.organisation ? (
          <span className="course-organization">{course.organisation.replace(/^by\s+/i, "")}</span>
        ) : null}
        {codeLabel ? <span className="course-code">{codeLabel}</span> : null}
        <h2 className="course-title">
          <Link href={href}>{course.title}</Link>
        </h2>
        <div className="more-info">
          <a href="#" className="pill">
            Enrol
            <ArrowRight size={16} />
          </a>
          <Link href={href} className="moreinfo-link">
            More info
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </article>
  );
}
