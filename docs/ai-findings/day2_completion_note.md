# Day 2 — Completion Note

**Day 2 mission:** a safe auth/admin guard foundation, local-auth fallback for demos,
server-side admin protection, a protected admin dashboard shell, a redirect resolver skeleton
with tests, without disturbing Day 1.

## Repo / branch / commit

- **Worktree:** `D:\boostmyskillsmain\Application` (the root `D:\boostmyskillsmain` is not a repo).
- **Branch:** `day2-auth-admin-redirects` (branched off `day1-ui-cleanup-stabilise`).
- **Base commit:** `ebe0cf9` (Day 1 tag `day1-local-db-foundation` at `a1e8d1e`).
- **Day 2 commits:** `9dd2f65` (initial Day 2 work) + a Codex-fix commit
  `Fix redirect target validation hardening` (see the "Codex fix pass" section).
- **Final tag (non-ambiguous):** `day2-auth-admin-redirects-ready` (local only; **not pushed**).
  The old ambiguous tag `day2-auth-admin-redirects` (same name as the branch) was removed locally.

## Summary of Day 2 changes

1. **Auth adapter foundation** (`lib/auth/`) with an `AUTH_PROVIDER` switch (`local` | `clerk`),
   a dev-only local-fallback driver, and a documented Clerk **stub** (Clerk not installed yet).
2. **Server-side admin guard** — `requireAdmin()` re-checks `users.role` in the database on every
   request. Gates the new `/admin` area; denies anonymous + learner via redirect to `/forbidden`.
3. **Protected admin dashboard shell** at `/admin` (+ layout gate), showing the current admin and
   placeholder links for future days (Content, Programmes, OLX Import, Reports, Settings).
4. **Local demo user switcher** at `/local-auth` (dev only; **404 in production**).
5. **Redirect resolver skeleton** (`lib/redirects/`) with open-redirect protection, an additive
   Day 2 redirect seed, `/terms → /tos` wired through the resolver, and a `/tos` destination page.
6. **Tests** — new service-level suites for the admin guard and the redirect resolver, plus the
   Day 1 visibility regression (all green).
7. **Learner UI alignment** — header "Sign in" / "Register for free" now point at `/local-auth`.

## Files changed

**Added — auth adapter (`lib/auth/`)**
- `types.ts` — `CurrentUser`, `Role`, `AuthProvider`.
- `roles.ts` — pure `authorizeAdmin()` / `isAdminRole()` (no value imports; test-imported as real code).
- `adminAccess.ts` — DB lookups `findActiveUserByEmail` / `findActiveUserById` (authoritative role source).
- `localAuth.ts` — local-fallback driver; reads a cookie **email selector**; **fails closed in production**.
- `clerkAuth.ts` — Clerk driver **stub** (`isClerkConfigured`, `getClerkUser`); never imports `@clerk/nextjs`.
- `getCurrentUser.ts` — `resolveAuthProvider()` + provider dispatch.
- `requireAdmin.ts` — server-side gate; redirects to `/forbidden`.

**Added — redirects (`lib/redirects/`)**
- `validateRedirectTarget.ts` — pure `validateRedirectTarget` / `normalizeSourcePath` / `toResolvedRedirect`.
- `resolveRedirect.ts` — DB layer `getRedirectBySourcePath` / `resolveRedirect`.

**Added — routes / pages**
- `app/admin/layout.tsx`, `app/admin/page.tsx`, `app/admin/admin.css`.
- `app/forbidden/page.tsx`.
- `app/local-auth/page.tsx` (dev-only switcher; server actions set/clear the cookie).
- `app/terms/route.ts` (route handler → resolver → 301), `app/tos/page.tsx`.

**Added — seed / scripts / tests**
- `db/seeds/day2_redirects_seed.sql` (additive; idempotent).
- `scripts/seed-redirects.mjs`.
- `tests/admin-guard.check.mjs`, `tests/redirects.check.mjs`.
- `docs/ai-findings/day2_start_review.md`, `docs/ai-findings/day2_completion_note.md`.

**Changed (minimal)**
- `components/learner/SiteHeader.tsx` — Sign in / Register → `/local-auth` (was `href="#"`).
- `package.json` — added `seed:redirects`, `test:auth`, `test:redirects`, `test:all`.
- `.env.example` — added `AUTH_PROVIDER` + blank Clerk key placeholders (**no secrets**).
- `.env.local` (git-ignored) — added `AUTH_PROVIDER=local` for local dev.

## Day 1 preservation results

- **No Day 1 files rewritten.** `001_core_schema.sql`, `day1_seed.sql`, `lib/db/content.ts`,
  `lib/db/pool.ts`, learner pages, `migrate.mjs`, `seed.mjs`, `visibility.check.mjs` untouched.
- **No new migration** — the Day 1 schema already had both `users` (with `role`) and `redirects`.
- **Day 1 visibility regression: all 13 checks PASS.** `/courses`, `/programs`, `/courses/[slug]`
  still DB-backed; draft/hidden content and ancestor-hidden content still excluded.
- Verified live: `/courses` → 200, `/programs` → 200 (dev and production).

## Auth adapter behavior

- `AUTH_PROVIDER=local` → local driver (dev). `AUTH_PROVIDER=clerk` → Clerk stub (returns no user).
- Default when unset: `local` in development, `clerk` in production (an unconfigured production
  never silently uses the local fallback).
- **Production protection from local auth:** `getLocalUser()` returns `null` whenever
  `NODE_ENV=production`, regardless of the cookie, and logs
  `"[auth] AUTH_PROVIDER=local is disabled in production — denying access (fail closed)."`
  **Verified** with `next start` (production) + a forged admin cookie: `/admin` → 307 `/forbidden`,
  `/local-auth` → 404.

## How local auth works

- The cookie `bms_local_user` stores only an **email selector** — never a role.
- `getCurrentUser()` (local) loads that user from the DB; `requireAdmin()` independently re-loads
  by id and authorizes on `users.role`. **A client-supplied/forged role is never trusted.**
- Local auth is a **dev convenience, not a security boundary**: in dev, anyone can pick any seeded
  user (that is the point of a demo switcher). Real security comes from (a) fail-closed in
  production and (b) authoritative DB-role checks. Production identity will be Clerk.

## How to demo anonymous / learner / admin

Prereqs: `npm run db:up` (Postgres on **5433**), `npm run migrate`, `npm run seed`,
`npm run seed:redirects`, then `npm run dev`.

- **Anonymous:** open `/admin` with no cookie → redirected to `/forbidden`.
- **Learner:** visit `/local-auth`, choose **Leo Learner**, then open `/admin` → `/forbidden`.
- **Admin:** visit `/local-auth`, choose **Ada Admin**, then open `/admin` → dashboard showing
  "Signed in as Ada Admin [admin] — admin@boostmyskills.test".
- Header "Sign in" / "Register for free" both link to `/local-auth`.

## requireAdmin() implementation summary

`requireAdmin()` = `getCurrentUser()` → if null, redirect `/forbidden` (anonymous) →
re-load the user by id from the DB (`findActiveUserById`) → `authorizeAdmin(dbUser)` (active +
`role === 'admin'`) → if false, redirect `/forbidden` (learner / inactive / missing) → else return
the user. It is reusable by admin pages, route handlers, and (later) server actions.

## /admin denial + success behavior (verified live)

| Actor | `/admin` result |
|-------|-----------------|
| Anonymous | **307 → /forbidden** |
| Learner (cookie) | **307 → /forbidden** |
| Admin (cookie) | **200** — dashboard with admin identity |
| Admin cookie in **production** | **307 → /forbidden** (local auth fails closed) |

**403 vs redirect (documented choice):** App Router server components can't cleanly emit a 403
status, and Edge middleware can't run the `pg` role check, so denial is a **server-side redirect to
`/forbidden`** enforced in the admin layout before any admin markup is produced. `/forbidden`
renders a "403 — Forbidden" page (HTTP 200). The denial itself is fully server-side.

## Redirect resolver summary

- Table: the **existing** Day 1 `redirects` (`old_path` U, `new_path`, `redirect_type` 301/302/307/308,
  `is_active`). Day 2 only **adds rows** (additive seed) — no schema change.
- `resolveRedirect(path)` = normalize source → SELECT active row → `toResolvedRedirect`. It only
  honors **301/302**, and it **re-validates the target** (`validateRedirectTarget`) as defense in
  depth, so an unsafe row can never produce an open redirect.
- `validateRedirectTarget` allows **internal absolute paths only**; it rejects external schemes
  (`http:`, `https:`, `javascript:`, `data:`, `mailto:`, `ftp:` …), protocol-relative `//host`,
  backslash tricks, control chars, and whitespace. External allowlisting is deliberately deferred.
- Seeded demo rows: `/terms → /tos` (301) and
  `/course/advanced-design-of-sustainable-cities → /courses/advanced-design-of-sustainable-cities` (301).

## Redirect route integration status

- **Integrated now:** `/terms` is wired through the resolver via `app/terms/route.ts` (Node runtime,
  honors the exact 301/302). **Verified live:** `/terms` → **301 → /tos** (dev and production).
- **Deferred to Day 9:** a global catch-all / middleware that routes *all* legacy paths through the
  resolver. It is intentionally not added on Day 2 to avoid a risky global interceptor, and because
  Next.js Edge middleware can't run the `pg`-based resolver. **Day 9 connection point:** add a
  Node-runtime middleware (or an `app/[...path]` catch-all) that calls `resolveRedirect(pathname)`
  and issues `NextResponse.redirect(target, status)` for a match, else falls through. The resolver
  + validator are already proven by the service tests, so Day 9 only wires the entry point.

## Tests added

- `tests/admin-guard.check.mjs` (`npm run test:auth`) — admin allowed; learner denied; anonymous
  denied; **forged 'admin' claim for a learner still denied (DB role wins)**; re-verify by id;
  inactive admin denied. Imports the real `authorizeAdmin` and mirrors `adminAccess`'s SQL.
- `tests/redirects.check.mjs` (`npm run test:redirects`) — `/terms → /tos` (301); legacy course
  path → new slug; trailing-slash normalization; unknown path → no redirect; **9 unsafe/open-redirect
  targets rejected**; unsafe/inactive/307 rows refused by `toResolvedRedirect`. Imports the real
  resolver core.
- Day 1 `tests/visibility.check.mjs` (`npm run test`) — unchanged, still passing (regression).

> Test approach: Node 24 strips TS types on import but does **not** resolve extensionless relative
> imports, so the security-critical logic lives in zero-value-import pure modules the `.mjs` tests
> import as **real code**; DB-touching wrappers are covered by mirroring their SQL (the established
> `visibility.check.mjs` pattern). Manual browser/HTTP verification covers the Next-only glue
> (`requireAdmin` redirect, route handler status, production fail-closed).

## Exact commands run and results

| Command | Result |
|---------|--------|
| `npm run test` (Day 1 visibility) | **PASS** (13/13) |
| `npm run test:auth` | **PASS** (all) |
| `npm run test:redirects` | **PASS** (all) |
| `npm run test:all` | **PASS**, exit 0 |
| `npm run typecheck` | **PASS**, exit 0 |
| `npm run lint` | **PASS**, 0 errors 0 warnings |
| `npm run build` | **PASS** (routes: `/admin`, `/forbidden`, `/local-auth`, `/terms`, `/tos` + Day 1) |
| `npm run seed:redirects` | **PASS** (2 rows) |
| Live HTTP (dev, :3001) | `/courses` 200, `/programs` 200, `/admin` anon/learner → 307 `/forbidden`, `/admin` admin → 200, `/terms` → 301 `/tos` |
| Live HTTP (prod, `next start`) | forged-admin `/admin` → 307 `/forbidden`, `/local-auth` → 404, `/courses` 200, `/terms` → 301 `/tos` |

`npm run migrate` was **not re-run** (schema already applied; no new migration this day — verified
`migrate` is a no-op against the existing schema). `npm run db:up` not needed (container already healthy).

## No-secret check result

- `git ls-files` shows **no `.env` and no `.env.local` tracked**; both remain git-ignored. Only
  `.env.example` is tracked, and it holds **placeholder dev values only** (blank Clerk keys).
- Secret-pattern scan over every file changed vs `HEAD` for these exact patterns produced
  **zero matches**: `CLERK_SECRET_KEY=<value>`, `AWS_ACCESS_KEY_ID=<value>`,
  `AWS_SECRET_ACCESS_KEY=<value>`, `BACKBLAZE`, `BEGIN … PRIVATE KEY`, `sk_live_`, `sk_test_`.
- No real secret values were printed at any point.

## Blockers / deferred items

- **Clerk not installed / no keys** → shipped a documented stub; full Clerk driver + `/sign-in`,
  `/sign-up`, lazy `clerkId→users` upsert are a later day.
- **Global redirect catch-all** deferred to Day 9 (connection point documented above).
- **True 403 status** for `/admin` not emitted (redirect to `/forbidden` instead) — documented rationale.

## Explicitly NOT built today (out of Day 2 scope)

Learner enrolment, programme fan-out, course player, section/subsection/unit builder, MCQ scoring,
certificate generation/PDF, OLX import/export, migration dry-run, analytics, password reset, email
verification, learner profile editing, UAT/production deployment, and the full redirect map.

## Codex fix pass (redirect hardening)

Codex verdict was **CONDITIONAL PASS**. One blocking finding plus one repo-hygiene note; both resolved.

**Blocking — encoded open-redirect / header-injection bypass.** `validateRedirectTarget` checked
only the raw string, so percent-encoded payloads slipped through: `/%2F%2Fevil.example`,
`/%5C%5Cevil.example`, `/%0d%0aLocation:%20https://evil.example`, and the double-encoded
`/%252F%252Fevil.example` were all wrongly accepted.

**Resolution** (`lib/redirects/validateRedirectTarget.ts`): the validator now applies the same
structural checks to the raw string **and to each percent-decoded form**, iterating up to 3 decode
passes (so single-, double-, and triple-encoded payloads are caught). Each form must: be non-empty,
contain no whitespace, no control chars (incl. CR/LF → blocks header injection), no backslash, not
start with `//`, not match a URI scheme, and start with exactly one `/`. `decodeURIComponent`
failures (malformed `%`) are rejected; anything still changing after the bounded passes is rejected.
`resolveRedirect` / `toResolvedRedirect` were unchanged — they already route through the validator,
so the DB path inherits the hardening (defense in depth: an unsafe row can never emit a redirect).
Safe internal paths with query strings and fragments (`/programs?tab=active`, `/tos#main`) still pass.

**Tests** (`tests/redirects.check.mjs`): added a "safe internal targets" block (incl. query/fragment)
and expanded the unsafe block to cover encoded slashes (`%2F`/`%2f`), encoded backslashes
(`%5C`/`%5c`), literal backslashes, encoded CRLF/`Set-Cookie` header injection, encoded tab/space/NUL
(`%09`/`%20`/`%00`), the double-encoded `%252F%252F`, and malformed `%`. Added two `toResolvedRedirect`
defense-in-depth checks for an encoded open-redirect row and an encoded-CRLF row. Existing tests
preserved (`/terms → /tos`, unknown path → no redirect, raw external/open redirects rejected).

**Non-blocking cleanups:** admin heading now reads the literal **"BoostMySkills Admin"**
(`app/admin/page.tsx`); this note updated.

**Commands re-run (via `npm.cmd`):** `seed:redirects` (2 rows), `test:redirects` (all pass, now
incl. all encoded cases), `test:auth`, `test`, `test:all` (exit 0), `typecheck` (0), `lint` (0),
`build` (0). No-secret check re-run — see above.

## Commit / Tag

- Initial Day 2 commit: `9dd2f65` — `Day 2 auth guards and redirect skeleton`.
- Codex-fix commit: `Fix redirect target validation hardening` (files: `lib/redirects/
  validateRedirectTarget.ts`, `tests/redirects.check.mjs`, `app/admin/page.tsx`, this note).
- **Final tag:** `day2-auth-admin-redirects-ready` (local; **not pushed**) at the fix HEAD. Resolve
  the exact hash with `git log -1 --format=%H day2-auth-admin-redirects-ready`. The old ambiguous
  tag `day2-auth-admin-redirects` was deleted locally to remove the branch/tag name clash.
