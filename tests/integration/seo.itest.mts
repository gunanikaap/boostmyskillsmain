// Day 9 — sitemap.xml / robots.txt tests (REAL database).
//
// Drives the REAL builders (lib/seo/buildSitemap.ts) against real fixtures. app/sitemap.ts
// and app/robots.ts are one-line wrappers around exactly these functions, so this asserts
// what would actually be served — not a reimplementation.
//
// The decisive tests are the exclusion ones: a draft, a hidden, and a published-but-
// hidden-ancestor credential must never reach the sitemap. Advertising unpublished content
// to a crawler is not retractable.
//
// Run: node --env-file=.env.local --import tsx tests/integration/seo.itest.mts

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, section, summarize, closePool } from "./harness.mts";
import { buildSitemapEntries as sitemap, buildRobots as robots } from "@/lib/seo/buildSitemap";
import { resolveSiteUrl, absoluteUrl, LOCAL_FALLBACK_SITE_URL } from "@/lib/seo/siteUrl";
import { isDisallowedPath, DISALLOWED_PREFIXES } from "@/lib/seo/publicRoutes";

const tag = randomUUID().slice(0, 8);

interface Ids {
  visibleProjectId: string;
  hiddenProjectId: string;
  visibleCredentialId: string;
  draftCredentialId: string;
  hiddenCredentialId: string;
  orphanCredentialId: string;
  visibleProgrammeId: string;
  draftProgrammeId: string;
}

async function insertNode(nodeType: string, slug: string, title: string, pub: string, vis: string): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO content_nodes (node_type, slug, title, publication_status, visibility, published_at)
     VALUES ($1::node_type, $2, $3, $4::publication_status, $5::visibility_status, now()) RETURNING id`,
    [nodeType, slug, title, pub, vis],
  );
  return rows[0].id;
}
async function link(parent: string, child: string): Promise<void> {
  await query(`INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1, $2, 'contains', 1)`, [parent, child]);
}

async function setup(): Promise<Ids> {
  const visibleProjectId = await insertNode("project", `seo-p-vis-${tag}`, `SEO Vis Project ${tag}`, "published", "visible");
  const hiddenProjectId = await insertNode("project", `seo-p-hid-${tag}`, `SEO Hidden Project ${tag}`, "draft", "hidden");

  const visibleCredentialId = await insertNode("credential", `seo-c-vis-${tag}`, `SEO Visible ${tag}`, "published", "visible");
  const draftCredentialId = await insertNode("credential", `seo-c-draft-${tag}`, `SEO Draft ${tag}`, "draft", "visible");
  const hiddenCredentialId = await insertNode("credential", `seo-c-hid-${tag}`, `SEO Hidden ${tag}`, "published", "hidden");
  const orphanCredentialId = await insertNode("credential", `seo-c-orph-${tag}`, `SEO Orphan ${tag}`, "published", "visible");
  const visibleProgrammeId = await insertNode("programme", `seo-pr-vis-${tag}`, `SEO Visible Programme ${tag}`, "published", "visible");
  const draftProgrammeId = await insertNode("programme", `seo-pr-draft-${tag}`, `SEO Draft Programme ${tag}`, "draft", "hidden");

  await link(visibleProjectId, visibleCredentialId);
  await link(visibleProjectId, draftCredentialId);
  await link(visibleProjectId, hiddenCredentialId);
  await link(visibleProjectId, visibleProgrammeId);
  await link(visibleProjectId, draftProgrammeId);
  await link(hiddenProjectId, orphanCredentialId); // visible node, hidden ancestor

  return {
    visibleProjectId, hiddenProjectId, visibleCredentialId, draftCredentialId,
    hiddenCredentialId, orphanCredentialId, visibleProgrammeId, draftProgrammeId,
  };
}

async function teardown(ids: Ids): Promise<void> {
  const nodeIds = Object.values(ids);
  await query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [nodeIds]);
  await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [nodeIds]);
}

async function main(): Promise<void> {
  const ids = await setup();
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    // -------------------------------------------------------------------
    section("SITE_URL handling:");
    {
      delete process.env.NEXT_PUBLIC_SITE_URL;
      check("unset -> safe local fallback", resolveSiteUrl() === LOCAL_FALLBACK_SITE_URL);

      process.env.NEXT_PUBLIC_SITE_URL = "https://boostmyskills.eu";
      check("configured value is used", resolveSiteUrl() === "https://boostmyskills.eu");

      process.env.NEXT_PUBLIC_SITE_URL = "https://boostmyskills.eu/some/path?x=1";
      check("only the ORIGIN is kept", resolveSiteUrl() === "https://boostmyskills.eu");

      process.env.NEXT_PUBLIC_SITE_URL = "https://user:pass@boostmyskills.eu";
      check("embedded credentials fall back", resolveSiteUrl() === LOCAL_FALLBACK_SITE_URL);

      process.env.NEXT_PUBLIC_SITE_URL = "javascript:alert(1)";
      check("a non-http(s) scheme falls back", resolveSiteUrl() === LOCAL_FALLBACK_SITE_URL);

      process.env.NEXT_PUBLIC_SITE_URL = "not a url";
      check("junk falls back", resolveSiteUrl() === LOCAL_FALLBACK_SITE_URL);

      process.env.NEXT_PUBLIC_SITE_URL = "   ";
      check("blank falls back", resolveSiteUrl() === LOCAL_FALLBACK_SITE_URL);

      process.env.NEXT_PUBLIC_SITE_URL = "https://boostmyskills.eu";
      check("absoluteUrl builds an absolute url", absoluteUrl("/courses") === "https://boostmyskills.eu/courses");
      check("absoluteUrl handles root without a trailing slash", absoluteUrl("/") === "https://boostmyskills.eu");
    }

    // -------------------------------------------------------------------
    section("");
    section("Sitemap — inclusion:");
    process.env.NEXT_PUBLIC_SITE_URL = "https://boostmyskills.eu";
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    const paths = urls.map((u) => new URL(u).pathname);
    {
      check("home is included", paths.includes("/"));
      check("/courses is included", paths.includes("/courses"));
      check("/programs is included", paths.includes("/programs"));
      check("/tos is included", paths.includes("/tos"));
      check("a published+visible credential is included", paths.includes(`/courses/seo-c-vis-${tag}`));
      check("a published+visible programme is included", paths.includes(`/programs/seo-pr-vis-${tag}`));
      check("the Day 1 seeded visible credential is included", paths.includes("/courses/advanced-design-of-sustainable-cities"));
    }

    // -------------------------------------------------------------------
    section("");
    section("Sitemap — EXCLUSION (the rule that matters):");
    {
      check("a DRAFT credential is excluded", !paths.includes(`/courses/seo-c-draft-${tag}`));
      check("a HIDDEN credential is excluded", !paths.includes(`/courses/seo-c-hid-${tag}`));
      check("a credential under a HIDDEN ANCESTOR is excluded", !paths.includes(`/courses/seo-c-orph-${tag}`));
      check("a DRAFT programme is excluded", !paths.includes(`/programs/seo-pr-draft-${tag}`));
      check("the seeded hidden credential is excluded", !paths.includes("/courses/hidden-thermal-simulation"));
      check("the seeded draft credential is excluded", !paths.includes("/courses/renewable-energy-investments-draft"));
      check("the seeded orphan-under-hidden-project is excluded", !paths.includes("/courses/orphan-under-hidden-project"));

      check("NO /admin url", !paths.some((p) => p.startsWith("/admin")));
      check("NO /account url", !paths.some((p) => p.startsWith("/account")));
      check("NO /learn url", !paths.some((p) => p.startsWith("/learn")));
      check("NO /api url", !paths.some((p) => p.startsWith("/api")));
      check("NO import route", !paths.some((p) => p.includes("/imports")));
      check("NO export route", !paths.some((p) => p.includes("/export")));
      check("NO admin jobs route", !paths.some((p) => p.includes("/jobs")));
      check("NO raw storage route", !paths.some((p) => p.startsWith("/local-storage")));
      check("NO migration report route", !paths.some((p) => p.includes("migration")));
      check("NO certificate index or verification url", !paths.some((p) => p.startsWith("/certificates")));
      check("NO dev auth switcher", !paths.some((p) => p.startsWith("/local-auth")));
      check("NO legacy redirect entry point", !paths.some((p) => ["/login", "/register", "/logout"].includes(p) || p.startsWith("/dashboard")));
      check("no sitemap url is a disallowed path", !paths.some(isDisallowedPath));
    }

    // -------------------------------------------------------------------
    section("");
    section("Sitemap — well-formedness:");
    {
      check("every url is absolute", urls.every((u) => u.startsWith("https://boostmyskills.eu/") || u === "https://boostmyskills.eu"));
      check("every url parses", urls.every((u) => { try { new URL(u); return true; } catch { return false; } }));
      check("no duplicate urls", new Set(urls).size === urls.length);
      check("no url contains a database uuid", !urls.some((u) => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(u)));
      check("no url carries a query string", !urls.some((u) => u.includes("?")));
      check("priorities are within range", entries.every((e) => e.priority === undefined || (e.priority >= 0 && e.priority <= 1)));
      check("home has the highest priority", entries.find((e) => e.url === "https://boostmyskills.eu")?.priority === 1);

      // The sitemap must follow SITE_URL, not hard-code an origin.
      process.env.NEXT_PUBLIC_SITE_URL = "https://uat.example.org";
      const uat = await sitemap();
      check("sitemap origin follows NEXT_PUBLIC_SITE_URL", uat.every((e) => e.url.startsWith("https://uat.example.org")));
      process.env.NEXT_PUBLIC_SITE_URL = "https://boostmyskills.eu";
    }

    // -------------------------------------------------------------------
    section("");
    section("Robots:");
    {
      const r = robots();
      const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
      const disallow = (rules?.disallow ?? []) as string[];
      const allow = (rules?.allow ?? []) as string[];

      check("applies to every user agent", rules?.userAgent === "*");
      check("sitemap url is present", r.sitemap === "https://boostmyskills.eu/sitemap.xml");
      check("sitemap url follows SITE_URL", String(r.sitemap).startsWith(resolveSiteUrl()));

      check("/courses is allowed", allow.includes("/courses"));
      check("/programs is allowed", allow.includes("/programs"));
      check("root is allowed", allow.includes("/"));
      check("/tos is allowed", allow.includes("/tos"));

      for (const prefix of ["/admin", "/account", "/learn", "/api", "/local-storage", "/certificates"]) {
        check(`${prefix} exact path is disallowed`, disallow.includes(prefix));
        check(`${prefix}/ children are disallowed`, disallow.includes(`${prefix}/`));
      }
      check("every disallowed prefix is published in robots", DISALLOWED_PREFIXES.every((p) => disallow.includes(p) && disallow.includes(`${p}/`)));

      // robots.txt is world-readable: it must not leak anything.
      const text = JSON.stringify(r);
      check("robots contains no secret", !/password|secret|api[_-]?key|postgres:\/\//i.test(text));
      check("robots contains no filesystem path", !/[A-Za-z]:\\|\.local-storage|node_modules/.test(text));
      check("robots does not block /courses", !disallow.some((d) => d === "/courses/" || d === "/courses"));
      check("robots does not block /programs", !disallow.some((d) => d === "/programs/" || d === "/programs"));
    }

    // -------------------------------------------------------------------
    section("");
    section("Sitemap and robots agree:");
    {
      const r = robots();
      const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
      const disallow = (rules?.disallow ?? []) as string[];
      const conflicting = paths.filter((p) => disallow.some((d) => p.startsWith(d.replace(/\/$/, "")) && p !== "/"));
      check("no sitemap url is disallowed by robots", conflicting.length === 0);
    }

    // -------------------------------------------------------------------
    section("");
    section("isDisallowedPath:");
    {
      check("matches an exact prefix", isDisallowedPath("/admin"));
      check("matches a child path", isDisallowedPath("/admin/imports/new"));
      check("does not match a lookalike prefix", !isDisallowedPath("/administration-guide"));
      check("does not match public content", !isDisallowedPath("/courses/some-slug"));
      check("normalises a missing leading slash", isDisallowedPath("admin/x"));
      check("certificates verification is treated as non-indexable", isDisallowedPath("/certificates/abc"));
    }
  } finally {
    if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    await teardown(ids);
    await closePool();
  }
  summarize("seo");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
