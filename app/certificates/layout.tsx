// Day 7 — maintenance gate for public certificate verification.
//
// DECISION (documented in day7_start_review.md §9 and the completion note): the Day 7
// brief says non-home application pages show the maintenance page to anonymous and learner
// users, and no Day 1-6 rule grants public certificate verification an explicit stronger
// availability exemption. So it is gated like every other public application page.
//
// PRIVACY IS NOT WEAKENED. The gate can only WITHHOLD the page; it never widens access,
// never reveals a certificate to someone who could not already see it, and does not touch
// the public view's field whitelist. Admins still bypass, so verification remains testable
// during maintenance.

import { maintenanceGate } from "@/lib/settings/maintenanceGuard";

export const dynamic = "force-dynamic";

export default async function CertificatesLayout({ children }: { children: React.ReactNode }) {
  await maintenanceGate();
  return <>{children}</>;
}
