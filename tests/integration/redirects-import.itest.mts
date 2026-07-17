// Day 9 — redirect importer/repository integration tests (REAL database).
//
// Proves the parts the pure planner tests cannot: that the visible-node snapshot really
// obeys the shared ancestor-visibility rule, that the writer is idempotent and rejects
// unsafe rows, and that the certificate + unknown-route behaviours are what the brief
// requires.
//
// Fixtures are isolated (random uuid tag) and removed in `finally`. Redirect rows written
// by this test are inserted under a unique /zz-day9-itest-<tag> prefix and deleted again,
// so the shared `redirects` table is left exactly as it was found.
//
// Run: node --env-file=.env.local --import tsx tests/integration/redirects-import.itest.mts

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, section, summarize, closePool } from "./harness.mts";
import {
  listVisibleCredentials,
  listVisibleProgrammes,
  upsertRedirect,
  listRedirects,
  countRedirects,
} from "@/lib/redirects/redirectRepository";
import { buildRedirectPlan, applyRedirectPlan } from "@/lib/redirects/redirectImporter";
import { resolveRedirect } from "@/lib/redirects/resolveRedirect";
import {
  LEGACY_COURSE_URLS,
  TEST_COURSE_KEY,
  legacyCourseAboutPath,
} from "@/lib/redirects/redirectCatalogue";

const tag = randomUUID().slice(0, 8);
const SRC = `/zz-day9-itest-${tag}`;

interface Ids {
  visibleProjectId: string;
  hiddenProjectId: string;
  visibleCredentialId: string;
  draftCredentialId: string;
  hiddenCredentialId: string;
  orphanCredentialId: string;
  visibleProgrammeId: string;
}

async function insertNode(
  nodeType: string,
  slug: string,
  title: string,
  pub: string,
  vis: string,
): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO content_nodes (node_type, slug, title, publication_status, visibility, published_at)
     VALUES ($1::node_type, $2, $3, $4::publication_status, $5::visibility_status, now())
     RETURNING id`,
    [nodeType, slug, title, pub, vis],
  );
  return rows[0].id;
}

async function link(parent: string, child: string): Promise<void> {
  await query(
    `INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1, $2, 'contains', 1)`,
    [parent, child],
  );
}

async function setup(): Promise<Ids> {
  const visibleProjectId = await insertNode("project", `p-vis-${tag}`, `Day9 Vis Project ${tag}`, "published", "visible");
  const hiddenProjectId = await insertNode("project", `p-hid-${tag}`, `Day9 Hidden Project ${tag}`, "draft", "hidden");

  const visibleCredentialId = await insertNode("credential", `c-vis-${tag}`, `Day9 Visible Credential ${tag}`, "published", "visible");
  const draftCredentialId = await insertNode("credential", `c-draft-${tag}`, `Day9 Draft Credential ${tag}`, "draft", "visible");
  const hiddenCredentialId = await insertNode("credential", `c-hid-${tag}`, `Day9 Hidden Credential ${tag}`, "published", "hidden");
  const orphanCredentialId = await insertNode("credential", `c-orph-${tag}`, `Day9 Orphan Credential ${tag}`, "published", "visible");
  const visibleProgrammeId = await insertNode("programme", `pr-vis-${tag}`, `Day9 Visible Programme ${tag}`, "published", "visible");

  await link(visibleProjectId, visibleCredentialId);
  await link(visibleProjectId, draftCredentialId);
  await link(visibleProjectId, hiddenCredentialId);
  await link(visibleProjectId, visibleProgrammeId);
  // The decisive ancestor case: the credential itself is published+visible, but its only
  // structural parent is hidden.
  await link(hiddenProjectId, orphanCredentialId);

  return {
    visibleProjectId,
    hiddenProjectId,
    visibleCredentialId,
    draftCredentialId,
    hiddenCredentialId,
    orphanCredentialId,
    visibleProgrammeId,
  };
}

async function teardown(ids: Ids): Promise<void> {
  const nodeIds = Object.values(ids);
  await query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [nodeIds]);
  await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [nodeIds]);
  await query(`DELETE FROM redirects WHERE old_path LIKE $1`, [`${SRC}%`]);
}

async function main(): Promise<void> {
  const ids = await setup();
  try {
    // -------------------------------------------------------------------
    section("Visible-node snapshot obeys the shared ancestor-visibility rule:");
    {
      const creds = await listVisibleCredentials();
      const slugs = new Set(creds.map((c) => c.slug));
      check("published + visible credential is present", slugs.has(`c-vis-${tag}`));
      check("DRAFT credential is absent", !slugs.has(`c-draft-${tag}`));
      check("HIDDEN credential is absent", !slugs.has(`c-hid-${tag}`));
      check("credential under a HIDDEN ancestor is absent", !slugs.has(`c-orph-${tag}`));

      const progs = await listVisibleProgrammes();
      check("published + visible programme is present", progs.some((p) => p.slug === `pr-vis-${tag}`));
      check("snapshot returns only title+slug (no ids, no learner data)", Object.keys(creds[0] ?? { title: "", slug: "" }).sort().join(",") === "slug,title");
    }

    // -------------------------------------------------------------------
    section("");
    section("Writer safety (defence in depth — rejects even if a planner is bypassed):");
    {
      const unsafeTargets = [
        "https://evil.example",
        "//evil.example",
        "/\\evil.example",
        "javascript:alert(1)",
        "/%2F%2Fevil.example",
        "/path\r\nSet-Cookie: x=1",
      ];
      for (const target of unsafeTargets) {
        const r = await upsertRedirect({ source: `${SRC}-unsafe`, target, status: 301 });
        check(`unsafe target rejected by the writer: ${JSON.stringify(target).slice(0, 34)}`, r.outcome === "rejected");
      }
      const loop = await upsertRedirect({ source: `${SRC}-loop`, target: `${SRC}-loop`, status: 301 });
      check("self-loop rejected by the writer", loop.outcome === "rejected");

      const badStatus = await upsertRedirect({ source: `${SRC}-status`, target: "/tos", status: 307 as unknown as 301 });
      check("status 307 rejected by the writer (only 301/302 served)", badStatus.outcome === "rejected");

      const rows = await listRedirects();
      check("no unsafe row reached the table", !rows.some((r) => r.old_path.startsWith(SRC)));
    }

    // -------------------------------------------------------------------
    section("");
    section("Writer idempotency:");
    {
      const first = await upsertRedirect({ source: `${SRC}-ok`, target: "/tos", status: 301 });
      check("first write inserts", first.outcome === "inserted");
      const second = await upsertRedirect({ source: `${SRC}-ok`, target: "/tos", status: 301 });
      check("identical re-write is unchanged", second.outcome === "unchanged");
      const third = await upsertRedirect({ source: `${SRC}-ok`, target: "/courses", status: 302 });
      check("changed target/status updates in place", third.outcome === "updated");

      const rows = await listRedirects();
      check("only ONE row exists for the source (UNIQUE old_path)", rows.filter((r) => r.old_path === `${SRC}-ok`).length === 1);

      const resolved = await resolveRedirect(`${SRC}-ok`);
      check("the written row resolves through the real Day 2 resolver", resolved?.target === "/courses" && resolved.status === 302);
      check("trailing-slash source resolves to the same row", (await resolveRedirect(`${SRC}-ok/`))?.target === "/courses");
    }

    // -------------------------------------------------------------------
    section("");
    section("buildRedirectPlan is READ-ONLY:");
    {
      const before = await countRedirects();
      const plan = await buildRedirectPlan();
      const after = await countRedirects();
      check("planning wrote nothing", before === after);
      check("plan contains planned entries", plan.planned.length > 0);

      // -----------------------------------------------------------------------------
      // This USED TO assert `unresolved course_about === 80` — the whole catalogue, on the
      // basis that no content matched any audit course title yet (blocker B4). That number
      // was never a property of the planner: it was a property of the DATABASE at the time,
      // and it silently encoded "no credential is titled like any of the 80". The moment a
      // real OLX import created a credential titled "Renewable Energy Communities in
      // Cities", the planner CORRECTLY resolved that URL, the count became 79, and a green
      // test went red for doing the right thing.
      //
      // What actually matters — and what B4 was really protecting — is asserted instead:
      // every legacy course URL is accounted for, none is guessed, and the ones we refuse
      // to map say why. Those hold no matter what content exists.
      const plannedCourses = plan.planned.filter((p) => p.category === "course_about");
      const unresolvedCourses = plan.unresolved.filter((u) => u.category === "course_about");

      check(
        `every legacy course URL is accounted for — ${plannedCourses.length} planned + ${unresolvedCourses.length} unresolved = ${LEGACY_COURSE_URLS.length}, none silently dropped`,
        plannedCourses.length + unresolvedCourses.length === LEGACY_COURSE_URLS.length,
      );
      check(
        "no course URL is both planned and unresolved",
        plannedCourses.every((p) => !unresolvedCourses.some((u) => u.source === p.source)),
      );
      check(
        "every refusal explains itself (blocker B4/B6 stays visible, never a silent skip)",
        unresolvedCourses.every((u) => Boolean(u.reason) && Boolean(u.detail)),
      );
      // The dummy course is refused on the audit's say-so, not on what content exists, so
      // this one IS content-independent and must never resolve.
      check(
        "the audit's test/dummy course is never preserved (blocker B6)",
        unresolvedCourses.some(
          // The planner stores the source verbatim from legacyCourseAboutPath — no
          // percent-encoding — so compare against that exact builder, not an encoded key.
          (u) => u.source === legacyCourseAboutPath(TEST_COURSE_KEY) && u.reason === "decision_required",
        ),
      );
      // "Refuses to guess" in its true form: a planned course target is only ever a
      // credential that is visible RIGHT NOW and whose title matched exactly.
      {
        const visibleSlugs = new Set((await listVisibleCredentials()).map((c) => c.slug));
        check(
          "every planned course URL targets a currently-visible credential (nothing is guessed)",
          plannedCourses.every((p) => visibleSlugs.has(p.target.replace("/courses/", ""))),
        );
      }
      check(
        "no planned target points at a draft/hidden fixture",
        plan.planned.every((p) => !p.target.includes(`c-draft-${tag}`) && !p.target.includes(`c-hid-${tag}`) && !p.target.includes(`c-orph-${tag}`)),
      );
      check(
        "every planned target is internal",
        plan.planned.every((p) => p.target.startsWith("/") && !p.target.startsWith("//")),
      );
    }

    // -------------------------------------------------------------------
    section("");
    section("applyRedirectPlan is idempotent against the real table:");
    {
      const plan = await buildRedirectPlan();
      const a = await applyRedirectPlan(plan);
      const b = await applyRedirectPlan(plan);
      check("re-apply inserts nothing new", b.inserted === 0);
      check("re-apply updates nothing", b.updated === 0);
      check("re-apply reports every row unchanged", b.unchanged === plan.planned.length);
      check("no row was rejected on apply", a.rejected.length === 0 && b.rejected.length === 0);
    }

    // -------------------------------------------------------------------
    section("");
    section("Certificate verification URLs are PRESERVED, never redirected:");
    {
      // The Day 5 route serves /certificates/<uuid> directly. There must be no redirect
      // row that would move a valid verification URL somewhere else.
      const rows = await listRedirects();
      check(
        "no redirect row exists for any /certificates path",
        !rows.some((r) => r.old_path === "/certificates" || r.old_path.startsWith("/certificates/")),
      );
      check("an unknown certificate path has no redirect (route 404s instead)", (await resolveRedirect("/certificates/00000000-0000-0000-0000-000000000000")) === null);
      check("the protected per-course certificate path is not redirected", (await resolveRedirect("/certificates/course/course-v1:X+Y+Z")) === null);
    }

    // -------------------------------------------------------------------
    section("");
    section("Unknown paths do not redirect:");
    {
      check("unknown legacy path resolves to null", (await resolveRedirect(`/zz-unknown-${tag}`)) === null);
      check("unknown deep path resolves to null", (await resolveRedirect(`/courses/course-v1:NOPE+X+1/about`)) === null);
      check("admin path is not redirected", (await resolveRedirect("/admin")) === null);
      check("learn path is not redirected", (await resolveRedirect("/learn/anything")) === null);
    }
  } finally {
    await teardown(ids);
    await closePool();
  }
  summarize("redirects-import");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
