// Day 9 — /robots.txt via the Next.js native `robots` convention.
//
// The legacy site returns 404 for robots.txt — recorded as a high-priority SEO issue in the
// 2026-06-30 audit and required by Scope section 9.
//
// Thin wrapper: the logic (and its tests) live in lib/seo/buildSitemap.ts, which shares the
// disallow list with the sitemap so the two documents cannot contradict each other.

import type { MetadataRoute } from "next";
import { buildRobots } from "@/lib/seo/buildSitemap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return buildRobots();
}
