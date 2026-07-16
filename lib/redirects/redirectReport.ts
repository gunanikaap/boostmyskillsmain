// Day 9 — redirect report rendering.
//
// PURE: turns a RedirectPlan into human-readable text. No DB, no I/O, no secrets.
// Used by scripts/import-redirects.mts and scripts/redirect-check.mts, and by the tests
// that assert the report tells the truth about what was and was not mapped.

import { LEGACY_COURSE_URLS, LEGACY_PROGRAMME_URLS, LEGACY_PUBLIC_ROUTES } from "./redirectCatalogue";
import type {
  RedirectCategory,
  RedirectPlan,
  UnresolvedReason,
} from "./redirectPlanner";

export interface RedirectPlanSummary {
  plannedTotal: number;
  unresolvedTotal: number;
  plannedByCategory: Record<RedirectCategory, number>;
  unresolvedByCategory: Record<RedirectCategory, number>;
  unresolvedByReason: Record<string, number>;
  /** Legacy pages that are live but have no equivalent page in this application. */
  routeGaps: string[];
  catalogueCounts: { courses: number; programmes: number; publicRoutes: number };
}

const CATEGORIES: RedirectCategory[] = [
  "legal_alias",
  "course_about",
  "programme_dashboard",
  "auth",
];

export function summarisePlan(plan: RedirectPlan): RedirectPlanSummary {
  const plannedByCategory = emptyCategoryCounts();
  const unresolvedByCategory = emptyCategoryCounts();
  const unresolvedByReason: Record<string, number> = {};

  for (const p of plan.planned) plannedByCategory[p.category] += 1;
  for (const u of plan.unresolved) {
    unresolvedByCategory[u.category] += 1;
    unresolvedByReason[u.reason] = (unresolvedByReason[u.reason] ?? 0) + 1;
  }

  return {
    plannedTotal: plan.planned.length,
    unresolvedTotal: plan.unresolved.length,
    plannedByCategory,
    unresolvedByCategory,
    unresolvedByReason,
    routeGaps: LEGACY_PUBLIC_ROUTES.filter((r) => !r.existsHere).map((r) => r.path),
    catalogueCounts: {
      courses: LEGACY_COURSE_URLS.length,
      programmes: LEGACY_PROGRAMME_URLS.length,
      publicRoutes: LEGACY_PUBLIC_ROUTES.length,
    },
  };
}

function emptyCategoryCounts(): Record<RedirectCategory, number> {
  return { legal_alias: 0, course_about: 0, programme_dashboard: 0, auth: 0 };
}

const REASON_LABELS: Record<UnresolvedReason, string> = {
  no_matching_node: "No exactly-matching, effectively-visible node in this database",
  target_not_effectively_visible: "Target exists but is draft/hidden or has a hidden ancestor",
  decision_required: "Employer/product decision required",
  target_route_not_built: "Target route is not served by this application yet",
  unsafe_target: "Target rejected by the open-redirect guard",
  duplicate_source: "Conflicting targets for one source",
  redirect_loop: "Redirect would loop",
};

/** Render the plan as plain text for a terminal / report file. */
export function renderPlanReport(plan: RedirectPlan): string {
  const s = summarisePlan(plan);
  const lines: string[] = [];

  lines.push("REDIRECT PLAN");
  lines.push("=============");
  lines.push("");
  lines.push(
    `Catalogue (real audit evidence): ${s.catalogueCounts.courses} course about URLs, ` +
      `${s.catalogueCounts.programmes} programme UUID URLs, ${s.catalogueCounts.publicRoutes} public routes.`,
  );
  lines.push("");
  lines.push(`PLANNED (safe to apply): ${s.plannedTotal}`);
  for (const c of CATEGORIES) lines.push(`  ${c.padEnd(22)} ${s.plannedByCategory[c]}`);
  lines.push("");
  for (const p of plan.planned) {
    lines.push(`  ${p.status}  ${p.source}  ->  ${p.target}`);
  }

  lines.push("");
  lines.push(`UNRESOLVED (deliberately NOT mapped): ${s.unresolvedTotal}`);
  for (const c of CATEGORIES) lines.push(`  ${c.padEnd(22)} ${s.unresolvedByCategory[c]}`);
  lines.push("");
  lines.push("  By reason:");
  for (const [reason, count] of Object.entries(s.unresolvedByReason).sort()) {
    const label = REASON_LABELS[reason as UnresolvedReason] ?? reason;
    lines.push(`    ${String(count).padStart(3)}  ${reason} — ${label}`);
  }

  if (s.routeGaps.length > 0) {
    lines.push("");
    lines.push(
      `ROUTE GAPS (live on the legacy site, no equivalent page here — NOT redirected): ${s.routeGaps.join(", ")}`,
    );
  }

  lines.push("");
  lines.push(
    "No unresolved entry is guessed at. A legacy course/programme URL is mapped only when a",
  );
  lines.push(
    "node with an exactly matching title exists AND is effectively visible. See",
  );
  lines.push("docs/ai-findings/day9_redirect_report.md for the blockers behind each reason.");
  return lines.join("\n");
}
