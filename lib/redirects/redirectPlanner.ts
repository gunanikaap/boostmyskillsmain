// Day 9 — redirect PLANNER.
//
// Turns the evidence catalogue (lib/redirects/redirectCatalogue.ts) plus a snapshot of
// what actually exists in this database into an explicit plan:
//
//   planned[]    — safe redirects that may be written to the `redirects` table
//   unresolved[] — legacy URLs we deliberately REFUSE to map, each with a reason
//
// This module is PURE: the visible-node snapshot is passed in, so every rule below is
// unit-testable without a database. lib/redirects/redirectImporter.ts supplies the real
// snapshot; the report renders the result.
//
// DESIGN RULE — never guess. A legacy course/programme URL is mapped ONLY when a node
// with an EXACTLY matching normalised title exists AND is effectively visible (published
// + visible + all `contains` ancestors likewise). Everything else becomes `unresolved`
// with a machine-readable reason. A wrong course redirect sends a real learner to the
// wrong course, so a near-match is worse than no redirect.
//
// SAFETY — every produced target is re-checked through the Day 2 open-redirect guard
// (validateRedirectTarget), sources are normalised and de-duplicated, chains are
// collapsed to their final target and cycles are dropped.

import {
  LEGACY_AUTH_ROUTES,
  LEGACY_COURSE_URLS,
  LEGACY_PROGRAMME_URLS,
  LEGAL_ALIASES,
  TEST_COURSE_KEY,
  legacyCourseAboutPath,
  legacyProgrammeDashboardPath,
  normaliseTitleKey,
} from "./redirectCatalogue";
import { normalizeSourcePath, validateRedirectTarget } from "./validateRedirectTarget";

export type RedirectCategory =
  | "legal_alias"
  | "course_about"
  | "programme_dashboard"
  | "auth";

export type UnresolvedReason =
  | "no_matching_node"
  | "target_not_effectively_visible"
  | "decision_required"
  | "target_route_not_built"
  | "unsafe_target"
  | "duplicate_source"
  | "redirect_loop";

export interface PlannedRedirect {
  source: string;
  target: string;
  status: 301 | 302;
  category: RedirectCategory;
  /** Why this mapping is justified, traceable to the audit. */
  evidence: string;
}

export interface UnresolvedRedirect {
  source: string;
  category: RedirectCategory;
  reason: UnresolvedReason;
  detail: string;
}

export interface RedirectPlan {
  planned: PlannedRedirect[];
  unresolved: UnresolvedRedirect[];
}

/** One publicly-visible node as the planner needs it. */
export interface VisibleNode {
  title: string;
  slug: string;
}

/**
 * What exists in THIS database right now.
 *
 * `credentials` / `programmes` must contain ONLY effectively-visible nodes — the caller
 * is responsible for applying the ancestor-visibility rule (lib/db/content.ts does this
 * via VISIBLE_CTE). The planner treats anything absent from these lists as not mappable,
 * which is exactly how draft/hidden/ancestor-hidden targets get rejected.
 */
export interface VisibleNodeSnapshot {
  credentials: readonly VisibleNode[];
  programmes: readonly VisibleNode[];
  /** Static (non-database) routes this application actually serves, e.g. "/tos". */
  staticRoutes: readonly string[];
}

/** Where an unauthenticated visitor is sent to sign in / register today. */
export const AUTH_ENTRY_PATH = "/local-auth";

/**
 * Static (non-database) public routes this application actually serves, verified against
 * `app/` on 2026-07-16. A legal-alias or auth target that is not in this list is reported
 * as `target_route_not_built` rather than redirecting a visitor into a 404.
 *
 * NOTE `/local-auth` is the Day 2 dev-only sign-in switcher: it 404s in production and
 * when AUTH_PROVIDER is not `local`. The auth redirects that point at it are therefore
 * explicitly PROVISIONAL until Clerk is connected (blocker B2).
 *
 * Lives here (not in the importer) so it stays reachable from the pure, database-free
 * planner tests.
 */
export const APP_STATIC_PUBLIC_ROUTES: readonly string[] = [
  "/",
  "/courses",
  "/programs",
  "/tos",
  "/local-auth",
] as const;

const AMBIGUOUS_TITLE_SENTINEL = "__day9_ambiguous_duplicate_title__";

function indexByTitle(nodes: readonly VisibleNode[]): Map<string, VisibleNode> {
  const map = new Map<string, VisibleNode>();
  for (const n of nodes) {
    const key = normaliseTitleKey(n.title);
    // First writer wins; an ambiguous duplicate title is dropped below rather than
    // silently resolving to an arbitrary one of them.
    if (map.has(key)) {
      map.set(key, { title: n.title, slug: AMBIGUOUS_TITLE_SENTINEL });
      continue;
    }
    map.set(key, n);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

export function planRedirects(snapshot: VisibleNodeSnapshot): RedirectPlan {
  const planned: PlannedRedirect[] = [];
  const unresolved: UnresolvedRedirect[] = [];

  const credentialsByTitle = indexByTitle(snapshot.credentials);
  const programmesByTitle = indexByTitle(snapshot.programmes);
  const staticRoutes = new Set(snapshot.staticRoutes.map((r) => normalizeSourcePath(r)));

  const add = (entry: PlannedRedirect) => {
    const source = normalizeSourcePath(entry.source);
    const check = validateRedirectTarget(entry.target);
    if (!check.ok) {
      unresolved.push({
        source,
        category: entry.category,
        reason: "unsafe_target",
        detail: `Target rejected by the open-redirect guard (${check.reason}).`,
      });
      return;
    }
    if (source === normalizeSourcePath(entry.target)) {
      unresolved.push({
        source,
        category: entry.category,
        reason: "redirect_loop",
        detail: "Source and target are the same path.",
      });
      return;
    }
    planned.push({ ...entry, source });
  };

  // --- 1. Legal aliases ----------------------------------------------------
  for (const alias of LEGAL_ALIASES) {
    if (!staticRoutes.has(normalizeSourcePath(alias.to))) {
      unresolved.push({
        source: alias.from,
        category: "legal_alias",
        reason: "target_route_not_built",
        detail: `${alias.to} is not served by this application.`,
      });
      continue;
    }
    add({
      source: alias.from,
      target: alias.to,
      status: 301,
      category: "legal_alias",
      evidence: alias.evidence,
    });
  }

  // --- 2. Course about URLs ------------------------------------------------
  for (const course of LEGACY_COURSE_URLS) {
    const source = legacyCourseAboutPath(course.courseKey);

    if (course.courseKey === TEST_COURSE_KEY) {
      unresolved.push({
        source,
        category: "course_about",
        reason: "decision_required",
        detail:
          "Test/dummy course flagged by the audit; not preserved without employer confirmation (blocker B6).",
      });
      continue;
    }

    const match = credentialsByTitle.get(normaliseTitleKey(course.courseName));
    if (!match) {
      unresolved.push({
        source,
        category: "course_about",
        reason: "no_matching_node",
        detail:
          `No effectively-visible Micro Credential has the exact title "${course.courseName}". ` +
          "The legacy-course -> Micro-Credential mapping decision does not exist yet (blocker B4).",
      });
      continue;
    }
    if (match.slug === AMBIGUOUS_TITLE_SENTINEL) {
      unresolved.push({
        source,
        category: "course_about",
        reason: "no_matching_node",
        detail: `More than one visible Micro Credential is titled "${course.courseName}"; refusing to guess.`,
      });
      continue;
    }
    add({
      source,
      target: `/courses/${match.slug}`,
      status: 301,
      category: "course_about",
      evidence: `Audit: ${course.courseKey} ("${course.courseName}", ${course.organisation}) about page returned 200. Exact title match to a visible Micro Credential.`,
    });
  }

  // --- 3. Programme dashboard URLs ----------------------------------------
  for (const programme of LEGACY_PROGRAMME_URLS) {
    const source = legacyProgrammeDashboardPath(programme.uuid);
    const match = programmesByTitle.get(normaliseTitleKey(programme.title));
    if (!match || match.slug === AMBIGUOUS_TITLE_SENTINEL) {
      unresolved.push({
        source,
        category: "programme_dashboard",
        reason: "no_matching_node",
        detail:
          `No effectively-visible Micro Programme has the exact title "${programme.title}" (${programme.code}). ` +
          "Note the legacy code alone is NOT a safe key: local MP2 and audit MP2 are different programmes.",
      });
      continue;
    }
    add({
      source,
      target: `/programs/${match.slug}`,
      status: 301,
      category: "programme_dashboard",
      evidence: `Audit: /dashboard/programs/${programme.uuid} ("${programme.title}", ${programme.code}) was login-protected. Exact title match to a visible Micro Programme. Employer confirmation still required (blocker B5).`,
    });
  }

  // --- 4. Auth routes ------------------------------------------------------
  for (const route of LEGACY_AUTH_ROUTES) {
    // The legacy targets are EXTERNAL (apps.boostmyskills.eu). They are never written to
    // the table; each is mapped to this application's own internal entry point instead.
    const target = route.path === "/logout" ? "/" : AUTH_ENTRY_PATH;

    if (route.path === "/reset") {
      unresolved.push({
        source: route.path,
        category: "auth",
        reason: "target_route_not_built",
        detail:
          "This application has no password-reset route; reset is a Clerk responsibility and Clerk is not connected (blocker B2).",
      });
      continue;
    }
    if (target !== "/" && !staticRoutes.has(normalizeSourcePath(target))) {
      unresolved.push({
        source: route.path,
        category: "auth",
        reason: "target_route_not_built",
        detail: `${target} is not served by this application.`,
      });
      continue;
    }
    add({
      source: route.path,
      target,
      // 302: the auth entry point is provisional until Clerk is connected, so this must
      // NOT be cached permanently by browsers.
      status: 302,
      category: "auth",
      evidence: `Audit: legacy ${route.path} -> ${route.legacyTarget}. Mapped to this application's current entry point; PROVISIONAL until Clerk is connected (blocker B2).`,
    });
  }

  return dedupeAndCollapse({ planned, unresolved });
}

// ---------------------------------------------------------------------------
// Post-processing: duplicates, chains, loops
// ---------------------------------------------------------------------------

/**
 * Enforce the table's UNIQUE(old_path) invariant, collapse A->B->C to A->C, and drop
 * anything that participates in a cycle. `redirects.old_path` is UNIQUE, so a duplicate
 * source would otherwise silently overwrite an earlier row.
 */
export function dedupeAndCollapse(plan: RedirectPlan): RedirectPlan {
  const unresolved = [...plan.unresolved];
  const bySource = new Map<string, PlannedRedirect>();

  for (const entry of plan.planned) {
    const existing = bySource.get(entry.source);
    if (existing) {
      if (existing.target !== entry.target) {
        unresolved.push({
          source: entry.source,
          category: entry.category,
          reason: "duplicate_source",
          detail: `Conflicting targets for the same source (${existing.target} vs ${entry.target}); neither is applied.`,
        });
        bySource.delete(entry.source);
      }
      continue;
    }
    bySource.set(entry.source, entry);
  }

  const planned: PlannedRedirect[] = [];
  for (const entry of bySource.values()) {
    // Collapse chains: follow the target while it is itself a redirect source.
    const seen = new Set<string>([entry.source]);
    let target = entry.target;
    let looped = false;
    for (let hop = 0; hop < 10; hop++) {
      const next = bySource.get(normalizeSourcePath(target));
      if (!next) break;
      if (seen.has(next.source)) {
        looped = true;
        break;
      }
      seen.add(next.source);
      target = next.target;
    }
    if (looped || normalizeSourcePath(target) === entry.source) {
      unresolved.push({
        source: entry.source,
        category: entry.category,
        reason: "redirect_loop",
        detail: "Following the target returns to the source; the redirect is dropped.",
      });
      continue;
    }
    planned.push(target === entry.target ? entry : { ...entry, target });
  }

  planned.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  unresolved.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  return { planned, unresolved };
}
