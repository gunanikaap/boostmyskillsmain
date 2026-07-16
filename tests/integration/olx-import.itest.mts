// Day 8 — OLX import integration tests (real database, real services, real storage).
//
// Exercises the full production path end to end: authorization, private raw-archive
// storage, admin_jobs lifecycle, transactional draft creation, source metadata,
// content_nodes mapping + ordering, sanitised reading, server-side MCQ answer key,
// unsupported placeholders, publish-readiness snapshot, admin review/builder visibility,
// and — crucially — that the imported draft is invisible/inaccessible to learners until
// an admin publishes it through the existing Day 6 flow.
//
// Fixtures use random uuids and are removed in `finally`. Nothing is truncated.
//
// Run: node --env-file=.env.local --import tsx tests/integration/olx-import.itest.mts

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, closePool, summarize, section } from "./harness.mts";
import { buildTarGz, minimalOlxSpecs } from "@/tests/helpers/targz.mts";
import { runOlxImport, getOlxImportReview, listImportedUnsupportedUnits } from "@/lib/olx/import/importService";
import { getOlxImportJob } from "@/lib/olx/import/jobs";
import { listCredentialStructure } from "@/lib/admin/builder/structure";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { publishNode } from "@/lib/admin/content/publishing";
import { getStorageProvider } from "@/lib/storage";

const enc = () => `application/gzip`;

async function descendants(rootId: string): Promise<string[]> {
  const rows = await query<{ id: string }>(
    `WITH RECURSIVE d(id) AS (
       SELECT $1::uuid
       UNION
       SELECT cl.child_id FROM d JOIN content_links cl ON cl.parent_id = d.id AND cl.relation = 'contains'
     ) SELECT id FROM d`,
    [rootId],
  );
  return rows.map((r) => r.id);
}

async function main(): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const learnerId = randomUUID();
  const projectId = randomUUID();
  const createdNodeIds = new Set<string>([projectId]);
  const jobIds: string[] = [];
  const fileIds = new Set<string>();
  const storageKeys = new Set<string>();

  await query(
    `INSERT INTO users (id, email, display_name, role, is_active) VALUES
       ($1,$2,'OLX Admin','admin',true), ($3,$4,'OLX Learner','learner',true)`,
    [adminId, `olx-admin-${tag}@bms.test`, learnerId, `olx-learner-${tag}@bms.test`],
  );
  await query(
    `INSERT INTO content_nodes (id, node_type, slug, title, publication_status, visibility, published_at)
     VALUES ($1,'project',$2,$3,'published','visible',now())`,
    [projectId, `olx-proj-${tag}`, `OLX Project ${tag}`],
  );

  const validGz = buildTarGz(minimalOlxSpecs("course"));

  try {
    // ---------------------------------------------------------------------
    section("Authorization: only admins may import (service boundary):");
    {
      const anon = await runOlxImport(null, { bytes: validGz, filename: "a.tar.gz", contentType: enc() });
      check("anonymous import -> forbidden", !anon.ok && anon.code === "forbidden");
      const learner = await runOlxImport(learnerId, { bytes: validGz, filename: "a.tar.gz", contentType: enc() });
      check("learner import -> forbidden", !learner.ok && learner.code === "forbidden");
      // No job should have been created for a forbidden caller.
      const n = await query<{ n: number }>(`SELECT count(*)::int n FROM admin_jobs WHERE job_type='olx_import' AND requested_by IS NULL`);
      check("no orphan job created by forbidden caller", n[0].n === 0);
    }

    // ---------------------------------------------------------------------
    section("Valid import (no project) — succeeds and creates a hidden draft:");
    let credId = "";
    let credSlug = "";
    let rawFileId = "";
    {
      const res = await runOlxImport(adminId, { bytes: validGz, filename: `MC-${tag}.tar.gz`, contentType: enc() });
      check("admin import -> ok", res.ok);
      if (!res.ok) throw new Error("import failed: " + res.code);
      jobIds.push(res.value.jobId);
      credId = res.value.credentialId!;
      for (const id of await descendants(credId)) createdNodeIds.add(id);

      check("status succeeded", res.value.status === "succeeded");
      check("one draft credential produced", !!credId);

      const job = await getOlxImportJob(res.value.jobId);
      check("admin_jobs record exists (job_type olx_import)", !!job);
      check("job status succeeded", job?.status === "succeeded");
      rawFileId = job?.summary?.rawArchiveFileId ?? "";
      if (rawFileId) fileIds.add(rawFileId);

      // counts
      const c = job?.summary?.counts;
      check("counts: 1 section", c?.sections === 1);
      check("counts: 4 units (1 reading/1 video/1 mcq/1 unsupported)",
        c?.units === 4 && c?.readingUnits === 1 && c?.videoUnits === 1 && c?.mcqUnits === 1 && c?.unsupportedUnits === 1);
      check("counts: static + pdf refs detected", (c?.staticReferences ?? 0) >= 1 && (c?.pdfReferences ?? 0) >= 1);
      check("readiness snapshot recorded", !!job?.summary?.readiness);
      check("readiness not ok without a project", job?.summary?.readiness?.ok === false);
    }

    section("Draft state + source metadata:");
    {
      const rows = await query<{ publication_status: string; visibility: string; slug: string; metadata: Record<string, unknown> }>(
        `SELECT publication_status, visibility, slug, metadata FROM content_nodes WHERE id=$1`, [credId]);
      const cred = rows[0];
      credSlug = cred.slug;
      check("credential is draft", cred.publication_status === "draft");
      check("credential is hidden", cred.visibility === "hidden");
      const src = (cred.metadata.source ?? {}) as Record<string, unknown>;
      check("source system = open_edx_olx", src.system === "open_edx_olx");
      check("source course id stored", src.course_id === "MCTEST01");
      check("source import_job_id stored", src.import_job_id === jobIds[0]);
      check("source raw_archive_file_id stored", src.raw_archive_file_id === rawFileId);
      check("author present (from org) for readiness", typeof cred.metadata.author === "string" && (cred.metadata.author as string).length > 0);
    }

    section("Private raw-archive storage (no public URL, server key, job-linked):");
    {
      const f = await query<{ public_url: string | null; storage_key: string; metadata: Record<string, unknown> }>(
        `SELECT public_url, storage_key, metadata FROM files WHERE id=$1`, [rawFileId]);
      const file = f[0];
      storageKeys.add(file.storage_key);
      check("raw archive stored (files row exists)", !!file);
      check("no public URL", file.public_url === null);
      check("storage key is private/olx_archive/*", file.storage_key.startsWith("private/olx_archive/"));
      check("storage key does NOT use the raw filename", !file.storage_key.includes(`MC-${tag}.tar.gz`));
      check("files.metadata links the import job", file.metadata?.import_job_id === jobIds[0]);
      check("files.metadata marks it private", file.metadata?.visibility === "private");
      check("files.metadata records a checksum", typeof file.metadata?.checksum_sha256 === "string");
    }

    section("content_nodes mapping + ordering (no OLX-specific tables):");
    {
      const structure = await listCredentialStructure(adminId, credId);
      check("builder structure loads", structure.ok);
      if (structure.ok) {
        const secNode = structure.value.sections[0];
        check("1 section node", structure.value.sections.length === 1);
        const sub = secNode.subsections[0];
        check("1 subsection node", secNode.subsections.length === 1);
        check("4 unit nodes", sub.units.length === 4);
        // Ordering preserved: reading, video, unsupported(reading), mcq.
        check("unit order preserved", sub.units.every((u, i) => u.position === i + 1));
        check("unit[0] is reading", sub.units[0].unitType === "reading");
        check("unit[1] is video", sub.units[1].unitType === "video");
        check("unit[3] is mcq", sub.units[3].unitType === "mcq");
        check("all unit payloads valid", sub.units.every((u) => u.payloadOk));
      }
    }

    section("Reading sanitised + MCQ answer key present server-side:");
    {
      const units = await query<{ metadata: Record<string, unknown>; title: string }>(
        `WITH RECURSIVE d(id) AS (SELECT $1::uuid UNION SELECT cl.child_id FROM d JOIN content_links cl ON cl.parent_id=d.id AND cl.relation='contains')
         SELECT cn.metadata, cn.title FROM content_nodes cn JOIN d ON d.id=cn.id WHERE cn.node_type='unit' ORDER BY cn.title`,
        [credId]);
      const reading = units.find((u) => (u.metadata.unit_type) === "reading" && !(u.metadata.import as any)?.unsupported);
      const readingHtml = ((reading?.metadata.reading ?? {}) as any).html ?? "";
      check("reading stored as reading unit", !!reading);
      check("reading html has no <script>", !/<script/i.test(readingHtml));
      const mcq = units.find((u) => u.metadata.unit_type === "mcq");
      const q0 = ((mcq?.metadata.mcq ?? {}) as any).questions?.[0];
      check("mcq answer key stored server-side", Array.isArray(q0?.correct_option_ids) && q0.correct_option_ids.length === 1);
    }

    section("Unsupported blocks preserved as placeholders (not dropped):");
    {
      const unsup = await listImportedUnsupportedUnits(adminId, credId);
      check("unsupported list loads", unsup.ok);
      check("one unsupported placeholder (discussion)", unsup.ok && unsup.value.length === 1 && unsup.value[0].blockType === "discussion");
    }

    section("Admin review shows the draft + hierarchy:");
    {
      const review = await getOlxImportReview(adminId, jobIds[0]);
      check("review loads for admin", review.ok);
      check("review carries the draft structure", review.ok && review.value.structure?.credentialId === credId);
      const anon = await getOlxImportReview(null, jobIds[0]);
      check("review forbidden for anonymous", !anon.ok && anon.code === "forbidden");
      const learner = await getOlxImportReview(learnerId, jobIds[0]);
      check("review forbidden for learner", !learner.ok && learner.code === "forbidden");
    }

    section("Learner CANNOT see or reach the imported draft:");
    {
      const player = await getCredentialPlayer(learnerId, credSlug);
      check("learner catalogue/player -> null (draft invisible)", player === null);
      const enrol = await enrollUserInCredential(learnerId, credId);
      check("learner enrolment denied (not_visible)", !enrol.ok && enrol.code === "not_visible");
    }

    // ---------------------------------------------------------------------
    section("Rejected import (symlink) creates NO content and NO stored archive:");
    {
      const evil = buildTarGz([
        { name: "course/course.xml", data: "<course/>" },
        { name: "course/evil", typeflag: "2", linkname: "/etc/passwd" },
      ]);
      const before = await query<{ n: number }>(`SELECT count(*)::int n FROM content_nodes WHERE node_type='credential'`);
      const res = await runOlxImport(adminId, { bytes: evil, filename: `evil-${tag}.tgz`, contentType: enc() });
      check("evil import returns a job (ok wrapper)", res.ok);
      if (res.ok) {
        jobIds.push(res.value.jobId);
        check("evil import status rejected", res.value.status === "rejected");
        check("no credential produced", res.value.credentialId === null);
        check("rejection reason recorded", !!res.value.summary.rejectionReason);
        check("no raw archive stored for rejected job", res.value.summary.rawArchiveStored === false);
      }
      const after = await query<{ n: number }>(`SELECT count(*)::int n FROM content_nodes WHERE node_type='credential'`);
      check("no new credential created by rejected import", before[0].n === after[0].n);
    }

    section("Audit event recorded for the successful import:");
    {
      const rows = await query<{ n: number }>(
        `SELECT count(*)::int n FROM audit_events WHERE actor_id=$1 AND action='olx_import_succeeded' AND entity_id=$2`,
        [adminId, credId]);
      check("olx_import_succeeded audit event exists", rows[0].n === 1);
    }

    // ---------------------------------------------------------------------
    section("Import WITH a project → publish-readiness passes → Day 6 publish works:");
    {
      const res = await runOlxImport(adminId, { bytes: validGz, filename: `MCP-${tag}.tar.gz`, contentType: enc(), projectId });
      check("import with project -> succeeded", res.ok && res.value.status === "succeeded");
      if (res.ok && res.value.credentialId) {
        const cid = res.value.credentialId;
        jobIds.push(res.value.jobId);
        for (const id of await descendants(cid)) createdNodeIds.add(id);
        if (res.value.summary.rawArchiveFileId) fileIds.add(res.value.summary.rawArchiveFileId);
        check("readiness ok with project attached", res.value.summary.readiness?.ok === true);

        // Before publish: learner cannot see or enrol.
        const slug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [cid]))[0].slug;
        const enrolBefore = await enrollUserInCredential(learnerId, cid);
        check("learner enrolment denied before publish (not_visible)", !enrolBefore.ok && enrolBefore.code === "not_visible");

        // Publish via the EXISTING Day 6 flow.
        const pub = await publishNode(adminId, "credential", cid);
        check("Day 6 publishNode succeeds on the imported draft", pub.ok);
        const state = (await query<{ publication_status: string; visibility: string }>(
          `SELECT publication_status, visibility FROM content_nodes WHERE id=$1`, [cid]))[0];
        check("credential now published + visible", state.publication_status === "published" && state.visibility === "visible");

        // Only AFTER manual publish can the learner enrol and reach the player.
        const enrolAfter = await enrollUserInCredential(learnerId, cid);
        check("learner enrolment now succeeds after publish", enrolAfter.ok);
        check("learner player now loads after publish + enrol", (await getCredentialPlayer(learnerId, slug)) !== null);
      }
    }
  } finally {
    // Cleanup — FK-safe order. Best-effort delete of stored archive objects too.
    const nodeIds = [...createdNodeIds];
    const userIds = [adminId, learnerId];
    await query(`DELETE FROM certificates WHERE user_id = ANY($1::uuid[])`, [userIds]).catch(() => {});
    await query(`DELETE FROM progress_records WHERE user_id = ANY($1::uuid[]) OR node_id = ANY($2::uuid[])`, [userIds, nodeIds]).catch(() => {});
    await query(`DELETE FROM assessment_attempts WHERE user_id = ANY($1::uuid[]) OR node_id = ANY($2::uuid[])`, [userIds, nodeIds]).catch(() => {});
    await query(`DELETE FROM enrollments WHERE user_id = ANY($1::uuid[]) OR node_id = ANY($2::uuid[])`, [userIds, nodeIds]).catch(() => {});
    await query(`DELETE FROM audit_events WHERE actor_id = ANY($1::uuid[])`, [userIds]).catch(() => {});
    await query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [nodeIds]).catch(() => {});
    await query(`DELETE FROM files WHERE id = ANY($1::uuid[])`, [[...fileIds]]).catch(() => {});
    await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [nodeIds]).catch(() => {});
    if (jobIds.length) await query(`DELETE FROM admin_jobs WHERE id = ANY($1::uuid[])`, [jobIds]).catch(() => {});
    await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [userIds]).catch(() => {});
    const provider = getStorageProvider();
    for (const key of storageKeys) await provider.deleteObject(key).catch(() => {});
    await closePool();
  }

  summarize("olx-import integration");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
