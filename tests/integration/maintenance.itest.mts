// Day 7 — maintenance-mode integration tests (real database, real services).
//
// CRITICAL TEST HYGIENE: unlike every other fixture in this suite, `settings` has a FIXED
// primary key — the `maintenance_mode` row is SHARED and seeded, not namespaced by a random
// tag. A test that flips it and dies would leave the whole dev site in maintenance mode.
//
// So this test snapshots the row up front and RESTORES it in `finally`, and the last thing
// it does is assert that maintenance is off. Leaving the platform locked would be a far
// worse bug than any it is checking for.

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, closePool, section, summarize } from "./harness.mts";

import {
  DEFAULT_MAINTENANCE_MESSAGE,
  MAINTENANCE_KEY,
  getMaintenanceState,
  setMaintenanceMode,
} from "@/lib/settings/maintenance";
import { getSetting, setSetting } from "@/lib/settings/settings";
import { performSetMaintenance } from "@/lib/settings/maintenanceActions";
import type { MaintenanceActionDeps } from "@/lib/settings/maintenanceActions";
import type { CurrentUser } from "@/lib/auth/types";

async function main(): Promise<void> {
  const tag = randomUUID().slice(0, 8);

  // Snapshot the SHARED settings row before touching it.
  const original = await getSetting(MAINTENANCE_KEY);

  const adminId = randomUUID();
  const learnerId = randomUUID();
  const inactiveAdminId = randomUUID();
  await query(
    `INSERT INTO users (id, email, display_name, role, is_active) VALUES
       ($1, $2, 'IT Maint Admin', 'admin', true),
       ($3, $4, 'IT Maint Learner', 'learner', true),
       ($5, $6, 'IT Maint Inactive', 'admin', false)`,
    [
      adminId,
      `it-maint-admin-${tag}@boostmyskills.test`,
      learnerId,
      `it-maint-learner-${tag}@boostmyskills.test`,
      inactiveAdminId,
      `it-maint-inactive-${tag}@boostmyskills.test`,
    ],
  );

  try {
    // -----------------------------------------------------------------------
    section("Authorization — only an active admin may toggle maintenance:");
    // -----------------------------------------------------------------------
    const anon = await setMaintenanceMode(null, true);
    check("anonymous cannot enable maintenance", !anon.ok && anon.code === "forbidden");

    const learner = await setMaintenanceMode(learnerId, true);
    check("a learner cannot enable maintenance", !learner.ok && learner.code === "forbidden");

    const inactive = await setMaintenanceMode(inactiveAdminId, true);
    check("an INACTIVE admin cannot enable maintenance", !inactive.ok && inactive.code === "forbidden");

    const malformed = await setMaintenanceMode("not-a-uuid", true);
    check("a malformed actor id is forbidden, not a DB error", !malformed.ok && malformed.code === "forbidden");

    const stillOff = await getMaintenanceState();
    check("after all those refusals, maintenance is still OFF", stillOff.enabled === false);

    // -----------------------------------------------------------------------
    section("");
    section("An admin can enable and disable it:");
    // -----------------------------------------------------------------------
    const on = await setMaintenanceMode(adminId, true, "Back at 09:00.");
    check("an admin can enable maintenance", on.ok);

    const readOn = await getMaintenanceState();
    check("the state reads back as ON", readOn.enabled === true);
    check("the custom message is stored", readOn.message === "Back at 09:00.");
    check("updatedBy records the admin's USER ID", readOn.updatedBy === adminId);
    check("updatedAt is stamped", typeof readOn.updatedAt === "string" && readOn.updatedAt.length > 0);

    const raw = await getSetting<Record<string, unknown>>(MAINTENANCE_KEY);
    check(
      "the stored row carries NO email or other personal data",
      !JSON.stringify(raw).includes("@boostmyskills.test"),
    );

    const off = await setMaintenanceMode(adminId, false);
    check("an admin can disable maintenance", off.ok);
    check("the state reads back as OFF", (await getMaintenanceState()).enabled === false);
    check(
      "an empty message falls back to the required default copy",
      (await getMaintenanceState()).message === DEFAULT_MAINTENANCE_MESSAGE,
    );

    // -----------------------------------------------------------------------
    section("");
    section("The action layer calls requireAdmin() BEFORE writing:");
    // -----------------------------------------------------------------------
    let guardCalled = 0;
    const spyDeps: MaintenanceActionDeps = {
      requireAdmin: async (): Promise<CurrentUser> => {
        guardCalled++;
        return {
          id: adminId,
          email: `it-maint-admin-${tag}@boostmyskills.test`,
          displayName: "IT Maint Admin",
          role: "admin",
          isActive: true,
          provider: "local",
        };
      },
      revalidate: () => {},
    };

    const fdOn = new FormData();
    fdOn.set("enabled", "true");
    fdOn.set("message", "Upgrading the platform.");
    // A client trying to smuggle an actor id or a role: neither field is ever read.
    fdOn.set("actorId", learnerId);
    fdOn.set("role", "admin");

    const actionOn = await performSetMaintenance(fdOn, spyDeps);
    check("the action called requireAdmin() before mutating", guardCalled === 1);
    check("the action redirects with a success flag", actionOn.redirectTo.includes("ok=maintenance_on"));
    check("maintenance is ON after the action", (await getMaintenanceState()).enabled === true);
    check(
      "the smuggled actorId in FormData was ignored — the audited actor is the real admin",
      (await getMaintenanceState()).updatedBy === adminId,
    );

    const fdOff = new FormData();
    fdOff.set("enabled", "false");
    const actionOff = await performSetMaintenance(fdOff, spyDeps);
    check("the action can turn it back off", actionOff.redirectTo.includes("ok=maintenance_off"));
    check("maintenance is OFF after the action", (await getMaintenanceState()).enabled === false);

    section("A too-long message is rejected and does NOT change the state:");
    const fdLong = new FormData();
    fdLong.set("enabled", "true");
    fdLong.set("message", "x".repeat(501));
    const actionLong = await performSetMaintenance(fdLong, spyDeps);
    check("an over-long message is refused", actionLong.redirectTo.includes("err=invalid_input"));
    check("the refused toggle left maintenance OFF", (await getMaintenanceState()).enabled === false);

    // -----------------------------------------------------------------------
    section("");
    section("Fail-safe: a corrupt settings row leaves the site OPEN, never locked:");
    // -----------------------------------------------------------------------
    await setSetting(MAINTENANCE_KEY, { enabled: "true" }); // a STRING, not a boolean
    check(
      'a string "true" does not lock the platform',
      (await getMaintenanceState()).enabled === false,
    );
    await setSetting(MAINTENANCE_KEY, { nonsense: 1 });
    check("a junk row does not lock the platform", (await getMaintenanceState()).enabled === false);
    await setSetting(MAINTENANCE_KEY, { enabled: true });
    check("a real boolean true DOES lock it", (await getMaintenanceState()).enabled === true);

    // -----------------------------------------------------------------------
    section("");
    section("Audit events:");
    // -----------------------------------------------------------------------
    const audits = await query<{ action: string; entity_type: string; entity_id: string | null }>(
      `SELECT action, entity_type, entity_id FROM audit_events WHERE actor_id = $1 ORDER BY created_at`,
      [adminId],
    );
    const actions = audits.map((a) => a.action);
    check("enabling maintenance is audited", actions.includes("maintenance_mode_enabled"));
    check("disabling maintenance is audited", actions.includes("maintenance_mode_disabled"));
    check(
      "the audit entity_type is 'setting' with a NULL entity_id (no content node)",
      audits.every((a) => a.entity_type !== "setting" || a.entity_id === null),
    );
    const leak = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_events
        WHERE actor_id = $1 AND (diff::text ILIKE '%@boostmyskills.test%' OR summary ILIKE '%@%')`,
      [adminId],
    );
    check("no audit row leaks an email address", leak[0].n === 0);
  } finally {
    // Restore the SHARED settings row to exactly what it was, then prove it.
    await setSetting(MAINTENANCE_KEY, original ?? { enabled: false }, "Maintenance banner toggle");
    await query(`DELETE FROM audit_events WHERE actor_id = ANY($1::uuid[])`, [
      [adminId, learnerId, inactiveAdminId],
    ]);
    await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [
      [adminId, learnerId, inactiveAdminId],
    ]);

    const final = await getMaintenanceState();
    check("CLEANUP: maintenance mode is left DISABLED", final.enabled === false);

    await closePool();
  }

  summarize("maintenance");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
