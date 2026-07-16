// Day 9 — sitemap + robots construction.
//
// The LOGIC lives here, in lib/, and app/sitemap.ts + app/robots.ts are thin wrappers that
// just re-export it. That follows the repository's existing separation (routes stay thin;
// services live under lib/ and are the thing tests drive), and it means the tests exercise
// the real builders directly rather than fighting the framework's module conventions.
//
// VISIBILITY: content comes from listPublishedCredentials()/listPublishedProgrammes() —
// the SAME functions /courses and /programs use, which apply the shared ancestor-visibility
// rule (VISIBLE_CTE). A draft, hidden, or hidden-ancestor node therefore cannot reach the
// sitemap. A second visibility rule here would be a second thing to get wrong, and the
// failure mode (advertising unpublished content to a crawler) is not retractable.

import type { MetadataRoute } from "next";
import { listPublishedCredentials, listPublishedProgrammes } from "@/lib/db/content";
import { absoluteUrl, resolveSiteUrl } from "./siteUrl";
import { DISALLOWED_PREFIXES, PUBLIC_STATIC_ROUTES, isDisallowedPath } from "./publicRoutes";

export async function buildSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];

  for (const route of PUBLIC_STATIC_ROUTES) {
    entries.push({
      url: absoluteUrl(route),
      changeFrequency: route === "/" || route === "/courses" ? "weekly" : "monthly",
      priority: route === "/" ? 1 : route === "/courses" ? 0.9 : 0.5,
    });
  }

  // A database failure must not 500 the sitemap: a sitemap temporarily missing its content
  // entries is recoverable on the next crawl, whereas an error page teaches a crawler the
  // URL is dead.
  let credentials: Awaited<ReturnType<typeof listPublishedCredentials>> = [];
  let programmes: Awaited<ReturnType<typeof listPublishedProgrammes>> = [];
  try {
    [credentials, programmes] = await Promise.all([listPublishedCredentials(), listPublishedProgrammes()]);
  } catch {
    return filterDisallowed(entries);
  }

  // `lastModified` is deliberately OMITTED. The Day 1 ContentNode type does not carry
  // updated_at, and widening that shared type (and the SELECTs behind /courses and
  // /programs) for an optional sitemap hint would be a wider change than the value earns.
  // The alternative — a second query carrying its own copy of the visibility rule — would
  // be worse: a second visibility authority that could drift from the catalogue.
  for (const c of credentials) {
    entries.push({ url: absoluteUrl(`/courses/${c.slug}`), changeFrequency: "monthly", priority: 0.8 });
  }
  for (const p of programmes) {
    entries.push({ url: absoluteUrl(`/programs/${p.slug}`), changeFrequency: "monthly", priority: 0.8 });
  }

  return filterDisallowed(entries);
}

/**
 * Belt and braces: never emit a URL that robots.txt disallows. If the two ever disagree the
 * sitemap yields — it is the document that ADVERTISES a URL.
 */
function filterDisallowed(entries: MetadataRoute.Sitemap): MetadataRoute.Sitemap {
  return entries.filter((e) => {
    try {
      return !isDisallowedPath(new URL(e.url).pathname);
    } catch {
      return false;
    }
  });
}

export function buildRobots(): MetadataRoute.Robots {
  const base = resolveSiteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        // Explicitly allow the public catalogue so no future Disallow can shadow it.
        allow: ["/", "/courses", "/courses/", "/programs", "/programs/", "/tos"],
        disallow: DISALLOWED_PREFIXES.flatMap((p) => [p, `${p}/`]),
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
