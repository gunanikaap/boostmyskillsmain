// Day 8 REMEDIATION (D8-CX-001) — REAL request-level admin upload proof.
//
// Drives the ACTUAL admin Server Action over HTTP (no direct service call): it fetches
// the rendered upload form, extracts the Next Server Action reference, and POSTs a real
// multipart/form-data body. This proves an archive far larger than the historical 1 MB
// Server Action default (MC36 ≈ 11 MB) crosses the framework boundary, that server-side
// admin authorization runs, that the production OLX validator runs, and that MC36
// imports as a draft — plus that anonymous/learner uploads are denied and a malformed
// archive is safely rejected. Everything created is cleaned up.
//
// Requires a running dev server (local auth needs NODE_ENV != production).
// Usage: BASE_URL=http://localhost:3111 node --env-file=.env.local --import tsx tests/http/olx-upload.http.mts

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { buildTarGz } from "@/tests/helpers/targz.mts";

const BASE = process.env.BASE_URL ?? "http://localhost:3111";
const MC36 = process.env.MC36_PATH ?? "D:/boostmyskillsmain/olx_samples/MC36.tar.gz";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean, extra = ""): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}${extra ? " — " + extra : ""}`);
  if (!cond) failures++;
}

async function extractActionField(cookie: string): Promise<string> {
  const res = await fetch(`${BASE}/admin/imports/new`, { headers: { Cookie: cookie } });
  const html = await res.text();
  const m = html.match(/name="(\$ACTION_ID_[a-f0-9]+)"/);
  if (!m) throw new Error("could not find Server Action field in the form");
  return m[1];
}

async function postUpload(
  cookie: string | null,
  fileBytes: Uint8Array,
  filename: string,
  actionField: string,
): Promise<{ status: number; location: string | null }> {
  const fd = new FormData();
  fd.set(actionField, "");
  fd.set("projectId", "");
  fd.set("archive", new File([fileBytes], filename, { type: "application/gzip" }));
  const res = await fetch(`${BASE}/admin/imports/new`, {
    method: "POST",
    headers: cookie ? { Cookie: cookie } : {},
    body: fd,
    redirect: "manual",
  });
  return { status: res.status, location: res.headers.get("location") };
}

async function main(): Promise<void> {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();

  const tag = randomUUID().slice(0, 8);
  const adminEmail = "http-admin-remediation@bms.test";
  const learnerEmail = `http-learner-${tag}@bms.test`;
  await db.query(
    `INSERT INTO users (email, display_name, role, is_active) VALUES ($1,'HTTP Admin','admin',true)
       ON CONFLICT (email) DO UPDATE SET role='admin', is_active=true`,
    [adminEmail],
  );
  await db.query(
    `INSERT INTO users (email, display_name, role, is_active) VALUES ($1,'HTTP Learner','learner',true)
       ON CONFLICT (email) DO NOTHING`,
    [learnerEmail],
  );

  const adminCookie = `bms_local_user=${encodeURIComponent(adminEmail)}`;
  const learnerCookie = `bms_local_user=${encodeURIComponent(learnerEmail)}`;
  const createdJobs: string[] = [];
  const createdCreds: string[] = [];
  const createdFiles: string[] = [];

  try {
    const actionField = await extractActionField(adminCookie);
    check("rendered form exposes a Server Action reference", actionField.startsWith("$ACTION_ID_"));

    // --- Anonymous + learner are denied at the framework/auth boundary --------
    const mc36Bytes = new Uint8Array(readFileSync(MC36));
    check("MC36 sample is > 1 MB (exceeds the historical Server Action default)", mc36Bytes.byteLength > 1024 * 1024, `${mc36Bytes.byteLength} bytes`);

    const anon = await postUpload(null, mc36Bytes, "MC36.tar.gz", actionField);
    check("anonymous upload is NOT sent to a job page", anon.location == null || !/\/admin\/imports\/[0-9a-f-]{36}/.test(anon.location), `status ${anon.status} loc ${anon.location}`);
    check("anonymous upload redirected to /forbidden", (anon.location ?? "").includes("/forbidden"), `loc ${anon.location}`);

    const learner = await postUpload(learnerCookie, mc36Bytes, "MC36.tar.gz", actionField);
    check("learner upload redirected to /forbidden", (learner.location ?? "").includes("/forbidden"), `loc ${learner.location}`);

    // Neither denied attempt created a job.
    const denialJobs = await db.query<{ n: number }>(
      `SELECT count(*)::int n FROM admin_jobs WHERE job_type='olx_import' AND created_at > now() - interval '2 minutes' AND requested_by IS NULL`,
    );
    check("denied uploads created no anonymous job", denialJobs.rows[0].n === 0);

    // --- Admin MC36 upload crosses the wire and imports as a draft ------------
    const admin = await postUpload(adminCookie, mc36Bytes, "MC36.tar.gz", actionField);
    check("admin MC36 upload accepted by the framework (not 413)", admin.status !== 413, `status ${admin.status}`);
    const jobMatch = (admin.location ?? "").match(/\/admin\/imports\/([0-9a-f-]{36})/);
    check("admin upload redirected to a job page", !!jobMatch, `status ${admin.status} loc ${admin.location}`);

    if (jobMatch) {
      const jobId = jobMatch[1];
      createdJobs.push(jobId);
      const jobRow = await db.query<{ status: string; result: any }>(
        `SELECT status, result FROM admin_jobs WHERE id=$1`, [jobId]);
      const job = jobRow.rows[0];
      check("job succeeded (validator ran through the HTTP path)", job?.status === "succeeded");
      const counts = job?.result?.counts;
      check("MC36 counts match (4/15/67, 10 reading, 12 video, 23 mcq, 22 unsupported, 10 pdf)",
        counts?.sections === 4 && counts?.subsections === 15 && counts?.units === 67 &&
        counts?.readingUnits === 10 && counts?.videoUnits === 12 && counts?.mcqUnits === 23 &&
        counts?.unsupportedUnits === 22 && counts?.pdfReferences === 10,
        JSON.stringify(counts));

      const credId = job?.result?.outputNodeId;
      if (credId) {
        createdCreds.push(credId);
        if (job?.result?.rawArchiveFileId) createdFiles.push(job.result.rawArchiveFileId);
        const cred = (await db.query<{ publication_status: string; visibility: string }>(
          `SELECT publication_status, visibility FROM content_nodes WHERE id=$1`, [credId])).rows[0];
        check("imported credential is draft + hidden", cred?.publication_status === "draft" && cred?.visibility === "hidden");
        const file = (await db.query<{ public_url: string | null; storage_key: string }>(
          `SELECT public_url, storage_key FROM files WHERE id=$1`, [job.result.rawArchiveFileId])).rows[0];
        check("raw archive stored privately (no public URL, server key)",
          file && file.public_url === null && file.storage_key.startsWith("private/olx_archive/"));
      }
    }

    // --- A malformed archive is safely rejected through the same HTTP path ----
    const evil = buildTarGz([
      { name: "course/course.xml", data: "<course/>" },
      { name: "course/evil", typeflag: "2", linkname: "/etc/passwd" },
    ]);
    const evilRes = await postUpload(adminCookie, evil, `evil-${tag}.tgz`, actionField);
    const evilMatch = (evilRes.location ?? "").match(/\/admin\/imports\/([0-9a-f-]{36})/);
    check("malformed upload still routed to a job page (safe handling)", !!evilMatch);
    if (evilMatch) {
      const evilJobId = evilMatch[1];
      createdJobs.push(evilJobId);
      const evilJob = (await db.query<{ status: string; result: any }>(
        `SELECT status, result FROM admin_jobs WHERE id=$1`, [evilJobId])).rows[0];
      check("malformed archive rejected (status rejected, no content)", evilJob?.status === "rejected" && (evilJob?.result?.outputNodeId ?? null) === null);
    }
  } finally {
    for (const cid of createdCreds) {
      const ids = (await db.query<{ id: string }>(
        `WITH RECURSIVE d(id) AS (SELECT $1::uuid UNION SELECT cl.child_id FROM d JOIN content_links cl ON cl.parent_id=d.id AND cl.relation='contains') SELECT id FROM d`,
        [cid])).rows.map((r) => r.id);
      await db.query(`DELETE FROM audit_events WHERE entity_id=$1`, [cid]).catch(() => {});
      await db.query(`DELETE FROM content_links WHERE parent_id=ANY($1::uuid[]) OR child_id=ANY($1::uuid[])`, [ids]).catch(() => {});
      await db.query(`DELETE FROM content_nodes WHERE id=ANY($1::uuid[])`, [ids]).catch(() => {});
    }
    if (createdFiles.length) await db.query(`DELETE FROM files WHERE id=ANY($1::uuid[])`, [createdFiles]).catch(() => {});
    if (createdJobs.length) await db.query(`DELETE FROM admin_jobs WHERE id=ANY($1::uuid[])`, [createdJobs]).catch(() => {});
    await db.query(`DELETE FROM audit_events WHERE actor_id IN (SELECT id FROM users WHERE email IN ($1,$2))`, [adminEmail, learnerEmail]).catch(() => {});
    await db.query(`DELETE FROM users WHERE email=$1`, [learnerEmail]).catch(() => {});
    await db.query(`DELETE FROM users WHERE email=$1`, [adminEmail]).catch(() => {});
    await db.end();
  }

  console.log("");
  const remaining = createdJobs.length; // informational
  void remaining;
  if (failures > 0) {
    console.error(`${failures}/${total} olx-upload HTTP check(s) FAILED.`);
    process.exit(1);
  }
  console.log(`All ${total} olx-upload HTTP checks PASSED.`);
}

main().catch((err) => { console.error(err); process.exit(1); });
