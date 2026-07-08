import Link from "next/link";
import type { ContentNode } from "@/lib/db/content";
import MediaPlaceholder from "./MediaPlaceholder";

export default function CourseCard({ course }: { course: ContentNode }) {
  const codeLabel = [course.code, course.project_code].filter(Boolean).join(" | ");
  const href = `/courses/${course.slug}`;

  return (
    <article className="card">
      <Link href={href} aria-label={course.title}>
        <MediaPlaceholder
          className="card-media"
          seed={course.slug}
          label={course.code}
          bannerUrl={course.banner_url}
        />
      </Link>
      <div className="card-body">
        {course.organisation ? <div className="card-org">{course.organisation}</div> : null}
        {codeLabel ? <div className="card-code">{codeLabel}</div> : null}
        <h3 className="card-title">
          <Link href={href}>{course.title}</Link>
        </h3>
        <div className="card-actions">
          <a href="#" className="btn btn-primary">
            Enrol →
          </a>
          <Link href={href} className="link-more">
            More info →
          </Link>
        </div>
      </div>
    </article>
  );
}
