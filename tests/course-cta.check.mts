// The Micro Credential page's call to action (PURE, no DB).
//
// The load-bearing case is `started` vs `percentage`. A learner who has OPENED units but
// completed none reads 0% — markUnitOpened writes `in_progress`, and the rollup counts only
// `completed`. Deciding Start-vs-Continue on the percentage would tell that learner to start
// a course they are part-way through, which is exactly the bug this file exists to prevent.
//
// Run: node --import tsx tests/course-cta.check.mts

import {
  COURSE_CTA_LABEL,
  courseCtaNote,
  courseCtaState,
  type CourseCtaInput,
} from "@/lib/progress/courseCta";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

function p(over: Partial<CourseCtaInput> = {}): CourseCtaInput {
  return { started: false, percentage: 0, total: 5, completed: 0, ...over };
}

// ---------------------------------------------------------------------------
console.log("Enrolled but never opened anything -> Start:");
{
  const s = courseCtaState(p());
  check("state is not_started", s === "not_started");
  check("label is 'Start course'", COURSE_CTA_LABEL[s] === "Start course");
  check("note says not started", courseCtaNote(s, p()) === "5 units · not started yet");
}

// ---------------------------------------------------------------------------
console.log("");
console.log("THE TRAP: opened units, completed none -> still 0%, but Continue:");
{
  // markUnitOpened wrote in_progress records; countCompleted counts none of them.
  const input = p({ started: true, percentage: 0, completed: 0 });
  const s = courseCtaState(input);
  check("percentage is 0 yet the state is in_progress", input.percentage === 0 && s === "in_progress");
  check("label is 'Continue course', NOT 'Start course'", COURSE_CTA_LABEL[s] === "Continue course");
  check(
    "deciding on percentage alone would have said Start (the bug this prevents)",
    COURSE_CTA_LABEL[courseCtaState({ ...input, started: false })] === "Start course",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Part-way -> Continue:");
{
  const input = p({ started: true, percentage: 40, completed: 2 });
  const s = courseCtaState(input);
  check("state is in_progress", s === "in_progress");
  check("label is 'Continue course'", COURSE_CTA_LABEL[s] === "Continue course");
  check("note reports the real numbers", courseCtaNote(s, input) === "40% complete · 2 of 5 units");
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Finished -> Review, never Continue:");
{
  const input = p({ started: true, percentage: 100, completed: 5 });
  const s = courseCtaState(input);
  check("state is completed", s === "completed");
  check("label is 'Review course'", COURSE_CTA_LABEL[s] === "Review course");
  check("a finished course never says Continue", COURSE_CTA_LABEL[s] !== "Continue course");
  check("note reports completion", courseCtaNote(s, input) === "Completed · all 5 units");
  // completed is checked before started, so a finished learner (who is also started)
  // cannot fall through to in_progress.
  check(
    "completed wins over started",
    courseCtaState({ started: true, percentage: 100, total: 5, completed: 5 }) === "completed",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("A course with no trackable units yet:");
{
  const input = p({ total: 0, completed: 0, percentage: 0 });
  const s = courseCtaState(input);
  check("0 of 0 is NOT 'completed'", s !== "completed");
  check("it reads as not_started", s === "not_started");
  check("no dishonest '0% complete' note is shown", courseCtaNote(s, input) === null);
  // Even a stray started flag must not make an empty course look finished.
  check(
    "an empty course is never completed even if touched",
    courseCtaState({ started: true, percentage: 100, total: 0, completed: 0 }) !== "completed",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Singular/plural and boundaries:");
{
  check(
    "one unit reads 'unit', not 'units'",
    courseCtaNote("not_started", p({ total: 1 })) === "1 unit · not started yet",
  );
  check(
    "99% is still in progress",
    courseCtaState(p({ started: true, percentage: 99, completed: 4 })) === "in_progress",
  );
  // computeSummary bounds to 100, but the guard is >= so an out-of-range value cannot
  // silently degrade to "Continue" on a finished course.
  check(
    "an over-100 percentage still reads completed",
    courseCtaState(p({ started: true, percentage: 120, completed: 5 })) === "completed",
  );
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} course-cta check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} course-cta checks PASSED.`);
