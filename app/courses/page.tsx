import { listPublishedCredentials } from "@/lib/db/content";
import CourseCard from "@/components/learner/CourseCard";

// Always read fresh from the database in dev.
export const dynamic = "force-dynamic";

export default async function CoursesPage() {
  const courses = await listPublishedCredentials();

  return (
    <>
      <div className="container page-intro">
        <p className="eyebrow">Catalogue</p>
        <h1 className="page-title">Micro-credentials</h1>
        <p className="page-sub">Viewing {courses.length} course{courses.length === 1 ? "" : "s"}</p>
      </div>

      <div className="container">
        {courses.length === 0 ? (
          <div className="notice">No published courses are available yet.</div>
        ) : (
          <div className="grid">
            {courses.map((course) => (
              <CourseCard key={course.id} course={course} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
