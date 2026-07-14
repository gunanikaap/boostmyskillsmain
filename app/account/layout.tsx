// Day 7 — maintenance gate for the learner account area. See app/courses/layout.tsx.

import { maintenanceGate } from "@/lib/settings/maintenanceGuard";

export const dynamic = "force-dynamic";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  await maintenanceGate();
  return <>{children}</>;
}
