// scripts/seed-sample-content.mts
//
// Seeds the "BoostMySkills Sustainability Catalogue — Version 1" sample pack:
// 2 Projects, 10 Micro Credentials (3 sections x 1 subsection x 2 units each),
// and 4 Micro Programmes. ADDITIVE and IDEMPOTENT — it never truncates, never
// resets, and never touches a row it did not create.
//
// Run: npm run seed:sample-content
// Prereq: npm run migrate, and npm run seed:all (day1_seed.sql TRUNCATEs the
// content tables, so it must run BEFORE this, never after).
//
// HOW IDEMPOTENCY IS ACHIEVED
//   * Every node id is DETERMINISTIC (data/sample-content/sustainability-v1/ids.ts),
//     so a second run collides on the primary key and UPDATEs in place instead of
//     inserting a duplicate.
//   * Links upsert on the existing UNIQUE (parent_id, child_id, relation) index.
//   * Link pruning (below) is restricted to edges where BOTH ends are sample-pack
//     nodes, so an admin's own credential hung under a sample project, or a sample
//     credential pulled into an admin's programme, is never unlinked.
//   * The whole pack runs in ONE transaction (lib/db/tx.ts) and self-validates its
//     counts before COMMIT, so a failed run cannot leave half-linked content.
//
// WHAT IT DELIBERATELY DOES NOT DO
//   * No audit_events. audit_events is the ADMIN action log; recordAuditEvent()
//     requires a real actor_id FK. Seed content is not pretending to have been
//     created by a human admin, and no existing seed writes audit rows either.
//   * No migration, no new dependency, no change to any historical seed.

import { withTransaction, type Queryable } from "@/lib/db/tx";
import { pool } from "@/lib/db/pool";
import {
  SAMPLE_PACK,
  SAMPLE_PACK_MARKER,
  SAMPLE_PACK_ID,
  SAMPLE_ATTEMPT_LIMIT,
  SAMPLE_PASS_MARK,
  AUTHOR,
  ORGANISATION,
  PROJECT_CODE,
  type CredentialDef,
  type UnitDef,
} from "@/data/sample-content/sustainability-v1";
import { sectionId, subsectionId, unitId } from "@/data/sample-content/sustainability-v1/ids";

// --- 0. Prove the database target is the expected LOCAL one ----------------

const EXPECTED = { host: "localhost", port: "5433", database: "boostmyskills_local" };

function assertLocalTarget(): void {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error("DATABASE_URL is not set (run via: npm run seed:sample-content).");
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL is not a parsable URL.");
  }
  const host = u.hostname;
  const port = u.port;
  const database = u.pathname.replace(/^\//, "");

  // Credentials are NEVER printed — only these three fields.
  console.log(`> target host=${host} port=${port} database=${database}`);

  const looksLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (!looksLocal || database !== EXPECTED.database || port !== EXPECTED.port) {
    throw new Error(
      `REFUSING TO SEED. This script only ever runs against the local dev database ` +
        `(${EXPECTED.host}:${EXPECTED.port}/${EXPECTED.database}). ` +
        `Got host=${host} port=${port} database=${database}.`,
    );
  }
}

// --- helpers ---------------------------------------------------------------

type Row = Record<string, unknown>;

interface LinkSpec {
  parent: string;
  child: string;
  relation: "contains" | "includes";
  position: number;
}

/** Every node id this pack owns — the blast radius of every write below. */
function packNodeIds(): string[] {
  const ids: string[] = [
    ...SAMPLE_PACK.projects.map((p) => p.id),
    ...SAMPLE_PACK.programmes.map((p) => p.id),
  ];
  for (const c of SAMPLE_PACK.credentials) {
    ids.push(c.id);
    const cn = credNumber(c);
    c.sections.forEach((s, si) => {
      ids.push(sectionId(cn, si + 1));
      s.subsections.forEach(() => ids.push(subsectionId(cn, si + 1)));
      s.subsections.forEach((sub) => {
        sub.units.forEach((_u, ui) => ids.push(unitId(cn, si + 1, ui + 1)));
      });
    });
  }
  return [...new Set(ids)];
}

/** Credential ordinal (1..10) recovered from its deterministic uuid. */
function credNumber(c: CredentialDef): number {
  const tail = c.id.split("-").pop() ?? "0";
  return Number(tail);
}

function unitMetadata(u: UnitDef): Row {
  if (u.kind === "reading") {
    return {
      ...SAMPLE_PACK_MARKER,
      unit_type: "reading",
      reading: {
        title: u.readingTitle,
        html: u.html,
        // No assets: this pack ships no binary files, so it creates no `files` rows.
        assets: [],
      },
    };
  }
  return {
    ...SAMPLE_PACK_MARKER,
    unit_type: "mcq",
    mcq: {
      // The platform's OWN values (DEFAULT_PASS_MARK / DEFAULT_ATTEMPT_LIMIT).
      // Written explicitly so the rule is visible in the data, not implied.
      pass_mark: SAMPLE_PASS_MARK,
      attempt_limit: SAMPLE_ATTEMPT_LIMIT,
      questions: u.questions.map((q) => ({
        id: q.id,
        prompt: q.prompt,
        options: q.options.map((o) => ({ id: o.id, text: o.text })),
        // SERVER-SIDE ANSWER KEY. Read only by lib/player/grade.ts; stripped by
        // toLearnerSafeMcq() before anything reaches the client. Same shape and
        // same guarantees as the Day 4 seed.
        correct_option_ids: [q.correctOptionId],
        // Not rendered by the current player (documented limitation) and never
        // serialized to the learner — toLearnerSafeMcq() emits id/prompt/options only.
        explanation: q.explanation,
      })),
    },
  };
}

const UPSERT_NODE = `
  INSERT INTO content_nodes
    (id, node_type, slug, title, subtitle, organisation, code, project_code,
     summary, learning_objectives, duration_text, publication_status, visibility,
     position, metadata, published_at)
  VALUES
    ($1, $2::node_type, $3, $4, $5, $6, $7, $8,
     $9, $10, $11, 'published'::publication_status, 'visible'::visibility_status,
     $12, $13::jsonb, now())
  ON CONFLICT (id) DO UPDATE SET
    node_type          = EXCLUDED.node_type,
    slug               = EXCLUDED.slug,
    title              = EXCLUDED.title,
    subtitle           = EXCLUDED.subtitle,
    organisation       = EXCLUDED.organisation,
    code               = EXCLUDED.code,
    project_code       = EXCLUDED.project_code,
    summary            = EXCLUDED.summary,
    learning_objectives= EXCLUDED.learning_objectives,
    duration_text      = EXCLUDED.duration_text,
    publication_status = EXCLUDED.publication_status,
    visibility         = EXCLUDED.visibility,
    position           = EXCLUDED.position,
    metadata           = EXCLUDED.metadata,
    published_at       = COALESCE(content_nodes.published_at, EXCLUDED.published_at),
    deleted_at         = NULL
`;

const UPSERT_LINK = `
  INSERT INTO content_links (parent_id, child_id, relation, position)
  VALUES ($1, $2, $3, $4)
  ON CONFLICT (parent_id, child_id, relation)
  DO UPDATE SET position = EXCLUDED.position
`;

/**
 * Render outcomes for `content_nodes.learning_objectives`.
 *
 * That column is displayed as PLAIN TEXT inside a single <p> (app/courses/[slug]/page.tsx),
 * and `.course_paragraph` sets no `white-space: pre-line` — so newlines COLLAPSE TO SPACES.
 * A "1. …\n2. …" list would render as one run-on paragraph. The Day 1 seed's convention is a
 * flowing sentence, so we follow it: a numbered inline list that still reads correctly once
 * the newlines are gone. The structured four-item array lives in `metadata.learningOutcomes`,
 * which is what the verifier and any future UI read.
 */
function objectivesProse(outcomes: string[]): string {
  const items = outcomes.map((o, i) => {
    const body = o.replace(/\.$/, "");
    return `(${i + 1}) ${body.charAt(0).toLowerCase()}${body.slice(1)}`;
  });
  return `On completion, learners can: ${items.join("; ")}.`;
}

async function upsertNode(
  tx: Queryable,
  n: {
    id: string;
    type: string;
    slug: string;
    title: string;
    subtitle: string | null;
    code: string | null;
    summary: string;
    objectives: string | null;
    duration: string | null;
    position: number;
    metadata: Row;
  },
): Promise<void> {
  await tx.query(UPSERT_NODE, [
    n.id,
    n.type,
    n.slug,
    n.title,
    n.subtitle,
    ORGANISATION,
    n.code,
    PROJECT_CODE,
    n.summary,
    n.objectives,
    n.duration,
    n.position,
    JSON.stringify(n.metadata),
  ]);
}

// --- main ------------------------------------------------------------------

async function main(): Promise<void> {
  assertLocalTarget();

  const created = { projects: 0, credentials: 0, sections: 0, subsections: 0, units: 0, programmes: 0 };
  let readingUnits = 0;
  let mcqUnits = 0;
  let mcqQuestions = 0;
  const links: LinkSpec[] = [];

  await withTransaction(async (tx) => {
    // ---- Guard: no FOREIGN node may already hold one of our slugs ----------
    // content_nodes has UNIQUE (node_type, slug) WHERE deleted_at IS NULL. If some
    // other row already owns a slug we are about to write, the INSERT would fail on
    // that index instead of our PK — so fail LOUDLY here rather than corrupt anything.
    const ids = packNodeIds();
    const slugs = [
      ...SAMPLE_PACK.projects.map((p) => p.slug),
      ...SAMPLE_PACK.programmes.map((p) => p.slug),
      ...SAMPLE_PACK.credentials.flatMap((c) => [
        c.slug,
        ...c.sections.flatMap((s) => [
          s.slug,
          ...s.subsections.flatMap((sub) => [sub.slug, ...sub.units.map((u) => u.slug)]),
        ]),
      ]),
    ];
    const clashes = await tx.query<{ id: string; slug: string; node_type: string }>(
      `SELECT id, slug, node_type FROM content_nodes
        WHERE slug = ANY($1::text[]) AND deleted_at IS NULL AND NOT (id = ANY($2::uuid[]))`,
      [slugs, ids],
    );
    if (clashes.length > 0) {
      throw new Error(
        `Refusing to seed: ${clashes.length} non-sample node(s) already own a sample slug ` +
          `(e.g. ${clashes[0].node_type} "${clashes[0].slug}" id=${clashes[0].id}). ` +
          `Nothing was written.`,
      );
    }

    // ---- 1. Projects ------------------------------------------------------
    for (const [i, p] of SAMPLE_PACK.projects.entries()) {
      await upsertNode(tx, {
        id: p.id,
        type: "project",
        slug: p.slug,
        title: p.title,
        subtitle: p.subtitle,
        code: PROJECT_CODE,
        summary: p.description,
        objectives: null,
        duration: null,
        position: i + 1,
        metadata: { ...SAMPLE_PACK_MARKER },
      });
      created.projects++;
    }
    const projectBySlug = new Map(SAMPLE_PACK.projects.map((p) => [p.slug, p]));

    // ---- 2. Credentials + hierarchy --------------------------------------
    for (const c of SAMPLE_PACK.credentials) {
      const parent = projectBySlug.get(c.projectSlug);
      if (!parent) throw new Error(`Credential ${c.code}: unknown projectSlug "${c.projectSlug}".`);

      await upsertNode(tx, {
        id: c.id,
        type: "credential",
        slug: c.slug,
        title: c.title,
        subtitle: c.subtitle,
        code: c.code,
        summary: c.overview,
        objectives: objectivesProse(c.learningOutcomes),
        duration: c.durationText,
        position: c.position,
        metadata: {
          ...SAMPLE_PACK_MARKER,
          author: AUTHOR,
          tags: c.tags,
          estimatedDurationMinutes: c.durationMinutes,
          targetAudience: c.targetAudience,
          prerequisites: c.prerequisites,
          learningOutcomes: c.learningOutcomes,
          // Read by lib/certificates/eligibility.ts (metadata.certificate.pass_mark
          // takes precedence over metadata.pass_mark, then DEFAULT_PASS_MARK=50).
          // Set explicitly to the platform default — the Day 5 rule is reused, not changed.
          certificate: { pass_mark: SAMPLE_PASS_MARK },
        },
      });
      created.credentials++;
      links.push({ parent: parent.id, child: c.id, relation: "contains", position: c.position });

      const cn = credNumber(c);
      for (const [si, section] of c.sections.entries()) {
        const secId = sectionId(cn, si + 1);
        await upsertNode(tx, {
          id: secId,
          type: "section",
          slug: section.slug,
          title: section.title,
          subtitle: null,
          code: null,
          summary: "",
          objectives: null,
          duration: null,
          position: si + 1,
          metadata: { ...SAMPLE_PACK_MARKER },
        });
        created.sections++;
        links.push({ parent: c.id, child: secId, relation: "contains", position: si + 1 });

        for (const sub of section.subsections) {
          const subId = subsectionId(cn, si + 1);
          await upsertNode(tx, {
            id: subId,
            type: "subsection",
            slug: sub.slug,
            title: sub.title,
            subtitle: null,
            code: null,
            summary: "",
            objectives: null,
            duration: null,
            position: 1,
            metadata: { ...SAMPLE_PACK_MARKER },
          });
          created.subsections++;
          links.push({ parent: secId, child: subId, relation: "contains", position: 1 });

          for (const [ui, u] of sub.units.entries()) {
            const uId = unitId(cn, si + 1, ui + 1);
            await upsertNode(tx, {
              id: uId,
              type: "unit",
              slug: u.slug,
              title: u.title,
              subtitle: null,
              code: null,
              summary: "",
              objectives: null,
              duration: null,
              position: ui + 1,
              metadata: unitMetadata(u),
            });
            created.units++;
            if (u.kind === "reading") readingUnits++;
            else {
              mcqUnits++;
              mcqQuestions += u.questions.length;
            }
            links.push({ parent: subId, child: uId, relation: "contains", position: ui + 1 });
          }
        }
      }
    }

    // ---- 3. Programmes + ordered `includes` links -------------------------
    const credByCode = new Map(SAMPLE_PACK.credentials.map((c) => [c.code, c]));
    for (const p of SAMPLE_PACK.programmes) {
      // A programme lives under a project too, so ancestor visibility has a root.
      // Both sample programmes-of-record sit under Project 1 for a stable tree.
      const host = SAMPLE_PACK.projects[0];
      await upsertNode(tx, {
        id: p.id,
        type: "programme",
        slug: p.slug,
        title: p.title,
        subtitle: p.subtitle,
        code: p.code,
        summary: p.purpose,
        objectives: objectivesProse(p.outcomes),
        duration: null,
        position: p.position,
        metadata: {
          ...SAMPLE_PACK_MARKER,
          author: AUTHOR,
          programmeOutcomes: p.outcomes,
        },
      });
      created.programmes++;
      links.push({ parent: host.id, child: p.id, relation: "contains", position: 10 + p.position });

      p.credentialCodes.forEach((code, i) => {
        const c = credByCode.get(code);
        if (!c) throw new Error(`Programme ${p.code}: unknown credential code "${code}".`);
        // position = index + 1 -> exactly the order authored in programmes.ts.
        links.push({ parent: p.id, child: c.id, relation: "includes", position: i + 1 });
      });
    }

    // ---- 4. Links ---------------------------------------------------------
    for (const l of links) {
      await tx.query(UPSERT_LINK, [l.parent, l.child, l.relation, l.position]);
    }

    // ---- 5. Prune stale sample<->sample edges ------------------------------
    // Keeps the graph exactly as authored if the manifest ever changes. Scoped so
    // BOTH ends must be sample nodes: an admin's own credential linked under a
    // sample project (child not ours) or a sample credential pulled into an admin's
    // programme (parent not ours) is NEVER unlinked.
    const keep = links.map((l) => `${l.parent}|${l.child}|${l.relation}`);
    const pruned = await tx.query<{ id: string }>(
      `DELETE FROM content_links
        WHERE parent_id = ANY($1::uuid[])
          AND child_id  = ANY($1::uuid[])
          AND (parent_id::text || '|' || child_id::text || '|' || relation) <> ALL($2::text[])
        RETURNING id`,
      [ids, keep],
    );
    if (pruned.length > 0) console.log(`> pruned ${pruned.length} stale sample link(s)`);

    // ---- 6. Validate INSIDE the transaction; commit only if the pack is sound ---
    const counts = await tx.query<{ node_type: string; n: string }>(
      `SELECT node_type, count(*)::text AS n
         FROM content_nodes
        WHERE metadata->>'samplePackId' = $1 AND deleted_at IS NULL
        GROUP BY node_type`,
      [SAMPLE_PACK_ID],
    );
    const got = Object.fromEntries(counts.map((r) => [r.node_type, Number(r.n)]));
    const want = {
      project: SAMPLE_PACK.projects.length,
      credential: SAMPLE_PACK.credentials.length,
      programme: SAMPLE_PACK.programmes.length,
      section: created.sections,
      subsection: created.subsections,
      unit: created.units,
    };
    for (const [k, v] of Object.entries(want)) {
      if ((got[k] ?? 0) !== v) {
        throw new Error(
          `Post-seed count mismatch for ${k}: expected ${v}, found ${got[k] ?? 0}. Rolling back.`,
        );
      }
    }

    const [{ n: linkCount }] = await tx.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM content_links
        WHERE parent_id = ANY($1::uuid[]) AND child_id = ANY($1::uuid[])`,
      [ids],
    );
    if (Number(linkCount) !== links.length) {
      throw new Error(
        `Post-seed link mismatch: expected ${links.length}, found ${linkCount}. Rolling back.`,
      );
    }
  });

  const includesLinks = SAMPLE_PACK.programmes.reduce((n, p) => n + p.credentialCodes.length, 0);
  console.log("");
  console.log(`Sample pack "${SAMPLE_PACK_ID}" v${SAMPLE_PACK.packVersion} seeded.`);
  console.log(`  projects        ${created.projects}`);
  console.log(`  credentials     ${created.credentials}`);
  console.log(`  programmes      ${created.programmes}`);
  console.log(`  sections        ${created.sections}`);
  console.log(`  subsections     ${created.subsections}`);
  console.log(`  units           ${created.units}  (reading ${readingUnits}, mcq ${mcqUnits})`);
  console.log(`  mcq questions   ${mcqQuestions}`);
  console.log(`  links           ${links.length}  (includes ${includesLinks})`);
  console.log(`  files created   0  (pack ships no binaries)`);
  console.log(`  audit events    0  (seed content is not attributed to a human admin)`);
}

main()
  .catch((err) => {
    console.error(`\nSAMPLE CONTENT SEED FAILED:\n${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
