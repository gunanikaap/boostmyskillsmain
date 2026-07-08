import { notFound } from "next/navigation";
import { getPublishedCredentialBySlug } from "@/lib/db/content";
import MediaPlaceholder from "@/components/learner/MediaPlaceholder";

export const dynamic = "force-dynamic";

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const course = await getPublishedCredentialBySlug(slug);

  // Draft / hidden / ancestor-hidden credentials resolve to null -> 404.
  if (!course) notFound();

  const codeLabel = [course.code, course.project_code].filter(Boolean).join(" | ");

  return (
    <>
      <div className="container detail-top">
        <MediaPlaceholder
          className="detail-hero-media"
          seed={course.slug}
          label={course.code}
          bannerUrl={course.banner_url}
        />
        <div>
          <h1 className="detail-title">{course.title}</h1>
          {course.subtitle ? <p className="detail-by">{course.subtitle}</p> : null}
          <div className="detail-cta">
            <a href="#" className="btn btn-primary">
              Enrol →
            </a>
          </div>
        </div>
      </div>

      <div className="container detail-body">
        <div className="prose">
          {course.summary ? (
            <>
              <h2>Context and overview</h2>
              <p>{course.summary}</p>
            </>
          ) : null}
          {course.learning_objectives ? (
            <>
              <h2>Learning objectives</h2>
              <p>{course.learning_objectives}</p>
            </>
          ) : null}
        </div>

        <aside>
          <div className="info-box">
            {codeLabel ? (
              <div className="info-row">
                <span className="k">Course Number:</span>
                <span className="v">{codeLabel}</span>
              </div>
            ) : null}
            {course.duration_text ? (
              <div className="info-row">
                <span className="k">⏱</span>
                <span className="v">{course.duration_text}</span>
              </div>
            ) : null}
          </div>

          <div className="sections-card">
            <h3>Sections</h3>
            {course.sections.length === 0 ? (
              <p className="card-org">Section content is being prepared.</p>
            ) : (
              course.sections.map((section, i) => (
                <div className="section-item" key={section.id}>
                  <span className="section-num">{i + 1}</span>
                  <span className="section-title">{section.title}</span>
                </div>
              ))
            )}
            {course.organisation ? (
              <div className="delivered-by">
                <div className="label">Created and delivered by:</div>
                <div>{course.organisation}</div>
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </>
  );
}
