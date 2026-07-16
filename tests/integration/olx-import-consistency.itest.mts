// Day 8 REMEDIATION (D8-CX-003) — job/content transactional-consistency tests.
//
// Proves the invariant Codex flagged: a committed draft can never coexist with a job
// marked failed or missing its output_node_id, and a post-commit non-critical failure
// can never flip a committed succeeded job. Uses real services + real DB. Fixtures are
// removed in `finally`.
//
// Run: node --env-file=.env.local --import tsx tests/integration/olx-import-consistency.itest.mts

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, closePool, summarize, section } from "./harness.mts";
import { buildTarGz, minimalOlxSpecs } from "@/tests/helpers/targz.mts";
import { runOlxImport, mapOlxCourseToDraftCredential, getOlxImportReview } from "@/lib/olx/import/importService";
import { createOlxImportJob, markJobRunning, getOlxImportJob } from "@/lib/olx/import/jobs";
import type { OlxImportPlan, PlannedUnit, ImportCounts } from "@/lib/olx/import/types";
import type { UnitInput } from "@/lib/admin/builder/types";

const READING_UNIT = (title: string): PlannedUnit => ({
  kind: "reading",
  title,
  unitInput: { title, unitType: "reading", html: `<p>${title}</p>` } as UnitInput,
  unsupported: null,
  warnings: [],
  sourcePath: `course/html/${title}.xml`,
  sourceUrlName: title,
});

// A unit whose payload is INVALID — validateUnitPayload rejects it at write time, so the
// import transaction throws and must roll the whole tree back.
const INVALID_UNIT = (title: string): PlannedUnit => ({
  kind: "video",
  title,
  unitInput: { title, unitType: "video", youtubeRef: "not-a-real-youtube-$$$" } as UnitInput,
  unsupported: null,
  warnings: [],
  sourcePath: `course/video/${title}.xml`,
  sourceUrlName: title,
});

function countsFor(units: number): ImportCounts {
  return {
    sections: 2, subsections: 2, units, readingUnits: units, videoUnits: 0, mcqUnits: 0,
    unsupportedUnits: 0, staticReferences: 0, pdfReferences: 0, warnings: 0,
  };
}

/** A 2-section plan; the 2nd section's single unit is controllable (valid or invalid). */
function makePlan(tag: string, secondUnit: PlannedUnit): OlxImportPlan {
  return {
    courseId: `CONS${tag}`,
    courseOrg: "ConsistencyOrg",
    courseRunUrlName: "run1",
    courseTitle: `Consistency ${tag}`,
    sections: [
      { title: `Sec1 ${tag}`, sourceUrlName: "s1", subsections: [{ title: `Sub1 ${tag}`, sourceUrlName: "ss1", units: [READING_UNIT(`u1-${tag}`)] }] },
      { title: `Sec2 ${tag}`, sourceUrlName: "s2", subsections: [{ title: `Sub2 ${tag}`, sourceUrlName: "ss2", units: [secondUnit] }] },
    ],
    staticReferences: [],
    pdfReferences: [],
    warnings: [],
    counts: countsFor(2),
  };
}

async function nodesForJob(jobId: string): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT count(*)::int n FROM content_nodes WHERE metadata->'source'->>'import_job_id' = $1`,
    [jobId],
  );
  return rows[0].n;
}

async function main(): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const jobIds: string[] = [];
  const credIds: string[] = [];
  const fileIds = new Set<string>();

  await query(`INSERT INTO users (id,email,display_name,role,is_active) VALUES ($1,$2,'Cons Admin','admin',true)`,
    [adminId, `cons-admin-${tag}@bms.test`]);

  try {
    // -------------------------------------------------------------------
    section("In-transaction failure (invalid unit mid-tree) rolls EVERYTHING back:");
    {
      const jobId = await createOlxImportJob(adminId, { originalFilename: `bad-${tag}.tgz`, compressedBytes: 10 });
      jobIds.push(jobId);
      await markJobRunning(jobId, null);
      const plan = makePlan(`bad${tag}`, INVALID_UNIT(`bad-${tag}`));
      let threw = false;
      try {
        await mapOlxCourseToDraftCredential(adminId, plan, { jobId, rawArchiveFileId: null, originalFilename: null });
      } catch {
        threw = true;
      }
      check("draft creation threw on the invalid unit", threw);
      check("NO content_nodes remain for the job (full rollback)", (await nodesForJob(jobId)) === 0);
      const job = await getOlxImportJob(jobId);
      // finishJob(succeeded) was inside the rolled-back tx, so the job never became succeeded.
      check("job did NOT become succeeded", job?.status !== "succeeded");
      check("job has no output_node_id", (job?.summary?.outputNodeId ?? null) === null);
    }

    // -------------------------------------------------------------------
    section("Successful import: content + succeeded job + output_node_id commit ATOMICALLY:");
    let okJobId = "";
    let okCredId = "";
    {
      const gz = buildTarGz(minimalOlxSpecs("course"));
      const res = await runOlxImport(adminId, { bytes: gz, filename: `ok-${tag}.tar.gz`, contentType: "application/gzip" });
      check("import succeeded", res.ok && res.value.status === "succeeded");
      if (res.ok && res.value.credentialId) {
        okJobId = res.value.jobId;
        okCredId = res.value.credentialId;
        jobIds.push(okJobId);
        credIds.push(okCredId);
        if (res.value.summary.rawArchiveFileId) fileIds.add(res.value.summary.rawArchiveFileId);

        const job = await getOlxImportJob(okJobId);
        check("job row is succeeded", job?.status === "succeeded");
        check("job result.outputNodeId identifies the credential", job?.summary?.outputNodeId === okCredId);
        check("job result carries readiness snapshot", !!job?.summary?.readiness);
        // content metadata references the job id (bi-directional link)
        const meta = (await query<{ import_job_id: string }>(
          `SELECT metadata->'source'->>'import_job_id' import_job_id FROM content_nodes WHERE id=$1`, [okCredId]))[0];
        check("credential metadata references the job id", meta.import_job_id === okJobId);
        const review = await getOlxImportReview(adminId, okJobId);
        check("review resolves the output credential", review.ok && review.value.structure?.credentialId === okCredId);
      }
    }

    // -------------------------------------------------------------------
    section("Post-commit NON-CRITICAL failure does NOT flip the committed succeeded job:");
    {
      const gz = buildTarGz(minimalOlxSpecs("course"));
      let hookRan = false;
      const res = await runOlxImport(
        adminId,
        { bytes: gz, filename: `hook-${tag}.tar.gz`, contentType: "application/gzip" },
        {},
        { afterCommit: async () => { hookRan = true; throw new Error("simulated post-commit audit failure"); } },
      );
      check("afterCommit hook ran", hookRan);
      check("import still reports succeeded despite post-commit throw", res.ok && res.value.status === "succeeded");
      if (res.ok && res.value.credentialId) {
        jobIds.push(res.value.jobId);
        credIds.push(res.value.credentialId);
        if (res.value.summary.rawArchiveFileId) fileIds.add(res.value.summary.rawArchiveFileId);
        const job = await getOlxImportJob(res.value.jobId);
        check("job stayed succeeded (not flipped to failed)", job?.status === "succeeded");
        check("output_node_id still populated", job?.summary?.outputNodeId === res.value.credentialId);
        check("committed draft still exists", (await nodesForJob(res.value.jobId)) > 0);
      }
    }

    // -------------------------------------------------------------------
    section("Rejected import creates no content and no output reference:");
    {
      const evil = buildTarGz([
        { name: "course/course.xml", data: "<course/>" },
        { name: "course/evil", typeflag: "2", linkname: "/etc/passwd" },
      ]);
      const res = await runOlxImport(adminId, { bytes: evil, filename: `evil-${tag}.tgz`, contentType: "application/gzip" });
      check("rejected", res.ok && res.value.status === "rejected");
      if (res.ok) {
        jobIds.push(res.value.jobId);
        check("no credential", res.value.credentialId === null);
        check("no output_node_id", res.value.summary.outputNodeId === null);
        check("no content for rejected job", (await nodesForJob(res.value.jobId)) === 0);
      }
    }
  } finally {
    for (const cid of credIds) {
      const ids = (await query<{ id: string }>(
        `WITH RECURSIVE d(id) AS (SELECT $1::uuid UNION SELECT cl.child_id FROM d JOIN content_links cl ON cl.parent_id=d.id AND cl.relation='contains') SELECT id FROM d`,
        [cid])).map((r) => r.id);
      await query(`DELETE FROM audit_events WHERE entity_id=$1`, [cid]).catch(() => {});
      await query(`DELETE FROM content_links WHERE parent_id=ANY($1::uuid[]) OR child_id=ANY($1::uuid[])`, [ids]).catch(() => {});
      await query(`DELETE FROM content_nodes WHERE id=ANY($1::uuid[])`, [ids]).catch(() => {});
    }
    await query(`DELETE FROM audit_events WHERE actor_id=$1`, [adminId]).catch(() => {});
    if (fileIds.size) await query(`DELETE FROM files WHERE id=ANY($1::uuid[])`, [[...fileIds]]).catch(() => {});
    if (jobIds.length) await query(`DELETE FROM admin_jobs WHERE id=ANY($1::uuid[])`, [jobIds]).catch(() => {});
    await query(`DELETE FROM users WHERE id=$1`, [adminId]).catch(() => {});
    await closePool();
  }

  summarize("olx-import-consistency");
}

main().catch((err) => { console.error(err); process.exit(1); });
