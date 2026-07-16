// Day 9 — LOCAL/DEVELOPMENT-ONLY OLX export CLI.
//
//   npm run olx:export -- <credential-id-or-slug>
//   npm run olx:export -- <credential-id-or-slug> --dry-run   # build only, store nothing
//
// Reuses the EXACT same service the admin path uses (runOlxExport) — there is no second
// export implementation. It resolves a local admin actor (OLX_IMPORT_ADMIN_ID, or the first
// active admin) so the same server-side authorization applies, and refuses to run under
// NODE_ENV=production. Mirrors scripts/olx-import.mts.

import { query, pool } from "@/lib/db/pool";
import { runOlxExport, buildOlxExportPreview } from "@/lib/olx/export/exportService";

async function resolveAdminId(): Promise<string | null> {
  const fromEnv = process.env.OLX_IMPORT_ADMIN_ID?.trim();
  if (fromEnv) return fromEnv;
  const rows = await query<{ id: string }>(
    `SELECT id FROM users
      WHERE role = 'admin' AND is_active = true AND deleted_at IS NULL
      ORDER BY created_at
      LIMIT 1`,
  );
  return rows[0]?.id ?? null;
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    console.error("REFUSING TO RUN: this CLI is for local development only.");
    process.exitCode = 1;
    return;
  }

  const args = process.argv.slice(2).filter((a) => a !== "--");
  const dryRun = args.includes("--dry-run");
  const target = args.find((a) => !a.startsWith("--"));
  if (!target) {
    console.error("Usage: npm run olx:export -- <credential-id-or-slug> [--dry-run]");
    process.exitCode = 1;
    return;
  }

  const adminId = await resolveAdminId();
  if (!adminId) {
    console.error("No active admin user found. Seed one first (npm run seed).");
    process.exitCode = 1;
    return;
  }

  if (dryRun) {
    const preview = await buildOlxExportPreview(adminId, target);
    if (!preview.ok) {
      console.error(`EXPORT PREVIEW FAILED: ${preview.code}`);
      process.exitCode = 1;
      return;
    }
    const { bytes, plan } = preview.value;
    console.log("DRY RUN — nothing was stored, no job was created.");
    console.log(`  course key : ${plan.courseKey}`);
    console.log(`  structure  : ${plan.counts.sections} section(s), ${plan.counts.subsections} subsection(s), ${plan.counts.units} unit(s)`);
    console.log(`  units      : ${plan.counts.readingUnits} reading, ${plan.counts.videoUnits} video, ${plan.counts.mcqUnits} mcq, ${plan.counts.placeholderUnits} placeholder`);
    console.log(`  files      : ${plan.counts.files}`);
    console.log(`  archive    : ${bytes.byteLength} bytes (in memory)`);
    for (const w of plan.warnings) console.log(`  [warn] ${w.unitSlug}: ${w.message}`);
    return;
  }

  const result = await runOlxExport(adminId, target);
  if (!result.ok) {
    console.error(`EXPORT REFUSED: ${result.code}`);
    process.exitCode = 1;
    return;
  }

  const { jobId, status, summary } = result.value;
  console.log(`job    : ${jobId}`);
  console.log(`status : ${status}`);
  if (status !== "succeeded") {
    console.error(`reason : ${summary.failureReason}`);
    process.exitCode = 1;
    return;
  }
  console.log(`credential : ${summary.credentialTitle} (${summary.credentialSlug}) [${summary.publicationStatus}/${summary.visibility}]`);
  console.log(`course key : ${summary.courseKey}`);
  console.log(`archive    : ${summary.archiveFilename} (${summary.archiveBytes} bytes)`);
  console.log(`sha256     : ${summary.archiveSha256}`);
  console.log(`file id    : ${summary.archiveFileId}  (PRIVATE — no public URL)`);
  console.log(`self-check : archive accepted=${summary.selfCheck?.archiveAccepted} parse accepted=${summary.selfCheck?.parseAccepted}`);
  const c = summary.counts!;
  console.log(`structure  : ${c.sections} section(s), ${c.subsections} subsection(s), ${c.units} unit(s)`);
  console.log(`units      : ${c.readingUnits} reading, ${c.videoUnits} video, ${c.mcqUnits} mcq, ${c.placeholderUnits} placeholder`);
  for (const w of summary.warnings) console.log(`  [warn] ${w.unitSlug}: ${w.message}`);
}

main()
  .catch((err) => {
    console.error(`OLX EXPORT FAILED: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
