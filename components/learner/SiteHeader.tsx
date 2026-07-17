"use client";

import Link from "next/link";
import { ChevronDown, UserIcon } from "./icons";
import { useHeaderCourse } from "./HeaderCourse";
import { signOutAction } from "@/app/local-auth/actions";

/** The only identity the header needs. Deliberately NOT the whole CurrentUser:
 *  the id and provider are never rendered, so they are never sent to the client. */
export interface HeaderUser {
  /** Display name, falling back to the email — the user's own, shown only to them. */
  name: string;
  isAdmin: boolean;
}

// The course block appears next to the logo ONLY when a learner detail page — a
// micro-credential or a micro-programme — has registered itself (via
// SetHeaderCourse). On every other page it's absent.
//
// `user` is resolved server-side in the root layout (never from a client cookie),
// so the header can show the right thing for the right person: the learner links and
// the admin console inside the user menu, and — the point of the whole prop —
// "Register for free" / "Sign in" ONLY for people who are actually signed out.
export default function SiteHeader({ user = null }: { user?: HeaderUser | null }) {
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
          {user ? (
            <Link href="/account/learning" className="nav-trigger">
              My learning
            </Link>
          ) : null}
        </nav>

        <div className="header-actions">
          {user ? (
            /* Mirrors the live res4city theme: the `.secondary` header slot holds EITHER
               the Register/Sign in buttons OR a single user dropdown — never a row of
               competing pills. The live markup is a user icon + username + arrow opening
               a menu (lms/templates/header/user_dropdown.html), so this reuses the site's
               own .nav-dropdown/.nav-menu — the same component as the Catalogue menu —
               and the learner links live inside it rather than cluttering the bar. */
            <div className="nav-dropdown user-dropdown">
              <span
                className="nav-trigger user-chip"
                tabIndex={0}
                role="button"
                aria-haspopup="true"
                title={user.name}
              >
                <span className="user-avatar" aria-hidden="true">
                  <UserIcon size={16} />
                </span>
                <span className="user-name">{user.name}</span>
                <ChevronDown size={16} className="chev" />
              </span>
              <div className="nav-menu" role="menu">
                {/* "My learning" lives in the nav bar itself. This copy is a MOBILE-ONLY
                    fallback (CSS-hidden on desktop): .main-nav is display:none below
                    860px, so without it a signed-in visitor on a phone would have no
                    route to their dashboard. The two are never both visible. */}
                <Link href="/account/learning" role="menuitem" className="menu-only-mobile">
                  My learning
                </Link>
                <Link href="/account/certificates" role="menuitem">
                  My certificates
                </Link>
                {/* The console is guarded server-side by requireAdmin(); this link only
                    saves an admin from typing the URL. It is never a privilege grant. */}
                {user.isAdmin ? (
                  <Link href="/admin" role="menuitem">
                    Admin console
                  </Link>
                ) : null}
                <form action={signOutAction}>
                  <button type="submit" className="nav-menu-signout" role="menuitem">
                    Sign out
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <>
              {/* Clerk is not connected yet, so these point at the local-auth demo
                  switcher (dev only; 404s in production). Real Clerk sign-in /
                  sign-up routes arrive on a later day. */}
              <Link href="/local-auth" className="btn-register">
                Register for free
              </Link>
              <Link href="/local-auth" className="btn-signin">
                Sign in
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
