// Day 7 — maintenance gate for the course player. See app/courses/layout.tsx.

import { maintenanceGate } from "@/lib/settings/maintenanceGuard";

export const dynamic = "force-dynamic";

export default async function LearnLayout({ children }: { children: React.ReactNode }) {
  await maintenanceGate();
  return <>{children}</>;
}
