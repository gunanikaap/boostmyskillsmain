// Day 7 — maintenance gate for the catalogue.
//
// See lib/settings/maintenanceGuard.ts for why enforcement lives in segment layouts
// rather than middleware (the pg client is Node-only; Next middleware is Edge by default).
// force-dynamic so an admin toggling maintenance takes effect on the very next request.

import { maintenanceGate } from "@/lib/settings/maintenanceGuard";

export const dynamic = "force-dynamic";

export default async function CoursesLayout({ children }: { children: React.ReactNode }) {
  await maintenanceGate();
  return <>{children}</>;
}
