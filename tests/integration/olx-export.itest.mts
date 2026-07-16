// Day 9 — OLX export integration tests (REAL database, REAL storage adapter).
//
// Covers authorization, private storage, files metadata, admin_jobs, audit, archive
// safety, and the absence of learner data/secrets — then performs the Phase 5
// EXPORT -> RE-IMPORT round trip through the REAL Day 8 importer.
//
// Fixtures are isolated (random uuid tag) and removed in `finally`, including the stored
// archive objects (deleted through the storage provider, not just the `files` rows — the
// Day 8 review's D8-RR-004 point).
//
// Run: node --env-file=.env.local --import tsx tests/integration/olx-export.itest.mts

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, section, summarize, closePool } from "./harness.mts";
import { runOlxExport, buildOlxExportPreview } from "@/lib/olx/export/exportService";
import { getOlxExportJob, listOlxExportJobs, OLX_EXPORT_JOB_TYPE } from "@/lib/olx/export/jobs";
import { runOlxImport } from "@/lib/olx/import";
import { getStorageProvider } from "@/lib/storage";
import { validateArchiveBytes } from "@/lib/olx/import/archiveSafety";
import { parseOlxToPlan } from "@/lib/olx/import/courseParser";
import { gunzipSync } from "node:zlib";

const tag = randomUUID().slice(0, 8);

interface Ids {
  adminId: string;
  learnerId: string;
  credentialId: string;
  sectionId: string;
  subsectionId: string;
  unitIds: string[];
  createdNodeIds: string[];
  createdFileIds: string[];
  createdJobIds: string[];
}

async function insertUser(role: "admin" | "learner"): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO users (email, display_name, role) VALUES ($1, $2, $3::user_role) RETURNING id`,
    [`day9-export-${role}-${tag}@example.test`, `Day9 ${role}`, role],
  );
  return rows[0].id;
}

async function insertNode(
  nodeType: string,
  slug: string,
  title: string,
  metadata: object,
  extra: { code?: string; organisation?: string } = {},
): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO content_nodes (node_type, slug, title, code, organisation, metadata, publication_status, visibility, published_at)
     VALUES ($1::node_type, $2, $3, $4, $5, $6::jsonb, 'published'::publication_status, 'visible'::visibility_status, now())
     RETURNING id`,
    [nodeType, slug, title, extra.code ?? null, extra.organisation ?? null, JSON.stringify(metadata)],
  );
  return rows[0].id;
}

async function link(parent: string, child: string, position: number): Promise<void> {
  await query(
    `INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1, $2, 'contains', $3)`,
    [parent, child, position],
  );
}

async function setup(): Promise<Ids> {
  const adminId = await insertUser("admin");
  const learnerId = await insertUser("learner");

  const credentialId = await insertNode("credential", `x-day9-exp-${tag}`, `Day9 Export Course ${tag}`, {}, {
    code: "MCX9",
    organisation: "BMS Test",
  });
  const sectionId = await insertNode("section", `x-day9-sec-${tag}`, "Export Section", {});
  const subsectionId = await insertNode("subsection", `x-day9-sub-${tag}`, "Export Subsection", {});

  const unitIds = [
    await insertNode("unit", `x-day9-read-${tag}`, "Export Reading", {
      unit_type: "reading",
      reading: { html: "<p>Exportable reading body</p>" },
    }),
    await insertNode("unit", `x-day9-vid-${tag}`, "Export Video", {
      unit_type: "video",
      video: { youtube_id: "dQw4w9WgXcQ" },
    }),
    await insertNode("unit", `x-day9-mcq-${tag}`, "Export MCQ", {
      unit_type: "mcq",
      mcq: {
        pass_mark: 60,
        attempt_limit: 3,
        questions: [
          {
            id: "q1",
            prompt: "Which one is correct & <safe>",
            options: [{ id: "o1", text: "Wrong & <bad>" }, { id: "o2", text: "Right & <safe>" }],
            correct_option_ids: ["o2"],
          },
        ],
      },
    }),
    await insertNode("unit", `x-day9-unsup-${tag}`, "Export Unsupported", {
      unit_type: "discussion",
      discussion: { raw: "<script>alert(1)</script>" },
    }),
  ];

  await link(credentialId, sectionId, 1);
  await link(sectionId, subsectionId, 1);
  await link(subsectionId, unitIds[0], 1);
  await link(subsectionId, unitIds[1], 2);
  await link(subsectionId, unitIds[2], 3);
  await link(subsectionId, unitIds[3], 4);

  return {
    adminId,
    learnerId,
    credentialId,
    sectionId,
    subsectionId,
    unitIds,
    createdNodeIds: [credentialId, sectionId, subsectionId, ...unitIds],
    createdFileIds: [],
    createdJobIds: [],
  };
}

/**
 * Best-effort step. Teardown must never abandon later steps because an earlier one threw —
 * an aborted teardown is how orphan fixture rows get left behind in a shared dev database.
 */
async function step(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`  [teardown] ${label} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function teardown(ids: Ids): Promise<void> {
  // Delete stored objects THROUGH the storage provider, not just the files rows
  // (Day 8 re-review follow-up D8-RR-004).
  const provider = getStorageProvider();
  let files: Array<{ id: string; storage_key: string }> = [];
  await step("list files", async () => {
    files = await query<{ id: string; storage_key: string }>(
      `SELECT id, storage_key FROM files WHERE metadata ->> 'export_job_id' = ANY($1::text[])
          OR metadata ->> 'import_job_id' = ANY($1::text[])`,
      [ids.createdJobIds],
    );
  });
  for (const f of files) {
    await step(`storage object ${f.storage_key}`, () => provider.deleteObject(f.storage_key));
  }
  await step("files rows", () => query(`DELETE FROM files WHERE id = ANY($1::uuid[])`, [files.map((f) => f.id)]));

  // Any draft credential produced by the re-import.
  const imported = await query<{ id: string }>(
    `SELECT id FROM content_nodes WHERE metadata -> 'source' ->> 'import_job_id' = ANY($1::text[])`,
    [ids.createdJobIds],
  );
  const importedIds = imported.map((r) => r.id);
  const descendants = importedIds.length
    ? await query<{ id: string }>(
        `WITH RECURSIVE d(id) AS (
           SELECT unnest($1::uuid[])
           UNION
           SELECT cl.child_id FROM d JOIN content_links cl ON cl.parent_id = d.id AND cl.relation = 'contains'
         ) SELECT id FROM d`,
        [importedIds],
      )
    : [];

  const allNodes = [...ids.createdNodeIds, ...descendants.map((d) => d.id)];
  const userIds = [ids.adminId, ids.learnerId];
  // Order matters (foreign keys), but each step is best-effort so a failure early on
  // cannot strand the fixture users.
  await step("audit_events", () =>
    query(`DELETE FROM audit_events WHERE entity_id = ANY($1::uuid[]) OR actor_id = ANY($2::uuid[])`, [allNodes, userIds]),
  );
  await step("admin_jobs", () => query(`DELETE FROM admin_jobs WHERE id = ANY($1::uuid[])`, [ids.createdJobIds]));
  await step("content_links", () =>
    query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [allNodes]),
  );
  await step("content_nodes", () => query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [allNodes]));
  await step("users", () => query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [userIds]));
}

async function main(): Promise<void> {
  const ids = await setup();
  try {
    // -------------------------------------------------------------------
    section("Authorization (server-side, decided by users.role in the DB):");
    {
      const anon = await runOlxExport(null, ids.credentialId);
      check("anonymous is DENIED", anon.ok === false && anon.code === "forbidden");

      const learner = await runOlxExport(ids.learnerId, ids.credentialId);
      check("learner is DENIED", learner.ok === false && learner.code === "forbidden");

      const bogus = await runOlxExport("not-a-uuid", ids.credentialId);
      check("a malformed actor id is DENIED (no DB error leaks)", bogus.ok === false && bogus.code === "forbidden");

      const preview = await buildOlxExportPreview(ids.learnerId, ids.credentialId);
      check("learner is DENIED the preview builder too", preview.ok === false && preview.code === "forbidden");

      // A denied caller must leave NO job row behind (no enumeration surface).
      const jobs = await listOlxExportJobs(200);
      check(
        "a denied export creates NO job row",
        !jobs.some((j) => j.summary?.credentialId === ids.credentialId),
      );
    }

    // -------------------------------------------------------------------
    section("");
    section("Credential resolution:");
    {
      const missing = await runOlxExport(ids.adminId, randomUUID());
      check("unknown credential id -> not_found", missing.ok === false && missing.code === "not_found");
      const missingSlug = await runOlxExport(ids.adminId, `no-such-slug-${tag}`);
      check("unknown slug -> not_found", missingSlug.ok === false && missingSlug.code === "not_found");
      const badId = await runOlxExport(ids.adminId, "'; DROP TABLE content_nodes; --");
      check("a SQL-injection-shaped id is safely not_found", badId.ok === false && badId.code === "not_found");
      const stillThere = await query<{ n: string }>(`SELECT count(*)::text AS n FROM content_nodes WHERE id = $1`, [ids.credentialId]);
      check("content_nodes survived the injection attempt", stillThere[0].n === "1");
    }

    // -------------------------------------------------------------------
    section("");
    section("Admin export succeeds:");
    const result = await runOlxExport(ids.adminId, ids.credentialId);
    if (!result.ok) throw new Error(`export failed: ${result.code}`);
    ids.createdJobIds.push(result.value.jobId);
    const summary = result.value.summary;
    if (summary.archiveFileId) ids.createdFileIds.push(summary.archiveFileId);
    {
      check("admin is ALLOWED", result.ok === true);
      check("status is succeeded", result.value.status === "succeeded");
      if (result.value.status !== "succeeded") throw new Error(summary.failureReason ?? "export failed without a reason");
      check("summary records the credential slug", summary.credentialSlug === `x-day9-exp-${tag}`);
      check("summary records a course key", /^course-v1:.+\+.+\+.+$/.test(summary.courseKey ?? ""));
      check("summary records the structure", summary.counts?.sections === 1 && summary.counts?.subsections === 1 && summary.counts?.units === 4);
      check("summary classifies the units", summary.counts?.readingUnits === 1 && summary.counts?.videoUnits === 1 && summary.counts?.mcqUnits === 1);
      check("unsupported content becomes one placeholder", summary.counts?.placeholderUnits === 1);
      check("self-check passed the Day 8 gate", summary.selfCheck?.archiveAccepted === true && summary.selfCheck?.parseAccepted === true);
      check("summary records a sha256", /^[0-9a-f]{64}$/.test(summary.archiveSha256 ?? ""));
    }

    // -------------------------------------------------------------------
    section("");
    section("admin_jobs record (existing table, distinct job_type):");
    {
      const job = await getOlxExportJob(result.value.jobId);
      check("job row exists", job !== null);
      check("job status is succeeded", job?.status === "succeeded");
      check("job records the requesting admin", job?.requestedBy === ids.adminId);
      check("job carries the summary", job?.summary?.credentialId === ids.credentialId);
      check("job has no error message", job?.errorMessage === null);
      check("job is finished", job?.finishedAt !== null);

      const typed = await query<{ job_type: string }>(`SELECT job_type FROM admin_jobs WHERE id = $1`, [result.value.jobId]);
      check("job_type is olx_export (never olx_import)", typed[0].job_type === OLX_EXPORT_JOB_TYPE);

      // The Day 8 import job reader must not see Day 9 export rows.
      const asImport = await query<{ n: string }>(
        `SELECT count(*)::text AS n FROM admin_jobs WHERE id = $1 AND job_type = 'olx_import'`,
        [result.value.jobId],
      );
      check("an export job is invisible to the Day 8 import queries", asImport[0].n === "0");
    }

    // -------------------------------------------------------------------
    section("");
    section("Private storage + files metadata:");
    {
      const files = await query<{
        id: string; storage_key: string; public_url: string | null; content_type: string; byte_size: string; kind: string | null; metadata: Record<string, unknown>;
      }>(`SELECT id, storage_key, public_url, content_type, byte_size::text, kind, metadata FROM files WHERE id = $1`, [summary.archiveFileId]);
      const file = files[0];
      check("a files row was created", file !== undefined);
      check("the object is PRIVATE (storage key under private/)", file.storage_key.startsWith("private/"));
      check("the object has NO public url", file.public_url === null);
      check("content type is gzip", file.content_type === "application/gzip");
      check("byte size is recorded", Number(file.byte_size) > 0);
      check("metadata records the export job", file.metadata.export_job_id === result.value.jobId);
      check("metadata records the exporting admin", file.metadata.exported_by === ids.adminId);
      check("metadata marks the direction as export", file.metadata.direction === "export");
      check("metadata records visibility private", file.metadata.visibility === "private");
      check("metadata carries a checksum", /^[0-9a-f]{64}$/.test(String(file.metadata.checksum_sha256)));
      check("the storage key does not embed a raw user-supplied name", file.storage_key.includes("olx-export-"));
      check("the storage key is under the olx_archive class", file.storage_key.includes("olx_archive"));
    }

    // -------------------------------------------------------------------
    section("");
    section("Audit event:");
    {
      const events = await query<{ action: string; entity_type: string; entity_id: string; diff: Record<string, unknown> }>(
        `SELECT action, entity_type, entity_id, diff FROM audit_events WHERE actor_id = $1 AND action = 'olx_export_succeeded'`,
        [ids.adminId],
      );
      check("an audit event was recorded", events.length === 1);
      check("audit names the credential", events[0]?.entity_id === ids.credentialId);
      check("audit entity type is credential", events[0]?.entity_type === "credential");
      check("audit records the job id", events[0]?.diff.job_id === result.value.jobId);
      check("audit records the course key", typeof events[0]?.diff.course_key === "string");
      check("audit carries no learner data", !JSON.stringify(events[0]?.diff ?? {}).includes("@example.test"));
    }

    // -------------------------------------------------------------------
    section("");
    section("Archive content — safety, no learner data, no secrets:");
    const preview = await buildOlxExportPreview(ids.adminId, ids.credentialId);
    if (!preview.ok) throw new Error("preview failed");
    const bytes = preview.value.bytes;
    {
      const validated = validateArchiveBytes(bytes, "e.tar.gz", "application/gzip");
      check("the archive passes the Day 8 safety gate", validated.ok === true);
      if (validated.ok) {
        const paths = validated.entries.map((e) => e.path);
        check("every entry is under course/", paths.every((p) => p.startsWith("course/")));
        check("no absolute path", !paths.some((p) => p.startsWith("/")));
        check("no traversal", !paths.some((p) => p.includes("..")));
        check("no backslash", !paths.some((p) => p.includes("\\")));
        check("no database uuid appears in any path", !paths.some((p) => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(p)));
      }

      // Inspect the RAW decompressed bytes — the strongest possible statement about what
      // the archive does and does not contain.
      const raw = gunzipSync(Buffer.from(bytes)).toString("utf8");
      check("archive contains the course content", raw.includes("Exportable reading body"));
      check("unsupported raw script payload is not copied", !raw.includes("<script>alert(1)</script>"));
      check("archive contains NO learner email", !raw.includes("@example.test"));
      check("archive contains NO admin id", !raw.includes(ids.adminId));
      check("archive contains NO learner id", !raw.includes(ids.learnerId));
      check("archive contains NO credential uuid", !raw.includes(ids.credentialId));
      check("archive contains NO unit uuid", !ids.unitIds.some((u) => raw.includes(u)));
      check("archive contains NO database connection string", !/postgres(ql)?:\/\//i.test(raw));
      check("archive contains NO storage credential", !/B2_|AWS_|SECRET|ACCESS_KEY/i.test(raw));
      check("archive contains NO enrolment/progress/grade table name", !/enrollments|progress_records|assessment_attempts|certificates/i.test(raw));
      check("archive contains no `password`", !/password/i.test(raw));
    }

    // -------------------------------------------------------------------
    section("");
    section("PHASE 5 — export -> RE-IMPORT through the REAL Day 8 importer:");
    {
      const reimport = await runOlxImport(ids.adminId, {
        bytes,
        filename: `roundtrip-${tag}.tar.gz`,
        contentType: "application/gzip",
      });
      check("the re-import ran", reimport.ok === true);
      if (!reimport.ok) throw new Error("re-import refused");
      ids.createdJobIds.push(reimport.value.jobId);

      check("the Day 8 importer ACCEPTED our export", reimport.value.status === "succeeded");
      const rc = reimport.value.summary.counts;
      check("re-import preserves section count", rc?.sections === 1);
      check("re-import preserves subsection count", rc?.subsections === 1);
      check("re-import preserves unit count", rc?.units === 4);
      check("re-import preserves unit types", rc?.readingUnits === 2 && rc?.videoUnits === 1 && rc?.mcqUnits === 1);
      check("re-import produced no unsupported placeholder", rc?.unsupportedUnits === 0);

      const newCredentialId = reimport.value.credentialId!;
      check("re-import produced a new credential", typeof newCredentialId === "string" && newCredentialId !== ids.credentialId);

      // The imported copy MUST be learner-invisible.
      const state = await query<{ publication_status: string; visibility: string }>(
        `SELECT publication_status::text AS publication_status, visibility::text AS visibility FROM content_nodes WHERE id = $1`,
        [newCredentialId],
      );
      check("the re-imported copy is DRAFT", state[0].publication_status === "draft");
      check("the re-imported copy is HIDDEN", state[0].visibility === "hidden");

      const visible = await query<{ n: string }>(
        `WITH RECURSIVE ancestry(node_id, anc_id) AS (
           SELECT cn.id, cn.id FROM content_nodes cn
           UNION ALL
           SELECT a.node_id, cl.parent_id FROM ancestry a
             JOIN content_links cl ON cl.child_id = a.anc_id AND cl.relation = 'contains'
         ), effective_visibility AS (
           SELECT a.node_id FROM ancestry a JOIN content_nodes anc ON anc.id = a.anc_id
            GROUP BY a.node_id
           HAVING bool_and(anc.publication_status = 'published' AND anc.visibility = 'visible' AND anc.deleted_at IS NULL)
         )
         SELECT count(*)::text AS n FROM effective_visibility WHERE node_id = $1`,
        [newCredentialId],
      );
      check("the re-imported copy is NOT effectively visible to a learner", visible[0].n === "0");

      // Compare title/order/payload against the ORIGINAL.
      const tree = await query<{ node_type: string; title: string; metadata: Record<string, unknown>; position: number }>(
        `WITH RECURSIVE d(id, node_type, title, metadata, position) AS (
           SELECT cn.id, cn.node_type::text, cn.title, cn.metadata, cl.position
             FROM content_links cl JOIN content_nodes cn ON cn.id = cl.child_id
            WHERE cl.parent_id = $1::uuid AND cl.relation = 'contains'
           UNION ALL
           SELECT cn.id, cn.node_type::text, cn.title, cn.metadata, cl.position
             FROM d JOIN content_links cl ON cl.parent_id = d.id AND cl.relation = 'contains'
             JOIN content_nodes cn ON cn.id = cl.child_id
         ) SELECT node_type, title, metadata, position FROM d ORDER BY node_type, position`,
        [newCredentialId],
      );
      const units = tree.filter((t) => t.node_type === "unit").sort((a, b) => a.position - b.position);
      check("re-import preserves section title", tree.some((t) => t.node_type === "section" && t.title === "Export Section"));
      check("re-import preserves subsection title", tree.some((t) => t.node_type === "subsection" && t.title === "Export Subsection"));
      check("re-import preserves unit ORDER + titles", JSON.stringify(units.map((u) => u.title)) === JSON.stringify(["Export Reading", "Export Video", "Export MCQ", "Export Unsupported"]));
      check("re-import preserves the reading payload", String((units[0].metadata.reading as Record<string, unknown>)?.html ?? "").includes("Exportable reading body"));
      check("re-import preserves the video payload", (units[1].metadata.video as Record<string, unknown>)?.youtube_id === "dQw4w9WgXcQ");

      const mcq = units[2].metadata.mcq as { questions: Array<{ prompt: string; options: Array<{ id: string; text: string }>; correct_option_ids: string[] }> };
      check("re-import preserves the MCQ prompt with XML entities decoded", mcq.questions[0].prompt === "Which one is correct & <safe>");
      check("re-import preserves both MCQ options", mcq.questions[0].options.length === 2);
      check(
        "re-import preserves the CORRECT ANSWER (points at the right option text)",
        mcq.questions[0].options.find((o) => o.id === mcq.questions[0].correct_option_ids[0])?.text === "Right & <safe>",
      );
      check("unsupported placeholder imports as inert reading", String((units[3].metadata.reading as Record<string, unknown>)?.html ?? "").includes("Content not exported"));

      // The raw re-imported archive must ALSO be stored privately.
      const rawArchive = await query<{ storage_key: string; public_url: string | null }>(
        `SELECT storage_key, public_url FROM files WHERE id = $1`,
        [reimport.value.summary.rawArchiveFileId],
      );
      check("the re-imported raw archive is stored privately", rawArchive[0].storage_key.startsWith("private/"));
      check("the re-imported raw archive has no public url", rawArchive[0].public_url === null);
    }

    // -------------------------------------------------------------------
    section("");
    section("Determinism against the real database:");
    {
      const a = await buildOlxExportPreview(ids.adminId, ids.credentialId);
      const b = await buildOlxExportPreview(ids.adminId, ids.credentialId);
      if (!a.ok || !b.ok) throw new Error("preview failed");
      check("two exports of the same credential are byte-identical", Buffer.from(a.value.bytes).equals(Buffer.from(b.value.bytes)));
      check("the preview stored NOTHING", (await query<{ n: string }>(`SELECT count(*)::text AS n FROM files WHERE metadata ->> 'export_job_id' = $1`, [result.value.jobId]))[0].n === "1");
      check("the preview created NO job", (await query<{ n: string }>(`SELECT count(*)::text AS n FROM admin_jobs WHERE job_type = $1 AND payload ->> 'credential_id' = $2`, [OLX_EXPORT_JOB_TYPE, ids.credentialId]))[0].n === "1");
    }

    // -------------------------------------------------------------------
    section("");
    section("Draft export stays private (admin/UAT readiness):");
    {
      await query(`UPDATE content_nodes SET publication_status = 'draft', visibility = 'hidden' WHERE id = $1`, [ids.credentialId]);
      const draft = await runOlxExport(ids.adminId, ids.credentialId);
      check("a DRAFT credential can be exported by an admin", draft.ok === true && draft.value.status === "succeeded");
      if (draft.ok) {
        ids.createdJobIds.push(draft.value.jobId);
        check("the summary records the draft state honestly", draft.value.summary.publicationStatus === "draft" && draft.value.summary.visibility === "hidden");
        const f = await query<{ storage_key: string; public_url: string | null }>(`SELECT storage_key, public_url FROM files WHERE id = $1`, [draft.value.summary.archiveFileId]);
        check("the draft export archive is still PRIVATE", f[0].storage_key.startsWith("private/") && f[0].public_url === null);
      }
      await query(`UPDATE content_nodes SET publication_status = 'published', visibility = 'visible' WHERE id = $1`, [ids.credentialId]);
    }

    // -------------------------------------------------------------------
    section("");
    section("Safe failure -> failed job:");
    {
      // A credential with NO sections still exports (an empty but valid course), which
      // proves the failure path is reserved for genuine faults rather than thin content.
      const emptyId = await insertNode("credential", `x-day9-empty-${tag}`, `Day9 Empty ${tag}`, {}, { code: "MCE9" });
      ids.createdNodeIds.push(emptyId);
      const empty = await runOlxExport(ids.adminId, emptyId);
      check("an empty credential exports without throwing", empty.ok === true);
      if (empty.ok) {
        ids.createdJobIds.push(empty.value.jobId);
        check("the empty export still self-checks against the Day 8 gate", empty.value.summary.selfCheck?.parseAccepted === true);
        check("the empty export reports zero units", empty.value.summary.counts?.units === 0);
      }
    }
  } finally {
    await teardown(ids);
    await closePool();
  }
  summarize("olx-export-integration");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
