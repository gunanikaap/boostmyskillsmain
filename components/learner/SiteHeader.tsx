"use client";

import Link from "next/link";
import { ChevronDown } from "./icons";
import { useHeaderCourse } from "./HeaderCourse";

// The course block appears next to the logo ONLY when a micro-credential page
// has registered itself (via SetHeaderCourse). On every other page it's absent.
export default function SiteHeader() {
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
        </nav>

        <div className="header-actions">
          {/* Day 1: auth is not implemented; these are visual placeholders. */}
          <a href="#" className="btn-register">
            Register for free
          </a>
          <a href="#" className="btn-signin">
            Sign in
          </a>
        </div>
      </div>
    </header>
  );
}
