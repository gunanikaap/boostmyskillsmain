# Day 9 — SEO Notes (sitemap.xml + robots.txt)

**Date:** 2026-07-16

## 1. Why this was needed

From the 2026-06-30 live audit (`public-pages-and-links-codex-audit.md`):

> `https://boostmyskills.eu/sitemap.xml` returned a placeholder `https://www.example.com/` entry, which is a high-priority SEO issue.
> `https://boostmyskills.eu/robots.txt` returned 404.

Scope §9 requires: *"Generate a correct sitemap.xml and add robots.txt. The current sitemap contains placeholder content and robots.txt returns 404."*

## 2. What was added

| File | Role |
|---|---|
| `app/sitemap.ts` | `/sitemap.xml` — Next.js native `sitemap` convention. One-line wrapper. |
| `app/robots.ts` | `/robots.txt` — Next.js native `robots` convention. One-line wrapper. |
| `lib/seo/buildSitemap.ts` | The logic for both. Routes stay thin; services live in `lib/` (repo convention) and the tests drive these directly. |
| `lib/seo/publicRoutes.ts` | **One** declaration of public vs disallowed, shared by both documents. |
| `lib/seo/siteUrl.ts` | Safe absolute-origin resolution. |

## 3. `NEXT_PUBLIC_SITE_URL`, not `SITE_URL`

The brief suggests adding `SITE_URL`. Day 9 **reuses `NEXT_PUBLIC_SITE_URL`**, which already exists in `.env.example`, is already documented as *"a non-secret, optional base (e.g. https://boostmyskills.eu)"*, and is already used by `lib/certificates/verificationUrl.ts`.

Adding a second base-URL variable would create two sources of truth that could disagree — the certificate verification URL and the sitemap would then advertise **different origins for the same site**. That is a worse outcome than deviating from a suggested variable name, and the brief itself says to follow actual repository conventions.

**No `.env.example` change was needed** — the placeholder already exists.

**Resolution rules** (mirroring `verificationUrl.ts`): only an absolute `http`/`https` **origin** is accepted; a path/query is stripped to the origin; a bad scheme, junk, or blank falls back to `http://localhost:3000`. A sitemap **must** contain absolute URLs to be valid, so unlike the certificate path (which degrades to a site-relative path), this falls back to an explicit localhost origin rather than emitting a broken URL into a crawler-facing document.

## 4. Included in the sitemap

- `/` (priority 1), `/courses` (0.9), `/programs` (0.5), `/tos` (0.5)
- Every **published + visible** Micro Credential → `/courses/<slug>` (0.8)
- Every **published + visible** Micro Programme → `/programs/<slug>` (0.8)

Verified over real HTTP against the local database:

```
<loc>http://localhost:3000</loc>
<loc>http://localhost:3000/courses</loc>
<loc>http://localhost:3000/programs</loc>
<loc>http://localhost:3000/tos</loc>
<loc>http://localhost:3000/courses/advanced-design-of-sustainable-cities</loc>
<loc>http://localhost:3000/programs/sustainable-energy-technologies</loc>
```

Exactly the two visible content nodes. The seeded **draft**, **hidden**, and **hidden-ancestor** nodes are all absent.

## 5. Visibility — one authority, not two

Content comes from `listPublishedCredentials()` / `listPublishedProgrammes()` — **the same functions `/courses` and `/programs` use**, which apply the shared ancestor rule (`VISIBLE_CTE` in `lib/content/visibility.ts`).

This is deliberate. A second visibility rule for the sitemap would be a second thing to get wrong, and the failure mode — **advertising unpublished content to Google** — cannot be retracted once crawled. Excluded structurally, not by a filter someone could forget:

- draft content
- hidden content
- descendants of hidden ancestors

Proven against real fixtures: a draft credential, a hidden credential, a published+visible credential **whose only parent is hidden**, and a draft programme are all excluded.

## 6. Excluded / disallowed

`/admin` · `/account` · `/learn` · `/api` · `/local-storage` · `/certificates` · `/local-auth` · `/forbidden` · `/maintenance` · `/login` · `/register` · `/logout` · `/dashboard`

This covers everything the brief lists: admin, account, private learner routes, API routes, import routes (`/admin/imports`), export routes, admin jobs, raw OLX and storage internals (`/local-storage`), and migration tools/reports (which are CLI-only and have **no route at all**).

The Day 9 legacy-redirect entry points (`/login`, `/register`, `/logout`, `/dashboard`) are disallowed because they are **redirects, not content** — advertising them would invite crawlers to index a 302 hop instead of the destination.

### Certificate URLs — public by link, never indexed

`/certificates/<uuid>` is **deliberately disallowed**, and this is the brief's *"unless explicitly approved for indexing"* resolved as **NOT approved**.

An issued certificate stays publicly viewable after logout — that is the entire point of verification, and it is preserved (§8). But **a certificate names a real learner**. An indexed certificate would make a person's credential discoverable by searching their name, which is a privacy harm nobody asked for and which the learner never consented to. Disallowing it keeps every existing verification link working for anyone who holds it, while not advertising it to the world.

Approval to index certificates should come from the employer **and** be checked against the privacy policy before it is ever changed.

## 7. robots.txt — served output (real HTTP)

```
User-Agent: *
Allow: /
Allow: /courses
Allow: /courses/
Allow: /programs
Allow: /programs/
Allow: /tos
Disallow: /admin
Disallow: /admin/
Disallow: /account
Disallow: /account/
Disallow: /learn
Disallow: /learn/
Disallow: /api
Disallow: /api/
Disallow: /local-storage
Disallow: /local-storage/
Disallow: /certificates
Disallow: /certificates/
Disallow: /local-auth
Disallow: /local-auth/
Disallow: /forbidden
Disallow: /forbidden/
Disallow: /maintenance
Disallow: /maintenance/
Disallow: /login
Disallow: /login/
Disallow: /register
Disallow: /register/
Disallow: /logout
Disallow: /logout/
Disallow: /dashboard
Disallow: /dashboard/

Host: http://localhost:3000
Sitemap: http://localhost:3000/sitemap.xml
```

(`localhost:3000` is the documented fallback because `NEXT_PUBLIC_SITE_URL` is unset locally. Setting it to `https://boostmyskills.eu` produces that origin throughout — asserted by test.)

The public catalogue is **explicitly allowed** so no future `Disallow` can shadow it: `/courses`, `/courses/`, `/programs`, `/programs/`, `/tos` and `/`. Tests assert `/courses` and `/programs` are not blocked.

## 8. `/courses` and `/programs` are not broken

Confirmed over real HTTP (dev server): `/` 200 · `/courses` 200 · `/programs` 200 · `/tos` 200 · `/courses/advanced-design-of-sustainable-cities` 200 · `/programs/sustainable-energy-technologies` 200.

## 9. The two documents cannot contradict each other

Both read the **same** `DISALLOWED_PREFIXES` list, and the sitemap additionally filters its own output through `isDisallowedPath()`. If the two ever disagreed, the sitemap yields — it is the document that *advertises* a URL. A test asserts no sitemap URL is disallowed by robots.

## 10. Information disclosure

`robots.txt` is world-readable, so a `Disallow` line **advertises that a path exists**. Every prefix listed is either already publicly known (`/admin`, `/account`) or is a route family whose existence is not sensitive. None names a file, a key, an internal host, or a filesystem path. Tests assert robots contains no secret and no filesystem path.

## 11. No secrets, no learner data

Neither document contains a secret, a connection string, a filesystem path, or any learner data. Asserted by test.

## 12. Tests

`tests/integration/seo.itest.mts` — **68 checks** (`npm run itest:seo`), wired into `npm run verify:all`.

Coverage: SITE_URL configured/unset/path/bad-scheme/junk/blank/embedded-credentials · inclusion of home, catalogue, `/tos`, published content · exclusion of draft, hidden, hidden-ancestor, admin, account, learn, api, imports, exports, jobs, storage, migration, certificates, dev auth, redirect entry points · absolute URLs · no duplicates · no uuids · no query strings · priority range · origin follows SITE_URL · robots allow/disallow/sitemap-url · robots does not block the catalogue · no secrets · sitemap and robots agree · `isDisallowedPath` prefix semantics (including that `/administration-guide` is **not** matched by `/admin`).

## 13. Observations for the employer (not Day 9 defects)

1. **Four legacy pages are live but do not exist here:** `/about`, `/contact`, `/privacy`, `/cookie_policy` all return **200 on the legacy site**. Scope §9 requires them to be preserved. They are **not** in the sitemap and **not** redirected anywhere, because inventing a target would send a real visitor to the wrong page. **They must be built before go-live** — a content deliverable, not a redirect one.
2. **`/honor`** is live (200) on the legacy site but is absent from the Scope §9 preserve list (blocker B7).
3. **`/certificates/<invalid-uuid>` returns HTTP 200** with a safe "not found" page (pre-existing Day 5 behaviour). It leaks no learner data. A hard 404 would be more conventional, but since `/certificates` is robots-disallowed there is no SEO consequence, and changing Day 5 is out of Day 9 scope.
4. **`lastModified` is omitted** from sitemap entries. The Day 1 `ContentNode` type carries no `updated_at`, and widening that shared type (and the SELECTs behind `/courses`/`/programs`) for an optional hint would exceed the narrow-diff rule. The alternative — a second query with its own copy of the visibility rule — would be worse.
