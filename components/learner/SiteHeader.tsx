"use client";

import Link from "next/link";
import { ChevronDown } from "./icons";
import { useHeaderCourse } from "./HeaderCourse";

// The course block appears next to the logo ONLY when a micro-credential page
// has registered itself (via SetHeaderCourse). On every other page it's absent.
//
// `isAuthenticated` is resolved server-side in the root layout so learner-only
// links (e.g. "My learning") are hidden for signed-out visitors.
export default function SiteHeader({ isAuthenticated = false }: { isAuthenticated?: boolean }) {
  const course = useHeaderCourse();

  return (
    <header className="site-header">
      <div className="row">
        <Link href="/" className="header-logo" aria-label="BoostMySkills home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo.png" alt="BoostMySkills" />
        </Link>

        {course ? (
          <div className="header-course-info">
            {course.meta ? <span className="hci-meta">{course.meta}</span> : null}
            <span className="hci-title">{course.title}</span>
          </div>
        ) : null}

        <nav className="main-nav" aria-label="Main">
          {/* Catalogue dropdown -> Micro-programmes / Micro-credentials (matches live). */}
          <div className="nav-dropdown">
            <span className="nav-trigger" tabIndex={0} role="button" aria-haspopup="true">
              Catalogue
              <ChevronDown size={16} className="chev" />
            </span>
            <div className="nav-menu" role="menu">
              <Link href="/programs" role="menuitem">
                Micro-programmes
              </Link>
              <Link href="/courses" role="menuitem">
                Micro-credentials
              </Link>
            </div>
          </div>
          {isAuthenticated ? (
            <Link href="/account/learning" className="nav-trigger">
              My learning
            </Link>
          ) : null}
        </nav>

        <div className="header-actions">
          {/* Day 2: Clerk is not connected yet, so these point at the local-auth
              demo switcher (dev only; 404s in production). Real Clerk sign-in /
              sign-up routes arrive on a later day. */}
          <Link href="/local-auth" className="btn-register">
            Register for free
          </Link>
          <Link href="/local-auth" className="btn-signin">
            Sign in
          </Link>
        </div>
      </div>
    </header>
  );
}
