// Day 7 — maintenance gate for the programmes catalogue. See app/courses/layout.tsx.

import { maintenanceGate } from "@/lib/settings/maintenanceGuard";

export const dynamic = "force-dynamic";

export default async function ProgramsLayout({ children }: { children: React.ReactNode }) {
  await maintenanceGate();
  return <>{children}</>;
}
