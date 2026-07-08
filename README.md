# BoostMySkills — Local MVP (Day 1: database-backed learner catalogue)

A clean, local, database-backed Next.js app that proves the **learner read path**:
catalogue pages (`/courses`, `/courses/[slug]`, `/programs`) rendered from
**PostgreSQL** with ancestor-aware visibility enforced in the database layer.

Day 1 deliberately does **not** include auth, enrolment, the course player, MCQ
scoring, certificates, OLX, or migration. Those come on later days.

## Architecture (intentionally simple)

```
Application/
  app/                     Next.js App Router pages
    page.tsx               home / hero
    courses/page.tsx       /courses      (published micro-credentials)
    courses/[slug]/page.tsx/courses/:slug (credential detail + sections)
    programs/page.tsx      /programs     (published micro-programmes)
    globals.css            BoostMySkills-style theme (green, rounded cards)
  components/learner/       SiteHeader, SiteFooter, CourseCard, ProgramCard, MediaPlaceholder
  lib/db/
    pool.ts                shared pg Pool
    content.ts             repository read functions (ancestor-aware visibility)
  db/
    migrations/001_core_schema.sql   lean core schema (content_nodes + content_links + core tables)
    seeds/day1_seed.sql              synthetic seed proving visibility rules
  scripts/                 migrate.mjs, seed.mjs, wait-for-db.mjs
  tests/visibility.check.mjs         repository-level visibility checks
  docker-compose.yml       local postgres:16 (host port 5433)
  .env.example             placeholder config (copy to .env.local)
```

**Content model.** A single `content_nodes` table holds every node type
(`project | programme | credential | section | subsection | unit`). Edges live in
`content_links`: `contains` (structural tree, drives visibility) and `includes`
(programme → credential membership).

**Visibility rule.** A node is public only when it is `published` + `visible` +
not deleted **and** every `contains` ancestor is too. This is enforced in SQL
(recursive CTE in `lib/db/content.ts`), so a published credential under a hidden
project never reaches the learner pages.

## Prerequisites

- Node.js 20+ (tested on v24)
- Docker (for the local PostgreSQL container)

> Host port **5433** is used for Postgres to avoid clashing with any native
> PostgreSQL already listening on 5432.

## Day 1 demo script

```bash
cd Application
cp .env.example .env.local          # first time only (placeholder dev creds)

# 1. Start local PostgreSQL
npm install
npm run db:up                        # docker compose up -d  (postgres:16 on :5433)
npm run db:wait                      # wait until it accepts connections

# 2. Run migrations  -> creates schema_migrations + core schema
npm run migrate

# 3. Run the seed     -> loads synthetic catalogue (published/draft/hidden)
npm run seed

# 4. Start the app
npm run dev                          # http://localhost:3000
```

Then in the browser:

5. Open **http://localhost:3000/courses**
6. Only the published micro-credential **MC01 — Advanced Design of Sustainable
   Cities** appears ("Viewing 1 course").
7. Confirm the **draft** (MC02), **hidden** (MC03), and **ancestor-hidden**
   (MC90, published but under a hidden project) credentials are **not** listed.
   Their detail URLs return **404**:
   - `/courses/renewable-energy-investments-draft` → 404
   - `/courses/hidden-thermal-simulation` → 404
   - `/courses/orphan-under-hidden-project` → 404
8. Open **http://localhost:3000/courses/advanced-design-of-sustainable-cities** —
   the detail page shows Context & overview, Learning objectives, `Course Number:
   MC01 | RES4CITY`, and the four published Sections (the hidden section is
   excluded).
9. Open **http://localhost:3000/programs**
10. The published micro-programme **MP1** appears, listing only its published
    included credential (**MC01**); the hidden MC03 is excluded, and the draft
    programme (MP2) is not listed.
11. All of this is served from PostgreSQL — see "Prove data comes from the DB".

### Prove data comes from the DB (not hardcoded)

```bash
# Hide MC01 directly in the database...
docker exec -i bms-local-db psql -U boostmyskills -d boostmyskills_local \
  -c "UPDATE content_nodes SET visibility='hidden' WHERE code='MC01';"
# ...reload /courses -> now "Viewing 0 courses". Set it back:
docker exec -i bms-local-db psql -U boostmyskills -d boostmyskills_local \
  -c "UPDATE content_nodes SET visibility='visible' WHERE code='MC01';"
```

## Automated checks

```bash
npm run check      # 13 repository-level visibility checks (published/draft/hidden/ancestor)
npm run lint
npm run typecheck
npm run build
```

## Useful commands

| Command | Purpose |
|---|---|
| `npm run db:up` / `npm run db:down` | start / stop the Postgres container |
| `npm run migrate` | apply pending SQL migrations (tracked in `schema_migrations`) |
| `npm run seed` | (re)load the Day 1 seed (idempotent — truncates + reinserts) |
| `npm run check` | run visibility checks against the seeded DB |
| `docker exec -it bms-local-db psql -U boostmyskills -d boostmyskills_local` | open psql inside the container |

## Notes / safety

- No real secrets are committed. `.env.example` holds placeholders; `.env` and
  `.env*.local` are git-ignored.
- `db/seeds/day1_seed.sql` is synthetic dev data only (fake UUIDs, `*.test`
  emails) — never run it against production.
- Seed accounts: `admin@boostmyskills.test`, `learner@boostmyskills.test`
  (no auth wired up on Day 1).
