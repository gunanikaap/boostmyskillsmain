# Day 2 — Start Review (safe repo review before coding)

_Generated at the start of Day 2. Read-only inspection only; no code changed to produce this._

## Repository location (important correction)

The Day 2 brief expected the git worktree at `D:\boostmyskillsmain`. **It is not.** The
git worktree is **`D:\boostmyskillsmain\Application`**. The root `D:\boostmyskillsmain`
is a non-git container that also holds read-only reference material (`docs/`, `database/`,
`audit/`, `Scope Documents/`, `olx_samples/`, `openedx_mongo_prod/`, `Existing Code Repo/`).

All Day 2 work happens inside `Application/`. Day 2 docs are written to
`Application/docs/ai-findings/` (inside the repo, so they are committed/tagged with the code).
The existing 10-day plan docs live in the **root** `docs/` folder and are read-only reference.

## Git state (Application/)

- **Current branch:** `day1-ui-cleanup-stabilise`
- **Working tree:** clean (nothing to commit) ✅
- **HEAD:** `ebe0cf9` "fix header course update loop"
- **Day 1 tag:** `day1-local-db-foundation` at `a1e8d1e` (exists ✅)
- Commits since the Day 1 tag (all on the current branch): `8735219` UI parity checkpoint,
  `90916b1` stale UI cleanup, `ebe0cf9` header fix. So the current branch = Day 1 DB
  foundation **plus** UI-parity cleanup.
- **Branches:** `day1-ui-cleanup-stabilise` (current), `day1-ui-parity-live-site`, `main`.
- **Remote:** `origin` → `https://github.com/gunanikaap/boostmyskillsmain.git` (fetched; no pull needed — up to date with `origin/day1-ui-cleanup-stabilise`).
- **Decision (confirmed with user):** Day 2 branches off `day1-ui-cleanup-stabilise`.

## Is Day 1 complete?

Yes — Day 1 appears complete and healthy:
- Schema migration applied, DB seeded, local Postgres reachable.
- Learner pages (`/`, `/courses`, `/courses/[slug]`, `/programs`) are DB-backed with
  ancestor-aware visibility enforced in SQL.

## Stack / conventions

- Next.js 15 App Router + TypeScript, plain CSS (no Tailwind), `pg`, npm.
- **No `src/` directory.** Top-level `app/`, `lib/`, `components/`. Path alias `@/*` → `./*`.
  (The brief's suggested `src/server/auth/...` paths are adapted to `lib/auth/...` to match
  the repo. Modules that must be node-testable use **relative** imports, not `@/`, so the
  `.mjs` test runner can import them.)
- Scripts (`package.json`): `dev, build, start, lint, typecheck, db:up, db:down, db:wait,
  migrate, seed, test`/`check`. **No** `db:migrate`/`db:seed` names — the real names are
  `migrate` and `seed`. Tests are node scripts run with `--env-file=.env.local`; **no Jest/
  Playwright** installed.

## Routes already present

- `/` (`app/page.tsx`) — DB-backed landing (trending programmes).
- `/courses` (`app/courses/page.tsx`) — published credentials.
- `/courses/[slug]` — credential detail + published sections.
- `/programs` (`app/programs/page.tsx`) — published programmes.
- No `/admin`, no auth routes yet.

## Database (already migrated + seeded, Postgres on host port **5433**)

- Migration: `db/migrations/001_core_schema.sql` (single Day 1 migration).
- Seed: `db/seeds/day1_seed.sql`.
- Live DB check: `content_nodes = 13`, `users = { admin: 1, learner: 1 }`, `redirects = 0`.
- **Key finding — no schema change needed for Day 2:**
  - `users` table already exists with `role user_role ('admin' | 'learner')`, `is_active`,
    `deleted_at`. Seed already provides `admin@boostmyskills.test` (Ada Admin) and
    `learner@boostmyskills.test` (Leo Learner). Local auth can use these directly — **no new
    seed users required.**
  - `redirects` table already exists: `old_path` (UNIQUE), `new_path`, `redirect_type`
    (CHECK 301/302/307/308, default 301), `is_active`, `created_at`. It is empty, so Day 2
    only needs to **add rows** (additive seed) — **no new migration.**
  - `day1_seed.sql` TRUNCATEs `content_*`, `users`, `enrollments`, `progress_records`,
    `assessment_attempts`, `certificates` — but **not** `redirects`/`settings`, so an
    additive redirect seed survives re-seeding.

## Files that MUST NOT be touched (Day 1 preservation)

- `db/migrations/001_core_schema.sql` (historical migration — never edit)
- `db/seeds/day1_seed.sql` (Day 1 seed — do not rewrite)
- `lib/db/content.ts`, `lib/db/pool.ts` (visibility SQL / pool — leave the ancestor CTE alone)
- `app/courses/*`, `app/programs/*`, `app/page.tsx`, `app/layout.tsx` learner data flow
- `scripts/migrate.mjs`, `scripts/seed.mjs`
- `tests/visibility.check.mjs`

## Proposed Day 2 files to add/change

**Add (auth adapter — `lib/auth/`):**
- `types.ts` — `CurrentUser`, `Role`, `AuthProvider`.
- `getCurrentUser.ts` — provider dispatch; local driver reads a dev-only cookie selector.
- `localAuth.ts` — local-fallback driver; **fails closed in production**.
- `clerkAuth.ts` — documented stub (no `@clerk/nextjs` import; package/keys absent).
- `adminAccess.ts` — framework-agnostic DB role verification (node-testable, relative imports).
- `requireAdmin.ts` — Next wrapper: `getCurrentUser()` → DB role re-check → redirect `/forbidden` on denial.

**Add (admin + auth routes):**
- `app/admin/layout.tsx` (calls `requireAdmin()`), `app/admin/page.tsx` (dashboard shell).
- `app/forbidden/page.tsx` (403 message).
- `app/local-auth/page.tsx` (dev-only user switcher; disabled in production).
- `app/tos/page.tsx` (redirect destination), `app/terms/page.tsx` (resolves `/terms` → `/tos`).

**Add (redirects — `lib/redirects/`):**
- `validateRedirectTarget.ts` (pure; blocks external/protocol-relative/open redirects).
- `resolveRedirect.ts` / `getRedirectBySourcePath.ts` (DB-backed, relative imports).

**Add (seed + tests):**
- `db/seeds/day2_redirects_seed.sql` (additive; `/terms`→`/tos`, legacy course path→new slug).
- `scripts/seed-redirects.mjs` + `seed:redirects` npm script (day1 seed untouched).
- `tests/admin-guard.check.mjs`, `tests/redirects.check.mjs`.

**Change (minimal):**
- `components/learner/SiteHeader.tsx` — point Sign in / Register placeholders at `/local-auth`.
- `.env.example` — add `AUTH_PROVIDER` + blank Clerk key placeholders (no secrets).
- `package.json` — add `seed:redirects` (+ optional `test:auth` / `test:redirects`) scripts.
- `.env.local` (gitignored, local only) — set `AUTH_PROVIDER=local`.

## Risks / blockers before implementation

- **True 403 vs redirect:** App Router server components can't cleanly emit a 403 status, and
  Edge middleware can't run the `pg` DB role check. Plan: enforce server-side in the admin
  layout via `requireAdmin()` and **redirect to `/forbidden`** on denial (documented choice).
  A global redirect-resolver catch-all in middleware is **deferred to Day 9** (documented
  connection point); `/terms` is wired through the resolver via a Node-runtime page for the demo.
- **Clerk not installed** (`@clerk/nextjs` absent, no keys). Day 2 ships a documented stub;
  full Clerk is a later day. Must not add a hard import that breaks the build.
- **Local auth must fail closed in production** and must never trust a client-supplied role —
  `requireAdmin()` always re-reads `users.role` from the DB.
- **Node `.ts` import in tests:** tests are `.mjs`; will rely on Node 24 type-stripping to
  import the real TS resolver/auth logic, with relative (non-`@/`) imports. Verified during
  Phase 7; fall back to plain-JS modules if stripping misbehaves.

## Read-only checks run to produce this review

`git status/branch/remote/log/tag`, `git fetch --all --tags`, directory listings, file reads
of schema/seed/db-layer/pages/scripts/tests, `docker ps`, and a single read-only DB count query.
No writes, no resets, no destructive git.
