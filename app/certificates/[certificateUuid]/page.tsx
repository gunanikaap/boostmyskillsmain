// Day 5 — PUBLIC certificate verification. `/certificates/[certificateUuid]`
//
// * NO login required, and no auth is even consulted — verification keeps working after
//   the holder (or the viewer) logs out, and forever afterwards.
// * Renders ONLY the allowlisted public view model (lib/certificates/publicView.ts),
//   which is built from immutable SNAPSHOT columns. `users` is never joined here, so the
//   page keeps verifying after a learner is anonymised/soft-deleted.
// * A malformed uuid, an unknown uuid and a deleted row all produce the SAME safe
//   not-found — the page can never signal whether a learner account or a credential
//   exists, and a malformed uuid never reaches Postgres' uuid cast (no 500).
// * A REVOKED certificate is shown as revoked/invalid; it is never reported as valid.
// * Never rendered: email, username, address, auth/Clerk id, internal DB ids, the raw
//   row, private storage URLs, the admin revocation reason, or the learner's score.

import type { Metadata } from "next";
import Link from "next/link";
import { getPublicCertificateViewModel } from "@/lib/certificates/publicView";
import type { PublicCertificateView } from "@/lib/certificates/types";
import "../certificates.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verify a certificate | BoostMySkills",
  // A certificate URL is a capability link — it should not be indexed.
  robots: { index: false, follow: false },
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

/** Unknown OR malformed uuid — deliberately identical, and deliberately vague. */
function NotFoundPanel() {
  return (
    <div className="certificate-panel">
      <div className="certificate-verdict" data-state="not-found">
        <span className="certificate-verdict-mark" aria-hidden="true">
          !
        </span>
        <span>Certificate not found</span>
      </div>
      <p className="course_paragraph">
        We could not find a certificate for this verification link. Please check that the
        full link was copied correctly.
      </p>
      <p className="certificate-note">
        If you were given this link by a certificate holder, ask them to re-share it from
        their BoostMySkills account.
      </p>
    </div>
  );
}

function CertificatePanel({ view }: { view: PublicCertificateView }) {
  const revoked = !view.valid;

  return (
    <div className="certificate-panel">
      <div className="certificate-verdict" data-state={revoked ? "revoked" : "valid"}>
        <span className="certificate-verdict-mark" aria-hidden="true">
          {revoked ? "!" : "✓"}
        </span>
        <span>{revoked ? "This certificate is no longer valid" : "Certificate verified"}</span>
      </div>

      <h1 className="certificate-title">{view.credentialTitle}</h1>
      <p className="certificate-awarded-to">
        Awarded to <span className="certificate-learner">{view.learnerName}</span>
      </p>

      <dl className="certificate-facts">
        <dt>Micro Credential</dt>
        <dd>{view.credentialTitle}</dd>

        {view.credentialCode ? (
          <>
            <dt>Credential code</dt>
            <dd>{view.credentialCode}</dd>
          </>
        ) : null}

        {view.issuerName ? (
          <>
            <dt>Issued by</dt>
            <dd>{view.issuerName}</dd>
          </>
        ) : null}

        {view.projectName ? (
          <>
            <dt>Project</dt>
            <dd>{view.projectName}</dd>
          </>
        ) : null}

        <dt>Issue date</dt>
        <dd>{formatDate(view.issuedAt)}</dd>

        {revoked && view.revokedAt ? (
          <>
            <dt>Revoked on</dt>
            <dd>{formatDate(view.revokedAt)}</dd>
          </>
        ) : null}

        <dt>Verification ID</dt>
        <dd className="certificate-uuid">{view.verificationUuid}</dd>

        {view.externalBadgeUrl ? (
          <>
            <dt>Digital badge</dt>
            <dd>
              <a href={view.externalBadgeUrl} rel="noopener noreferrer nofollow" target="_blank">
                View badge
              </a>
            </dd>
          </>
        ) : null}
      </dl>

      <p className="certificate-note">
        {revoked
          ? "This certificate was issued by BoostMySkills but has since been revoked, and should not be accepted as valid."
          : "This page is the authoritative record for this certificate. Anyone holding this link can confirm it without signing in."}
      </p>
    </div>
  );
}

export default async function CertificateVerificationPage({
  params,
}: {
  params: Promise<{ certificateUuid: string }>;
}) {
  const { certificateUuid } = await params;

  // The service validates the uuid before any DB call and returns null for malformed,
  // unknown and missing alike.
  const view = await getPublicCertificateViewModel(certificateUuid);

  return (
    <div className="container">
      <section className="programs_section">
        <div className="page-head">
          <span className="eyebrow">Certificate verification</span>
          <h2 className="page-title">
            {view ? (view.valid ? "Verified certificate" : "Certificate status") : "Verify a certificate"}
          </h2>
        </div>

        {view ? <CertificatePanel view={view} /> : <NotFoundPanel />}

        <p className="course_paragraph">
          <Link href="/courses">Browse BoostMySkills micro-credentials</Link>
        </p>
      </section>
    </div>
  );
}
