import Link from "next/link";

export default function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container row">
        <Link href="/" className="brand" aria-label="BoostMySkills home">
          bo<span className="accent">o</span>st my ski<span className="accent2">ll</span>s
        </Link>

        <nav className="main-nav" aria-label="Main">
          <Link href="/courses">Catalogue</Link>
          <Link href="/programs">Micro-programmes</Link>
          <Link href="/courses">Micro-credentials</Link>
        </nav>

        <div className="header-actions">
          {/* Day 1: auth is not implemented; these are visual placeholders. */}
          <a href="#" className="btn btn-ghost">
            Sign in
          </a>
          <a href="#" className="btn btn-primary">
            Register for free
          </a>
        </div>
      </div>
    </header>
  );
}
