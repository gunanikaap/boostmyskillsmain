import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { listUserLearningProgress } from "@/lib/progress/learningSummary";
import type { LearningItem } from "@/lib/progress/learningSummary";
import PageState from "@/components/learner/PageState";
import { ArrowRight } from "@/components/learner/icons";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My learning | BoostMySkills",
  robots: { index: false, follow: false },
};

function ProgressBar({ item }: { item: LearningItem }) {
  const { percentage, completed, total } = item.progress;
  const label =
    total === 0
      ? "No units to track yet"
      : `${completed} of ${total} unit${total === 1 ? "" : "s"} complete`;
  return (
    <div className="learning-progress">
      <div
        className="learning-progress-track"
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${item.title}: ${percentage}% complete`}
      >
        <span className="learning-progress-fill" style={{ width: `${percentage}%` }} />
      </div>
      <span className="learning-progress-text">
        {percentage}% · {label}
      </span>
    </div>
  );
}

function LearningList({
  items,
  hrefPrefix,
  emptyText,
}: {
  items: LearningItem[];
  hrefPrefix: string;
  emptyText: string;
}) {
  if (items.length === 0) {
    return <p className="course_paragraph">{emptyText}</p>;
  }
  return (
    <ul className="learning-list">
      {items.map((item) => (
        <li key={item.enrollmentId} className="learning-card">
          <div className="learning-card-head">
            <Link href={`${hrefPrefix}/${item.slug}`} className="learning-card-title">
              {item.title}
            </Link>
            <span className="learning-status" data-status={item.status}>
              {item.status === "active" ? "Enrolled" : item.status}
            </span>
          </div>
          {item.code ? <span className="course-code">{item.code}</span> : null}
          <ProgressBar item={item} />
        </li>
      ))}
    </ul>
  );
}

export default async function LearningPage() {
  const user = await getCurrentUser();

  // Signed out: the shared centred state page (same component as the 404), because there
  // is no content column to align a left-hanging stack to. Reads NOTHING from the
  // database — the sign-in prompt is rendered before any query.
  if (!user) {
    return (
      <PageState
        chip="My learning"
        title="Sign in to see your learning"
        text="Once you register for a micro-credential or micro-programme, your progress appears here."
        actions={
          <>
            <Link href="/local-auth" className="pill">
              Sign in
              <ArrowRight size={16} />
            </Link>
            <Link href="/courses" className="pill pill-ghost">
              Explore Micro-credentials
              <ArrowRight size={16} />
            </Link>
          </>
        }
      />
    );
  }

  const { credentials, programmes } = await listUserLearningProgress(user.id);

  return (
    <div className="container">
      <section className="programs_section">
        <div className="page-head">
          <span className="eyebrow">My learning</span>
          <h1 className="page-title">Your enrolments</h1>
        </div>

        <h2 className="course_h2">Micro-credentials</h2>
        <LearningList
          items={credentials}
          hrefPrefix="/courses"
          emptyText="You are not enrolled in any micro-credentials yet."
        />

        <h2 className="course_h2">Micro-programmes</h2>
        <LearningList
          items={programmes}
          hrefPrefix="/programs"
          emptyText="You are not registered for any micro-programmes yet."
        />
      </section>
    </div>
  );
}
