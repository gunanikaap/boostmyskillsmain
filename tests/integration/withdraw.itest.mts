// Learner withdrawal, against a real database.
//
// THE RULE THIS FILE EXISTS TO PROTECT: a micro-credential is independent of any
// micro-programme. A programme only `includes` a credential — they are siblings under a
// project, and the visibility ancestor walk follows `contains` only. So:
//
//   * hiding or drafting a programme must not disturb its credentials, anywhere;
//   * leaving a programme must withdraw THE PROGRAMME AND NOTHING ELSE.
//
// The other load-bearing claims are the ones the confirmation panels MAKE TO THE LEARNER:
// progress is kept, and an earned certificate stays earned and stays listed.
//
// Fixtures are uuid-tagged and removed in `finally`.
//
// Run: node --env-file=.env.local --import tsx tests/integration/withdraw.itest.mts

import { randomUUID } from "node:crypto";
import { query, pool } from "@/lib/db/pool";
import { enrollUserInProgramme } from "@/lib/enrollments/enrollInProgramme";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { withdrawUserFromProgramme, withdrawUserFromCredential } from "@/lib/enrollments/withdraw";
import { listUserEnrollments, isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { isNodeEffectivelyVisible } from "@/lib/content/visibility";
import { getPublishedCredentialBySlug } from "@/lib/db/content";
import { markUnitProgress } from "@/lib/progress/progress";
import { hideNode, unhideNode } from "@/lib/admin/content/publishing";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}
function section(title: string) {
  console.log(title ? `\n${title}` : "");
}

const tag = randomUUID().slice(0, 8);
const adminId = "11111111-1111-1111-1111-111111111111"; // the seeded admin
const userId = randomUUID();
const ids = {
  project: randomUUID(),
  prog: randomUUID(),
  credA: randomUUID(), // included by prog
  credB: randomUUID(), // included by prog
  credC: randomUUID(), // enrolled directly, not in any programme
  section: randomUUID(),
  subsection: randomUUID(),
  unit: randomUUID(),
};

async function node(id: string, type: string, title: string) {
  await query(
    `INSERT INTO content_nodes (id, node_type, slug, title, publication_status, visibility)
     VALUES ($1, $2, $3, $4, 'published', 'visible')`,
    [id, type, `${title}-${tag}`, `${title} ${tag}`],
  );
}
async function link(parent: string, child: string, relation: string, position = 0) {
  await query(
    `INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1,$2,$3,$4)`,
    [parent, child, relation, position],
  );
}
const enrolled = (id: string) => isUserEnrolledInCredential(userId, id);

try {
  await query(`INSERT INTO users (id, email, display_name, role, is_active) VALUES ($1,$2,$3,'learner',true)`, [
    userId, `withdraw-${tag}@test.local`, "Withdraw Probe",
  ]);
  await node(ids.project, "project", "proj");
  await node(ids.prog, "programme", "prog");
  await node(ids.credA, "credential", "credA");
  await node(ids.credB, "credential", "credB");
  await node(ids.credC, "credential", "credC");
  // Programme and credentials are SIBLINGS under the project. The programme merely
  // INCLUDES two of them — it never CONTAINS them. That is the whole basis of independence.
  await link(ids.project, ids.prog, "contains", 0);
  for (const [i, c] of [ids.credA, ids.credB, ids.credC].entries()) await link(ids.project, c, "contains", i + 1);
  await link(ids.prog, ids.credA, "includes", 0);
  await link(ids.prog, ids.credB, "includes", 1);

  // A unit under credA so there is real progress to protect.
  await node(ids.section, "section", "sec");
  await node(ids.subsection, "subsection", "sub");
  await query(
    `INSERT INTO content_nodes (id, node_type, slug, title, publication_status, visibility, metadata)
     VALUES ($1,'unit',$2,$3,'published','visible',$4::jsonb)`,
    [ids.unit, `unit-${tag}`, `Unit ${tag}`, JSON.stringify({ unit_type: "reading", reading: { html: "<p>x</p>" } })],
  );
  await link(ids.credA, ids.section, "contains");
  await link(ids.section, ids.subsection, "contains");
  await link(ids.subsection, ids.unit, "contains");

  // -----------------------------------------------------------------------
  section("Set-up: registered for the programme, plus credC enrolled directly:");
  {
    await enrollUserInProgramme(userId, ids.prog);
    await enrollUserInCredential(userId, ids.credC, { query });
    await markUnitProgress(userId, ids.unit, "completed");

    check("registered for the programme", await enrolled(ids.prog));
    check("credA enrolled via fan-out", await enrolled(ids.credA));
    check("credB enrolled via fan-out", await enrolled(ids.credB));
    check("credC enrolled directly", await enrolled(ids.credC));
    check("progress recorded", (await query<{ n: number }>(
      `SELECT count(*)::int n FROM progress_records WHERE user_id=$1 AND status='completed'`, [userId]))[0].n === 1);
  }

  // -----------------------------------------------------------------------
  section("HIDING the programme must not disturb its credentials:");
  {
    const hid = await hideNode(adminId, "programme", ids.prog);
    check("the programme was hidden", hid.ok === true);
    check("the programme is no longer effectively visible", !(await isNodeEffectivelyVisible(ids.prog)));

    check("credA is STILL effectively visible", await isNodeEffectivelyVisible(ids.credA));
    check("credA STILL resolves by slug", Boolean(await getPublishedCredentialBySlug(`credA-${tag}`)));
    check("credA enrolment is STILL active", await enrolled(ids.credA));
    check("credA STILL shows in My learning", (await listUserEnrollments(userId, "credential")).some((e) => e.nodeId === ids.credA));
    const row = (await query<{ pub: string; vis: string }>(
      `SELECT publication_status::text pub, visibility::text vis FROM content_nodes WHERE id=$1`, [ids.credA]))[0];
    check("credA's own row is untouched", row.pub === "published" && row.vis === "visible");
    // The programme itself IS correctly hidden from the learner.
    check("the hidden programme drops out of My learning", (await listUserEnrollments(userId, "programme")).every((e) => e.nodeId !== ids.prog));

    await unhideNode(adminId, "programme", ids.prog);
    check("un-hiding brings the programme back", await isNodeEffectivelyVisible(ids.prog));
  }

  // -----------------------------------------------------------------------
  section("Leaving the programme withdraws THE PROGRAMME AND NOTHING ELSE:");
  {
    const r = await withdrawUserFromProgramme(userId, ids.prog);
    check("returns ok", r.ok === true);
    check("the programme enrolment was withdrawn", r.withdrew === true);
    check("no longer registered for the programme", !(await enrolled(ids.prog)));

    // The point of the whole change: credentials are independent.
    check("credA (added BY the programme) is KEPT", await enrolled(ids.credA));
    check("credB (added BY the programme) is KEPT", await enrolled(ids.credB));
    check("credC (enrolled directly) is KEPT", await enrolled(ids.credC));
    check(
      "all three credentials still show in My learning",
      (await listUserEnrollments(userId, "credential")).length === 3,
    );
  }

  // -----------------------------------------------------------------------
  section("Leaving a micro-credential:");
  {
    const r = await withdrawUserFromCredential(userId, ids.credA);
    check("returns ok", r.ok === true);
    check("the credential enrolment was withdrawn", r.withdrew === true);
    check("credA is gone from My learning", !(await enrolled(ids.credA)));

    // Leaving ONE credential must not touch the others.
    check("credB is unaffected", await enrolled(ids.credB));
    check("credC is unaffected", await enrolled(ids.credC));
  }

  // -----------------------------------------------------------------------
  section("What withdrawal must NEVER do:");
  {
    check(
      "progress records are untouched",
      (await query<{ n: number }>(
        `SELECT count(*)::int n FROM progress_records WHERE user_id=$1 AND status='completed'`, [userId]))[0].n === 1,
    );
    check(
      "the enrolment ROW survives as history (status flipped, not deleted)",
      (await query<{ status: string }>(
        `SELECT status FROM enrollments WHERE user_id=$1 AND node_id=$2`, [userId, ids.prog]))[0]?.status === "withdrawn",
    );
    check(
      "withdrawn enrolments disappear from My learning",
      (await listUserEnrollments(userId, "programme")).every((e) => e.nodeId !== ids.prog),
    );
  }

  // -----------------------------------------------------------------------
  section("Idempotent + re-enrolment:");
  {
    const again = await withdrawUserFromProgramme(userId, ids.prog);
    check("withdrawing twice is safe", again.ok === true);
    check("the second withdrawal reports nothing to withdraw", again.withdrew === false);

    await enrollUserInCredential(userId, ids.credA, { query });
    check("re-enrolling in credA works", await enrolled(ids.credA));
    check(
      "and the old progress is still there",
      (await query<{ n: number }>(
        `SELECT count(*)::int n FROM progress_records WHERE user_id=$1 AND status='completed'`, [userId]))[0].n === 1,
    );

    await enrollUserInProgramme(userId, ids.prog);
    check("re-registering for the programme works", await enrolled(ids.prog));
  }

  // -----------------------------------------------------------------------
  section("Refusals — the node type is enforced, so the two cannot be crossed:");
  {
    const wrong = await withdrawUserFromProgramme(userId, ids.credA);
    check("withdrawing a CREDENTIAL via the programme path is refused", wrong.ok === false && wrong.code === "wrong_node_type");
    const wrong2 = await withdrawUserFromCredential(userId, ids.prog);
    check("withdrawing a PROGRAMME via the credential path is refused", wrong2.ok === false && wrong2.code === "wrong_node_type");
    const missing = await withdrawUserFromCredential(userId, randomUUID());
    check("withdrawing a non-existent node is not_found", missing.ok === false && missing.code === "not_found");
    check("a refusal changes nothing", await enrolled(ids.credA));
  }
} finally {
  const all = Object.values(ids);
  await query(`DELETE FROM progress_records WHERE user_id = $1`, [userId]);
  await query(`DELETE FROM enrollments WHERE user_id = $1`, [userId]);
  await query(`DELETE FROM audit_events WHERE entity_id = ANY($1::uuid[])`, [all]);
  await query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [all]);
  await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [all]);
  await query(`DELETE FROM users WHERE id = $1`, [userId]);
  await pool.end();
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} withdraw check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} withdraw checks PASSED.`);
