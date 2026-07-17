// Day 5 — the learner's own certificates. `/account/certificates`
//
// AUTHORIZATION (IDOR prevention):
//   * The identity comes from the Day 2 auth adapter SERVER-SIDE (`getCurrentUser()`,
//     which honours the local-auth fallback in dev and Clerk in production).
//   * This page reads NO searchParams and NO route params, so there is no request field
//     to tamper with. `listCertificatesForUser` filters on the server-derived id IN SQL,
//     so a learner cannot widen the query to another learner's certificates.
//   * An admin viewing this page sees THEIR OWN certificates — it is not an admin tool
//     and it exposes no impersonation parameter.
//
// PDF: Day 5 is Option C (no renderer — see docs/ai-findings/day5_pdf_decision.md), so
// `pdfAvailable` is always false and NO download affordance is rendered — no link, no
// button, not even a disabled-looking one. Only inert status text.

import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { listCertificatesForUser } from "@/lib/certificates/lookup";
import { certificateVerificationPath } from "@/lib/certificates/verificationUrl";
import type { LearnerCertificateListItem } from "@/lib/certificates/types";
import PageState from "@/components/learner/PageState";
import { ArrowRight } from "@/components/learner/icons";
import "../../certificates/certificates.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My certificates | BoostMySkills",
  robots: { index: false, follow: false },
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function CertificateRow({ item }: { item: LearnerCertificateListItem }) {
  return (
    <li className="learning-card">
      <div className="learning-card-head">
        <Link
          href={certificateVerificationPath(item.verificationUuid)}
          className="learning-card-title"
        >
          {item.credentialTitle}
        </Link>
        <span className="learning-status" data-status={item.valid ? "active" : "revoked"}>
          {item.valid ? "Valid" : "Revoked"}
        </span>
      </div>

      {item.credentialCode ? <span className="course-code">{item.credentialCode}</span> : null}

      <div className="certificate-card-meta">
        <span>Issued {formatDate(item.issuedAt)}</span>
        {item.issuerName ? <span>· {item.issuerName}</span> : null}
        <span>·</span>
        <Link href={certificateVerificationPath(item.verificationUuid)}>
          View public verification page
        </Link>
        {/* PDF Option C: inert text, never a download action. */}
        {!item.pdfAvailable ? (
          <span className="certificate-pdf-status">· PDF download: not available yet</span>
        ) : null}
      </div>
    </li>
  );
}

export default async function AccountCertificatesPage() {
  const user = await getCurrentUser();

  // Unauthenticated: show the sign-in prompt and read NOTHING from the database.
  // Uses the shared centred state page (the same component as the 404), because there is
  // no content column here to align a left-hanging stack to.
  if (!user) {
    return (
      <PageState
        chip="My certificates"
        title="Sign in to see your certificates"
        text="Certificates you earn by completing a micro-credential appear here."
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
        note={
          <>
            Verifying someone else&rsquo;s certificate? Open the link on it — no sign-in needed.
          </>
        }
      />
    );
  }

  // Scoped in SQL to the SERVER-DERIVED user id — never a request parameter.
  const certificates = await listCertificatesForUser(user.id);

  return (
    <div className="container">
      <section className="programs_section">
        <div className="page-head">
          <span className="eyebrow">My certificates</span>
          <h1 className="page-title">Your certificates</h1>
        </div>

        {certificates.length === 0 ? (
          <>
            <p className="course_paragraph">
              You do not have any certificates yet. Complete the assessment in a
              micro-credential you are enrolled in and your certificate will be issued
              automatically.
            </p>
            <Link href="/account/learning" className="course_not_enrolle_btn">
              Go to my learning
            </Link>
          </>
        ) : (
          <ul className="learning-list">
            {certificates.map((item) => (
              <CertificateRow key={item.verificationUuid} item={item} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
