// Day 8 — LOCAL/DEVELOPMENT-ONLY OLX import CLI.
//
//   npm run olx:import -- <archive-path> [projectId]
//
// Reuses the EXACT same service the admin route uses (runOlxImport) — there is no
// second import implementation. It resolves a local admin actor (OLX_IMPORT_ADMIN_ID,
// or the first active admin user) so the same server-side authorization applies, and
// refuses to run under NODE_ENV=production. It does not touch the Day 4 `olx:smoke`
// script.

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { query, pool } from "@/lib/db/pool";
import { runOlxImport } from "@/lib/olx/import";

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

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    console.error("olx:import is a local/development-only tool and will not run in production.");
    process.exit(1);
  }
  const archivePath = process.argv[2];
  if (!archivePath) {
    console.error("Usage: npm run olx:import -- <archive-path> [projectId]");
    process.exit(1);
  }
  const projectId = process.argv[3] ?? null;

  const adminId = await resolveAdminId();
  if (!adminId) {
    console.error(
      "No admin user found. Seed an admin (npm run seed) or set OLX_IMPORT_ADMIN_ID to a valid admin user id.",
    );
    await pool.end();
    process.exit(1);
  }

  const bytes = new Uint8Array(readFileSync(archivePath));
  const filename = basename(archivePath);
  console.log(`Importing ${filename} (${bytes.byteLength} bytes) as admin ${adminId}…`);

  const result = await runOlxImport(adminId, {
    bytes,
    filename,
    contentType: "application/gzip",
    projectId,
  });

  if (!result.ok) {
    console.error("Import blocked:", result.code);
    await pool.end();
    process.exit(1);
  }

  const { jobId, status, credentialId, summary } = result.value;
  console.log("job id:", jobId);
  console.log("status:", status);
  if (summary.course) console.log("course:", JSON.stringify(summary.course));
  if (summary.counts) console.log("counts:", JSON.stringify(summary.counts));
  if (summary.readiness) console.log("readiness ok:", summary.readiness.ok);
  if (summary.rejectionReason) console.log("reason:", summary.rejectionReason);
  if (credentialId) {
    console.log(`draft Micro Credential: ${credentialId}  (DRAFT — NOT published; publish via /admin)`);
  }

  await pool.end();
  process.exit(status === "succeeded" ? 0 : 2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
