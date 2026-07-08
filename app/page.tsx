import Link from "next/link";

export default function HomePage() {
  return (
    <section className="hero">
      <div className="container">
        <span className="hero-badge">FREE fully funded courses</span>
        <h1>Become a leader in sustainability</h1>
        <p>
          Accelerate and future-proof your career in sustainability, or gain the skills to
          advance your organisation&apos;s sustainability initiatives, through courses developed
          by pan-European and international universities.
        </p>
        <div className="hero-actions">
          <Link href="/programs" className="btn btn-primary">
            Explore Micro-programmes →
          </Link>
          <Link href="/courses" className="btn btn-outline">
            Explore Micro-credentials →
          </Link>
        </div>
      </div>
    </section>
  );
}
