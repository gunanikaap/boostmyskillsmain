// The public verification URL for a certificate.
//
// Frozen into `template_snapshot` at issuance so a future PDF (see
// day5_pdf_decision.md) can print the exact URL that was promised at issue time,
// regenerated from the snapshot alone.
//
// NEXT_PUBLIC_SITE_URL is a non-secret, optional base (e.g. https://boostmyskills.eu).
// When unset — the local default — we store the site-relative path, which is still a
// correct and unambiguous verification reference.

export const CERTIFICATE_VERIFY_PATH = "/certificates";

function siteBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  if (!raw) return "";
  // Only an absolute http(s) origin is accepted; anything else is ignored rather than
  // producing a broken or attacker-influenced URL.
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

export function certificateVerificationPath(verificationUuid: string): string {
  return `${CERTIFICATE_VERIFY_PATH}/${encodeURIComponent(verificationUuid)}`;
}

export function certificateVerificationUrl(verificationUuid: string): string {
  return `${siteBaseUrl()}${certificateVerificationPath(verificationUuid)}`;
}
