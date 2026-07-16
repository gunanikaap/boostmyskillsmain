// Day 9 — /sitemap.xml via the Next.js native `sitemap` convention.
//
// The live legacy site's sitemap.xml currently returns a PLACEHOLDER pointing at
// https://www.example.com/ and robots.txt returns 404 — both recorded as high-priority SEO
// issues in the 2026-06-30 audit, and both required by Scope section 9.
//
// Thin wrapper: the logic (and its tests) live in lib/seo/buildSitemap.ts.

import type { MetadataRoute } from "next";
import { buildSitemapEntries } from "@/lib/seo/buildSitemap";

// `pg` is Node-only, and the entry list must reflect live publication state.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildSitemapEntries();
}
