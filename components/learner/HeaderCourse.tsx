"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";

export type HeaderCourse = { meta: string | null; title: string } | null;

// Two separate contexts: the value (changes when a course is set) and the
// setter (stable — a useState dispatcher keeps a constant identity). Keeping
// them apart means SetHeaderCourse depends only on the stable setter, so it
// never re-runs its effect just because the course value changed.
const CourseValueContext = createContext<HeaderCourse>(null);
const CourseSetterContext = createContext<Dispatch<SetStateAction<HeaderCourse>>>(() => {});

export function HeaderCourseProvider({ children }: { children: React.ReactNode }) {
  const [course, setCourse] = useState<HeaderCourse>(null);
  return (
    <CourseSetterContext.Provider value={setCourse}>
      <CourseValueContext.Provider value={course}>{children}</CourseValueContext.Provider>
    </CourseSetterContext.Provider>
  );
}

export function useHeaderCourse(): HeaderCourse {
  return useContext(CourseValueContext);
}

// Rendered ONLY by the two learner DETAIL pages (micro-credential and
// micro-programme). It puts that item into the header while the page is mounted
// and clears it on unmount (navigation away), so the info can never appear on any
// other page. The payload is just a meta line + a title, so it is not
// credential-specific despite the name.
export function SetHeaderCourse({ meta, title }: { meta: string | null; title: string }) {
  const setCourse = useContext(CourseSetterContext);
  // Stable payload derived from primitive props.
  const payload = useMemo<HeaderCourse>(() => ({ meta, title }), [meta, title]);

  // Set (or update) the header course when the payload changes.
  useEffect(() => {
    setCourse(payload);
  }, [setCourse, payload]);

  // Clear ONLY on unmount, not on every update.
  useEffect(() => {
    return () => setCourse(null);
  }, [setCourse]);

  return null;
}
