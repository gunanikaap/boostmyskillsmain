// Production-module integration test: minimal trusted profile persistence
// (lib/users/profile.ts). Invokes the REAL syncAuthenticatedUserProfile against
// the existing `users` table. Proves: trusted identity persists, idempotency,
// no empty/null overwrite, role is NEVER written (no escalation / no admin
// downgrade), and unknown users are handled safely. NO profile-editing UI exists.
//
// Run: node --env-file=.env.local --import tsx tests/integration/profile.itest.mts

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { syncAuthenticatedUserProfile } from "@/lib/users/profile";
import { check, section, summarize, createFixture, closePool } from "./harness.mts";

async function readUser(id: string): Promise<{ display_name: string | null; role: string } | null> {
  const rows = await query<{ display_name: string | null; role: string }>(
    `SELECT display_name, role FROM users WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

async function main(): Promise<void> {
  const fx = await createFixture();
  const adminId = randomUUID();
  const adminEmail = `it-admin-${fx.tag}@boostmyskills.test`;
  await query(`INSERT INTO users (id, email, display_name, role) VALUES ($1,$2,$3,'admin')`, [
    adminId,
    adminEmail,
    "IT Admin Original",
  ]);
  try {
    section("Trusted identity persists into the existing users row:");
    const synced = await syncAuthenticatedUserProfile({ id: fx.learnerId, displayName: "Updated Learner Name" });
    check("returns the synced profile", synced !== null && synced.id === fx.learnerId);
    check("display_name persisted", (await readUser(fx.learnerId))?.display_name === "Updated Learner Name");
    check("role unchanged (still learner)", (await readUser(fx.learnerId))?.role === "learner");

    section("Idempotent + no empty/null overwrite:");
    await syncAuthenticatedUserProfile({ id: fx.learnerId, displayName: "Updated Learner Name" });
    check("repeat sync leaves the same value", (await readUser(fx.learnerId))?.display_name === "Updated Learner Name");
    await syncAuthenticatedUserProfile({ id: fx.learnerId, displayName: "   " });
    check("blank displayName does NOT overwrite existing", (await readUser(fx.learnerId))?.display_name === "Updated Learner Name");
    await syncAuthenticatedUserProfile({ id: fx.learnerId, displayName: null });
    check("null displayName does NOT overwrite existing", (await readUser(fx.learnerId))?.display_name === "Updated Learner Name");

    section("Role is never written: no escalation, no admin downgrade:");
    const adminSync = await syncAuthenticatedUserProfile({ id: adminId, displayName: "IT Admin Renamed" });
    check("admin display_name updated", (await readUser(adminId))?.display_name === "IT Admin Renamed");
    check("admin role preserved (never downgraded)", (await readUser(adminId))?.role === "admin");
    check("returned role reflects DB (admin)", adminSync?.role === "admin");

    section("Unknown user is handled safely:");
    check("sync of non-existent user returns null (no crash)", (await syncAuthenticatedUserProfile({ id: randomUUID(), displayName: "x" })) === null);
  } finally {
    await query(`DELETE FROM users WHERE id = $1`, [adminId]);
    await fx.cleanup();
    await closePool();
  }
  summarize("profile-persistence integration");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
