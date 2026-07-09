import type { Metadata } from "next";
import { listPublishedCredentials } from "@/lib/db/content";
import CourseCard from "@/components/learner/CourseCard";
import { SearchIcon } from "@/components/learner/icons";

// Always read fresh from the database in dev.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Micro-credentials | BoostMySkills",
};

export default async function CoursesPage() {
  const courses = await listPublishedCredentials();

  return (
    <div className="container">
      <div className="find-courses">
        <section>
          <div className="viewing-count">
            Viewing {courses.length} course{courses.length === 1 ? "" : "s"}
          </div>
          {courses.length === 0 ? (
            <div className="notice">No published courses are available yet.</div>
          ) : (
            <ul className="r4c-courses-list">
              {courses.map((course) => (
                <li key={course.id} className="courses-listing-item">
                  <CourseCard course={course} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Refine panel — visual parity with the live catalogue.
            Day 1: filtering is intentionally NOT implemented. */}
        <aside className="r4c-search-facets" aria-label="Refine your search">
          <div className="discovery-input-wrap">
            <span className="search-ic"><SearchIcon size={18} /></span>
            <input
              className="r4c-discovery-input"
              type="text"
              placeholder="Search for a course"
              readOnly
              aria-label="Search for a course"
            />
          </div>
          <h2 className="header-search-facets">Refine Your Search</h2>
          {["Project", "Organisation", "Topic", "Micro-programme"].map((label) => (
            <div className="facet-field" key={label}>
              <label>{label}</label>
              <select disabled defaultValue="all">
                <option value="all">All Default</option>
              </select>
            </div>
          ))}
          <p className="facet-note">Filtering arrives in a later milestone.</p>
        </aside>
      </div>
    </div>
  );
}
