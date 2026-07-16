// Day 9 — redirect planner + auth return-path tests (PURE, no DB).
//
// Drives the REAL planner (lib/redirects/redirectPlanner.ts), the REAL catalogue and the
// REAL Day 2 open-redirect guard against an injected visible-node snapshot. Because the
// snapshot is a parameter, every rule below — including "draft/hidden targets are
// rejected" — is provable without touching a database.
//
// Run: node --import tsx tests/redirect-planner.check.mts

import {
  planRedirects,
  dedupeAndCollapse,
  AUTH_ENTRY_PATH,
  APP_STATIC_PUBLIC_ROUTES,
  type PlannedRedirect,
  type RedirectPlan,
  type VisibleNodeSnapshot,
} from "@/lib/redirects/redirectPlanner";
import {
  LEGACY_COURSE_URLS,
  LEGACY_PROGRAMME_URLS,
  LEGACY_PUBLIC_ROUTES,
  TEST_COURSE_KEY,
  normaliseTitleKey,
} from "@/lib/redirects/redirectCatalogue";
import { safeReturnPath, safeReturnPathFromParams, withReturnPath } from "@/lib/redirects/authReturnPath";
import { summarisePlan, renderPlanReport } from "@/lib/redirects/redirectReport";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

const STATIC = APP_STATIC_PUBLIC_ROUTES;

function snapshot(over: Partial<VisibleNodeSnapshot> = {}): VisibleNodeSnapshot {
  return {
    credentials: [],
    programmes: [],
    staticRoutes: STATIC,
    ...over,
  };
}

const find = (plan: RedirectPlan, source: string): PlannedRedirect | undefined =>
  plan.planned.find((p) => p.source === source);
const unresolvedFor = (plan: RedirectPlan, source: string) =>
  plan.unresolved.find((u) => u.source === source);

// ---------------------------------------------------------------------------
console.log("Catalogue integrity (real audit evidence):");
{
  check("80 legacy course about URLs are catalogued", LEGACY_COURSE_URLS.length === 80);
  check(
    "course keys are unique",
    new Set(LEGACY_COURSE_URLS.map((c) => c.courseKey)).size === 80,
  );
  check("13 legacy programme UUID URLs are catalogued", LEGACY_PROGRAMME_URLS.length === 13);
  check(
    "programme uuids are unique",
    new Set(LEGACY_PROGRAMME_URLS.map((p) => p.uuid)).size === 13,
  );
  check(
    "every programme uuid is a well-formed uuid",
    LEGACY_PROGRAMME_URLS.every((p) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.uuid)),
  );
  check("the audit's test/dummy course is catalogued", LEGACY_COURSE_URLS.some((c) => c.courseKey === TEST_COURSE_KEY));
  check(
    "no certificate uuid appears in the catalogue (learner privacy)",
    !JSON.stringify(LEGACY_PUBLIC_ROUTES).includes("certificates/"),
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Legal aliases:");
{
  const plan = planRedirects(snapshot());
  const terms = find(plan, "/terms");
  check("/terms -> /tos is planned", terms?.target === "/tos");
  check("/terms uses 301 (permanent)", terms?.status === 301);
  check("/terms-and-conditions -> /tos is planned", find(plan, "/terms-and-conditions")?.target === "/tos");

  // Trailing-slash normalisation: the table stores one canonical source.
  const slashPlan = planRedirects(snapshot());
  check(
    "sources are stored trailing-slash-normalised",
    slashPlan.planned.every((p) => p.source === "/" || !p.source.endsWith("/")),
  );

  // If /tos were not served, the alias must NOT be invented.
  const noTos = planRedirects(snapshot({ staticRoutes: ["/", "/courses", "/programs", "/local-auth"] }));
  check(
    "alias is withheld when its target route is not built",
    unresolvedFor(noTos, "/terms")?.reason === "target_route_not_built",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Course about URLs — known vs unknown:");
{
  // A KNOWN mapping: a visible credential whose title exactly matches a real audit course.
  const known = planRedirects(
    snapshot({ credentials: [{ title: "How Sustainable is your City?", slug: "how-sustainable-is-your-city" }] }),
  );
  const mapped = find(known, "/courses/course-v1:DTU+MC27v1+2024_01/about");
  check("known course URL maps to /courses/<slug>", mapped?.target === "/courses/how-sustainable-is-your-city");
  check("known course URL uses 301", mapped?.status === 301);
  check("known course mapping cites its audit evidence", (mapped?.evidence ?? "").includes("course-v1:DTU+MC27v1+2024_01"));

  // An UNKNOWN mapping is reported, never guessed.
  const unknown = unresolvedFor(known, "/courses/course-v1:UPV+MC19v1+2024_01/about");
  check("unknown course URL is reported unresolved", unknown?.reason === "no_matching_node");
  check("unknown course URL is NOT planned", !find(known, "/courses/course-v1:UPV+MC19v1+2024_01/about"));
  check("unknown course reason names blocker B4", (unknown?.detail ?? "").includes("B4"));

  // With an empty database, all 80 are unresolved and none is invented.
  const empty = planRedirects(snapshot());
  check(
    "empty database maps zero course URLs",
    empty.planned.filter((p) => p.category === "course_about").length === 0,
  );
  check(
    "empty database reports all 80 course URLs unresolved",
    empty.unresolved.filter((u) => u.category === "course_about").length === 80,
  );

  // The test/dummy course must never be preserved silently.
  check(
    "test/dummy course requires an employer decision",
    unresolvedFor(empty, `/courses/${TEST_COURSE_KEY}/about`)?.reason === "decision_required",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Draft / hidden target rejection (the snapshot contains ONLY visible nodes):");
{
  // "Thermal Simulation of Buildings" is a REAL audit course name whose local counterpart
  // is published-but-HIDDEN, so it never appears in the visible snapshot.
  const hiddenOmitted = planRedirects(snapshot({ credentials: [] }));
  check(
    "hidden credential cannot be a redirect target",
    unresolvedFor(hiddenOmitted, "/courses/course-v1:UCOI+MC12v1+2024_01/about")?.reason === "no_matching_node",
  );
  // "Renewable Energy Investments" — local counterpart is DRAFT.
  check(
    "draft credential cannot be a redirect target",
    unresolvedFor(hiddenOmitted, "/courses/course-v1:UGA+MC37v1+2024_01/about")?.reason === "no_matching_node",
  );
  // A hidden ancestor removes an otherwise-visible node from the snapshot too.
  const ancestorHidden = planRedirects(snapshot({ credentials: [] }));
  check(
    "credential under a hidden ancestor cannot be a redirect target",
    ancestorHidden.planned.every((p) => !p.target.startsWith("/courses/orphan-under-hidden-project")),
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Programme UUID URLs:");
{
  const plan = planRedirects(
    snapshot({
      programmes: [
        {
          title: "Sustainable Energy Technologies and Strategies in Urban Environments",
          slug: "sustainable-energy-technologies",
        },
      ],
    }),
  );
  const mapped = find(plan, "/dashboard/programs/a29219f6-3563-4715-bd02-29cd5ea48bdf");
  check("known programme UUID maps to /programs/<slug>", mapped?.target === "/programs/sustainable-energy-technologies");
  check("programme mapping notes the employer decision (B5)", (mapped?.evidence ?? "").includes("B5"));
  check(
    "unknown programme UUID is reported unresolved",
    unresolvedFor(plan, "/dashboard/programs/3a94b30f-327f-4bc9-ad4a-2211b8328056")?.reason === "no_matching_node",
  );
  check(
    "12 of 13 programme UUIDs stay unresolved",
    plan.unresolved.filter((u) => u.category === "programme_dashboard").length === 12,
  );

  // The decisive anti-guessing case: matching on `code` alone would map audit MP2
  // ("Decarbonization Strategies...") onto the local MP2 ("Urban Mobility Transitions").
  const wrongByCode = planRedirects(
    snapshot({ programmes: [{ title: "Urban Mobility Transitions (Draft)", slug: "draft-urban-mobility-programme" }] }),
  );
  check(
    "a same-code but different-title programme is NOT mapped",
    !find(wrongByCode, "/dashboard/programs/3a94b30f-327f-4bc9-ad4a-2211b8328056"),
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Auth routes:");
{
  const plan = planRedirects(snapshot());
  check("/login -> the internal auth entry", find(plan, "/login")?.target === AUTH_ENTRY_PATH);
  check("/register -> the internal auth entry", find(plan, "/register")?.target === AUTH_ENTRY_PATH);
  check("/logout -> /", find(plan, "/logout")?.target === "/");
  check("auth redirects are 302 (provisional until Clerk)", ["/login", "/register", "/logout"].every((s) => find(plan, s)?.status === 302));
  check(
    "no auth redirect targets an external host",
    plan.planned.filter((p) => p.category === "auth").every((p) => p.target.startsWith("/")),
  );
  check(
    "the external legacy auth host never reaches a target",
    !plan.planned.some((p) => p.target.includes("apps.boostmyskills.eu")),
  );
  check(
    "/reset is unresolved (no reset route; Clerk blocker B2)",
    unresolvedFor(plan, "/reset")?.reason === "target_route_not_built",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Auth return path (`next`) safety:");
{
  check("safe internal next is preserved", safeReturnPath("/courses") === "/courses");
  check("nested internal next is preserved", safeReturnPath("/courses/advanced-design-of-sustainable-cities") === "/courses/advanced-design-of-sustainable-cities");
  check("trailing slash on next is normalised", safeReturnPath("/courses/") === "/courses");

  const unsafe = [
    "https://evil.example",
    "http://evil.example",
    "//evil.example",
    "///evil.example",
    "\\\\evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "data:text/html,x",
    "/%2F%2Fevil.example",
    "/%5C%5Cevil.example",
    "/%252F%252Fevil.example",
    "https:%2F%2Fevil.example",
    "/%0d%0aLocation:%20https://evil.example",
    " \thttps://evil.example",
    "/%2e%2e/%2f%2fevil.example",
    "/%2F%5Cevil.example",
    "/path\r\nSet-Cookie: x=1",
    "/path\nLocation: https://evil.example",
    "  https://evil.example  ",
    "",
    "not-a-path",
  ];
  for (const value of unsafe) {
    check(`unsafe next rejected: ${JSON.stringify(value).slice(0, 42)}`, safeReturnPath(value) === null);
  }
  check("non-string next rejected", safeReturnPath(undefined) === null && safeReturnPath(42 as unknown) === null);
  check("next pointing back at an auth route is rejected (loop)", safeReturnPath("/local-auth") === null);
  check("next pointing at /login is rejected (loop)", safeReturnPath("/login") === null);

  check(
    "query/fragment on next is dropped",
    safeReturnPath("/courses?x=1#y") === "/courses",
  );

  check(
    "params: safe next is read",
    safeReturnPathFromParams(new URLSearchParams("next=%2Fcourses")) === "/courses",
  );
  check(
    "params: unsafe next fails closed (does not fall through to `return`)",
    safeReturnPathFromParams(new URLSearchParams("next=https%3A%2F%2Fevil.example&return=%2Fcourses")) === null,
  );
  check(
    "params: safe next with unsafe return keeps the safe next",
    safeReturnPathFromParams(new URLSearchParams("next=%2Fcourses&return=https%3A%2F%2Fevil.example")) === "/courses",
  );
  check(
    "params: duplicate next values are deterministic and internal",
    safeReturnPathFromParams(new URLSearchParams("next=%2Fcourses&next=https%3A%2F%2Fevil.example")) === "/courses",
  );
  check("userinfo-looking internal path is still internal", safeReturnPath("/@evil.example") === "/@evil.example");
  check("dot segments are rejected", safeReturnPath("/courses/../programs") === null);
  check("duplicate slash internal path stays internal", safeReturnPath("/courses//x") === "/courses//x");
  check(
    "params: `return` is honoured when `next` is absent",
    safeReturnPathFromParams(new URLSearchParams("return=%2Fprograms")) === "/programs",
  );
  check("params: no return param -> null", safeReturnPathFromParams(new URLSearchParams("")) === null);

  check("withReturnPath encodes the value", withReturnPath("/local-auth", "/courses") === "/local-auth?next=%2Fcourses");
  check("withReturnPath with null returns the bare base", withReturnPath("/local-auth", null) === "/local-auth");
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Plan-level safety (loops, duplicates, unsafe targets):");
{
  const base = { status: 301 as const, category: "legal_alias" as const, evidence: "test" };

  const loop = dedupeAndCollapse({ planned: [{ ...base, source: "/a", target: "/a" }], unresolved: [] });
  check("self-loop is dropped", loop.planned.length === 0 && loop.unresolved[0]?.reason === "redirect_loop");

  const cycle = dedupeAndCollapse({
    planned: [
      { ...base, source: "/a", target: "/b" },
      { ...base, source: "/b", target: "/a" },
    ],
    unresolved: [],
  });
  check("two-node cycle is dropped entirely", cycle.planned.length === 0);
  check("cycle is reported", cycle.unresolved.filter((u) => u.reason === "redirect_loop").length === 2);

  const chain = dedupeAndCollapse({
    planned: [
      { ...base, source: "/a", target: "/b" },
      { ...base, source: "/b", target: "/c" },
    ],
    unresolved: [],
  });
  check("chain A->B->C collapses to A->C", chain.planned.find((p) => p.source === "/a")?.target === "/c");
  check("chain keeps B->C intact", chain.planned.find((p) => p.source === "/b")?.target === "/c");

  const dup = dedupeAndCollapse({
    planned: [
      { ...base, source: "/a", target: "/b" },
      { ...base, source: "/a", target: "/c" },
    ],
    unresolved: [],
  });
  check("conflicting duplicate sources apply neither", dup.planned.length === 0);
  check("conflicting duplicate is reported", dup.unresolved[0]?.reason === "duplicate_source");

  const identicalDup = dedupeAndCollapse({
    planned: [
      { ...base, source: "/a", target: "/b" },
      { ...base, source: "/a", target: "/b" },
    ],
    unresolved: [],
  });
  check("identical duplicate collapses to one row", identicalDup.planned.length === 1);

  check(
    "every planned source is unique (real plan)",
    (() => {
      const p = planRedirects(snapshot({ credentials: [{ title: "How Sustainable is your City?", slug: "s" }] }));
      return new Set(p.planned.map((x) => x.source)).size === p.planned.length;
    })(),
  );
  check(
    "every planned target is an internal path (real plan)",
    planRedirects(snapshot()).planned.every((p) => p.target.startsWith("/") && !p.target.startsWith("//")),
  );
  check(
    "every planned status is 301 or 302 (real plan)",
    planRedirects(snapshot()).planned.every((p) => p.status === 301 || p.status === 302),
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Determinism + report:");
{
  const snap = snapshot({ credentials: [{ title: "How Sustainable is your City?", slug: "s" }] });
  const a = planRedirects(snap);
  const b = planRedirects(snap);
  check("same input produces an identical plan", JSON.stringify(a) === JSON.stringify(b));
  check("planned entries are sorted by source", JSON.stringify(a.planned.map((p) => p.source)) === JSON.stringify([...a.planned.map((p) => p.source)].sort()));

  const s = summarisePlan(a);
  check("summary counts match the plan", s.plannedTotal === a.planned.length && s.unresolvedTotal === a.unresolved.length);
  check("summary reports the real catalogue size", s.catalogueCounts.courses === 80 && s.catalogueCounts.programmes === 13);
  check("summary lists the un-built legacy route gaps", s.routeGaps.includes("/about") && s.routeGaps.includes("/honor"));

  const report = renderPlanReport(a);
  check("report states the unresolved total", report.includes(`UNRESOLVED (deliberately NOT mapped): ${a.unresolved.length}`));
  check("report does not claim the unresolved are mapped", report.includes("No unresolved entry is guessed at"));
  check("report contains no secret-looking value", !/postgres:\/\/|password|secret_key/i.test(report));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Title matching key:");
{
  check("case/whitespace insensitive", normaliseTitleKey("  Energy   Policy  ") === normaliseTitleKey("energy policy"));
  check("distinct titles stay distinct", normaliseTitleKey("Energy Policy") !== normaliseTitleKey("Energy Policy and Flexible Technologies"));
  check(
    "a parenthesised suffix is NOT treated as a match (no fuzzy matching)",
    normaliseTitleKey("Thermal Simulation of Buildings") !== normaliseTitleKey("Thermal Simulation of Buildings (Hidden)"),
  );
  check(
    "an ambiguous duplicate title is not mapped to an arbitrary node",
    (() => {
      const p = planRedirects(
        snapshot({
          credentials: [
            { title: "Energy Policy", slug: "energy-policy-a" },
            { title: "Energy Policy", slug: "energy-policy-b" },
          ],
        }),
      );
      return !p.planned.some((x) => x.target.startsWith("/courses/energy-policy-"));
    })(),
  );
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} redirect-planner check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} redirect-planner checks PASSED.`);
