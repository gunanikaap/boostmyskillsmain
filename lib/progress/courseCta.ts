// Which call to action a learner sees on a Micro Credential page.
//
// PURE — no imports at all, so the node test runner imports it as real code. The state is
// derived in one place because the same three-way decision is easy to get subtly wrong at a
// call site (see `started` vs `percentage` below), and getting it wrong tells a learner to
// "Start" a course they are already halfway through.

export type CourseCtaState = "not_started" | "in_progress" | "completed";

export interface CourseCtaInput {
  /** Any progress record exists — `in_progress` included. NOT `percentage > 0`. */
  started: boolean;
  /** 0..100, counting COMPLETED units only. */
  percentage: number;
  /** Eligible units. Zero means the course has no trackable content yet. */
  total: number;
  /** Completed eligible units. */
  completed: number;
}

/**
 * Order matters:
 *
 *   completed   — every eligible unit is done. Checked FIRST, because a finished learner is
 *                 also `started`, and "Continue" on a course with nothing left to do is
 *                 simply wrong.
 *   in_progress — touched, but not finished.
 *   not_started — enrolled and never opened anything.
 *
 * A course with no units yet (total 0) is `not_started`, never `completed`: 0 of 0 is not an
 * achievement, and computeSummary reports 0% for it anyway.
 */
export function courseCtaState(progress: CourseCtaInput): CourseCtaState {
  if (progress.total > 0 && progress.percentage >= 100) return "completed";
  return progress.started ? "in_progress" : "not_started";
}

export const COURSE_CTA_LABEL: Readonly<Record<CourseCtaState, string>> = {
  not_started: "Start course",
  in_progress: "Continue course",
  completed: "Review course",
};

/**
 * The supporting line under the buttons. Returns null when there is nothing honest to say —
 * an enrolled learner with no trackable units yet is not "0% complete", they are waiting for
 * content, and the sidebar already says so.
 */
export function courseCtaNote(state: CourseCtaState, progress: CourseCtaInput): string | null {
  if (progress.total === 0) return null;
  const units = `${progress.total} unit${progress.total === 1 ? "" : "s"}`;
  if (state === "not_started") return `${units} · not started yet`;
  if (state === "completed") return `Completed · all ${units}`;
  return `${progress.percentage}% complete · ${progress.completed} of ${units}`;
}
