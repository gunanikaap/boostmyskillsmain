"use client";

import { createContext, useContext, useEffect, useState } from "react";

export type HeaderCourse = { meta: string | null; title: string } | null;

type Store = { course: HeaderCourse; setCourse: (c: HeaderCourse) => void };

const HeaderCourseContext = createContext<Store | null>(null);

export function HeaderCourseProvider({ children }: { children: React.ReactNode }) {
  const [course, setCourse] = useState<HeaderCourse>(null);
  return (
    <HeaderCourseContext.Provider value={{ course, setCourse }}>
      {children}
    </HeaderCourseContext.Provider>
  );
}

export function useHeaderCourse(): HeaderCourse {
  return useContext(HeaderCourseContext)?.course ?? null;
}

// Rendered ONLY by the micro-credential page. It puts that course into the
// header while the page is mounted and clears it the moment you navigate away,
// so the course info can never appear on any other page.
export function SetHeaderCourse({ meta, title }: { meta: string | null; title: string }) {
  const store = useContext(HeaderCourseContext);
  useEffect(() => {
    store?.setCourse({ meta, title });
    return () => store?.setCourse(null);
  }, [store, meta, title]);
  return null;
}
