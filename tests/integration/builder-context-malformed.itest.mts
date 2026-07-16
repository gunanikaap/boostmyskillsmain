// Day 7 second remediation — malformed / ambiguous hierarchy graphs (Codex D7-RX-001, D7-RX-002).
//
// The first remediation proved the NEAREST owning Credential, not the EXACT authored path
// Credential -> Section -> Subsection -> Unit. Malformed or pre-existing rows — a direct
// credential->unit edge, a Section with two Credential parents, a Unit with two Subsection
// parents, a valid path plus a rogue shortcut, a Programme in the path, an orphan, a cycle —
// slipped through and could be mutated. This suite constructs those graphs DIRECTLY via
// parameterized SQL (production services would refuse to create them) and asserts that every
// production builder mutation fails closed as `not_found`, writes nothing, and leaves learner
// data intact. It also proves publish readiness and the publish action reject an ambiguous
// graph, and the D7-RX-002 foreign-history delete case returns not_found rather than conflict.
//
// All fixtures use random UUIDs and are removed in `finally`.

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { check, closePool, section, summarize } from "./harness.mts";

/** Run `fn` in a transaction that ALWAYS rolls back — a cycle edge is never globally committed. */
async function rollbackTx(fn: (tx: Queryable) => Promise<void>): Promise<void> {
  const ROLLBACK = Symbol("rollback");
  try {
    await withTransaction(async (tx) => {
      await fn(tx);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
}

import {
  archiveStructureNode,
  createSubsection,
  createUnit,
  deleteStructureNode,
  updateSection,
  updateSubsection,
  updateUnit,
} from "@/lib/admin/builder/structure";
import { moveStructureNode, reorderChildren } from "@/lib/admin/builder/reorder";
import { getPublishReadinessReport } from "@/lib/admin/builder/publishReadiness";
import { publishNode } from "@/lib/admin/content/publishing";
import { assertExactNodePathInCredential } from "@/lib/admin/builder/context";
import type { UnitInput } from "@/lib/admin/builder/types";

const READING: UnitInput = { title: "R", unitType: "reading", html: "<p>Body content here.</p>" };

async function main(): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const learnerId = randomUUID();
  const ids: string[] = [];

  await query(
    `INSERT INTO users (id, email, display_name, role, is_active) VALUES
       ($1, $2, 'IT MF Admin', 'admin', true),
       ($3, $4, 'IT MF Learner', 'learner', true)`,
    [adminId, `it-mf-admin-${tag}@boostmyskills.test`, learnerId, `it-mf-learner-${tag}@boostmyskills.test`],
  );

  let seq = 0;
  async function mkNode(nodeType: string, opts: { metadata?: object; state?: "published" | "draft" } = {}): Promise<string> {
    const id = randomUUID();
    seq += 1;
    const pub = opts.state ?? "published";
    await query(
      `INSERT INTO content_nodes (id, node_type, slug, title, publication_status, visibility, metadata)
       VALUES ($1, $2::node_type, $3, $4, $5::publication_status,
               CASE WHEN $5 = 'published' THEN 'visible' ELSE 'hidden' END::visibility_status, $6::jsonb)`,
      [id, nodeType, `it-mf-${nodeType}-${seq}-${tag}`, `MF ${nodeType} ${seq}`, pub, JSON.stringify(opts.metadata ?? {})],
    );
    ids.push(id);
    return id;
  }
  async function link(parent: string, child: string, pos = 1): Promise<void> {
    await query(
      `INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1, $2, 'contains', $3)
       ON CONFLICT (parent_id, child_id, relation) DO NOTHING`,
      [parent, child, pos],
    );
  }
  const readingMeta = { unit_type: "reading", reading: { title: "R", html: "<p>Body.</p>", assets: [] } };

  // Snapshot helpers for no-side-effect assertions.
  async function titleOf(id: string): Promise<string | null> {
    const r = await query<{ title: string }>(`SELECT title FROM content_nodes WHERE id = $1 AND deleted_at IS NULL`, [id]);
    return r[0]?.title ?? null;
  }
  async function isDeleted(id: string): Promise<boolean> {
    const r = await query<{ deleted_at: string | null }>(`SELECT deleted_at FROM content_nodes WHERE id = $1`, [id]);
    return r[0]?.deleted_at != null;
  }
  const nf = (r: { ok: boolean; code?: string }) => !r.ok && r.code === "not_found";
  const auditCount = async () =>
    (await query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_events WHERE actor_id = $1`, [adminId]))[0].n;

  try {
    const auditStart = await auditCount();

    // =====================================================================
    section("Positive controls — a valid authored path is accepted:");
    // =====================================================================
    const credV = await mkNode("credential");
    const sV = await mkNode("section");
    const subV = await mkNode("subsection");
    const uV = await mkNode("unit", { metadata: readingMeta });
    await link(credV, sV);
    await link(sV, subV);
    await link(subV, uV);
    check("1. valid Credential -> Section path is accepted", (await assertExactNodePathInCredential(credV, sV, "section")).ok);
    check("2. valid Credential -> Section -> Subsection path is accepted", (await assertExactNodePathInCredential(credV, subV, "subsection")).ok);
    check("3. valid Credential -> Section -> Subsection -> Unit path is accepted", (await assertExactNodePathInCredential(credV, uV, "unit")).ok);
    // A valid update actually succeeds and applies.
    const okUpdate = await updateSection(adminId, credV, sV, { title: "MF section renamed" });
    check("positive: a valid Section update succeeds", okUpdate.ok);
    check("positive: the rename applied", (await titleOf(sV)) === "MF section renamed");

    // =====================================================================
    section("");
    section("Direct-shortcut edges are rejected:");
    // =====================================================================
    // 4. Credential -> Subsection (skips Section)
    const credCS = await mkNode("credential");
    const orphanSub = await mkNode("subsection");
    await link(credCS, orphanSub);
    check("4. direct Credential -> Subsection is rejected", nf(await assertExactNodePathInCredential(credCS, orphanSub, "subsection")));
    check("4b. update through Credential -> Subsection is rejected", nf(await updateSubsection(adminId, credCS, orphanSub, { title: "X" })));

    // 5. Credential -> Unit (skips Section + Subsection) — the exact Codex reproduction.
    const credCU = await mkNode("credential");
    const directUnit = await mkNode("unit", { metadata: readingMeta });
    await link(credCU, directUnit);
    check("5. direct Credential -> Unit is rejected (Codex reproduction)", nf(await assertExactNodePathInCredential(credCU, directUnit, "unit")));
    check("5b. update through Credential -> Unit is rejected", nf(await updateUnit(adminId, credCU, directUnit, READING)));
    check("5c. archive through Credential -> Unit is rejected", nf(await archiveStructureNode(adminId, credCU, "unit", directUnit)));
    check("5d. delete through Credential -> Unit is rejected", nf(await deleteStructureNode(adminId, credCU, "unit", directUnit)));
    check("5e. move through Credential -> Unit is rejected", nf(await moveStructureNode(adminId, credCU, "unit", directUnit, "up")));
    check("5f. the malformed unit was NOT archived", (await query<{ s: string }>(`SELECT publication_status s FROM content_nodes WHERE id=$1`, [directUnit]))[0].s === "published");
    check("5g. the malformed unit was NOT deleted", !(await isDeleted(directUnit)));

    // 6. Section -> Unit (skips Subsection)
    const credSU = await mkNode("credential");
    const secSU = await mkNode("section");
    const unitSU = await mkNode("unit", { metadata: readingMeta });
    await link(credSU, secSU);
    await link(secSU, unitSU);
    check("6. direct Section -> Unit is rejected", nf(await assertExactNodePathInCredential(credSU, unitSU, "unit")));
    check("6b. update through Section -> Unit is rejected", nf(await updateUnit(adminId, credSU, unitSU, READING)));

    // =====================================================================
    section("");
    section("Multiple structural parents fail closed (no nearest-owner pick):");
    // =====================================================================
    // 7. Section with two Credential parents
    const credA = await mkNode("credential");
    const credB = await mkNode("credential");
    const sharedSection = await mkNode("section");
    await link(credA, sharedSection);
    await link(credB, sharedSection);
    check("7. Section with two Credential parents is rejected from A", nf(await assertExactNodePathInCredential(credA, sharedSection, "section")));
    check("7b. Section with two Credential parents is rejected from B", nf(await assertExactNodePathInCredential(credB, sharedSection, "section")));
    check("7c. update of a two-Credential Section is rejected", nf(await updateSection(adminId, credA, sharedSection, { title: "X" })));

    // 8. Subsection with two Section parents
    const credD = await mkNode("credential");
    const s8a = await mkNode("section");
    const s8b = await mkNode("section");
    const sharedSub = await mkNode("subsection");
    await link(credD, s8a);
    await link(credD, s8b, 2);
    await link(s8a, sharedSub);
    await link(s8b, sharedSub);
    check("8. Subsection with two Section parents is rejected", nf(await assertExactNodePathInCredential(credD, sharedSub, "subsection")));
    check("8b. update of a two-Section Subsection is rejected", nf(await updateSubsection(adminId, credD, sharedSub, { title: "X" })));

    // 9. Unit with two Subsection parents
    const credE = await mkNode("credential");
    const s9 = await mkNode("section");
    const sub9a = await mkNode("subsection");
    const sub9b = await mkNode("subsection");
    const sharedUnit = await mkNode("unit", { metadata: readingMeta });
    await link(credE, s9);
    await link(s9, sub9a);
    await link(s9, sub9b, 2);
    await link(sub9a, sharedUnit);
    await link(sub9b, sharedUnit);
    check("9. Unit with two Subsection parents is rejected", nf(await assertExactNodePathInCredential(credE, sharedUnit, "unit")));
    check("9b. update of a two-Subsection Unit is rejected", nf(await updateUnit(adminId, credE, sharedUnit, READING)));

    // 10. Valid full path PLUS a rogue direct Credential->Unit shortcut on the same unit
    const credF = await mkNode("credential");
    const s10 = await mkNode("section");
    const sub10 = await mkNode("subsection");
    const u10 = await mkNode("unit", { metadata: readingMeta });
    await link(credF, s10);
    await link(s10, sub10);
    await link(sub10, u10); // valid path
    await link(credF, u10, 2); // rogue shortcut -> u10 now has 2 parents
    check("10. valid path + rogue Credential->Unit shortcut is rejected", nf(await assertExactNodePathInCredential(credF, u10, "unit")));
    check("10b. the rogue edge is NOT silently ignored on update", nf(await updateUnit(adminId, credF, u10, READING)));

    // 11. Valid full path PLUS a second valid Credential path (Section under two Credentials)
    const credG = await mkNode("credential");
    const credH = await mkNode("credential");
    const s11 = await mkNode("section");
    const sub11 = await mkNode("subsection");
    const u11 = await mkNode("unit", { metadata: readingMeta });
    await link(credG, s11);
    await link(credH, s11, 2); // second credential path
    await link(s11, sub11);
    await link(sub11, u11);
    check("11. Unit whose Section has two Credential owners is rejected", nf(await assertExactNodePathInCredential(credG, u11, "unit")));

    // =====================================================================
    section("");
    section("Wrong-kind intermediates and Programme crossing are rejected:");
    // =====================================================================
    // 12. Wrong kind in the Section position (a Subsection sitting where a Section should be)
    const credI = await mkNode("credential");
    const wrongSectionKind = await mkNode("subsection"); // a subsection directly under the credential
    const sub12 = await mkNode("subsection");
    await link(credI, wrongSectionKind);
    await link(wrongSectionKind, sub12);
    check("12. wrong-kind node in the Section position is rejected", nf(await assertExactNodePathInCredential(credI, sub12, "subsection")));

    // 13. Wrong kind in the Subsection position (a Section sitting where a Subsection should be)
    const credJ = await mkNode("credential");
    const s13 = await mkNode("section");
    const wrongSubKind = await mkNode("section"); // a section where a subsection should be
    const u13 = await mkNode("unit", { metadata: readingMeta });
    await link(credJ, s13);
    await link(s13, wrongSubKind);
    await link(wrongSubKind, u13);
    check("13. wrong-kind node in the Subsection position is rejected", nf(await assertExactNodePathInCredential(credJ, u13, "unit")));

    // 14. Wrong-kind TARGET (ask for a Section, pass a Unit id)
    check("14. a wrong-kind target is rejected", nf(await assertExactNodePathInCredential(credV, uV, "section")));

    // 15. Programme in the authored path
    const credK = await mkNode("credential");
    const programme = await mkNode("programme");
    const subUnderProg = await mkNode("subsection");
    const uUnderProg = await mkNode("unit", { metadata: readingMeta });
    await link(credK, programme);
    await link(programme, subUnderProg);
    await link(subUnderProg, uUnderProg);
    check("15. a Programme in the authored path is rejected", nf(await assertExactNodePathInCredential(credK, uUnderProg, "unit")));

    // =====================================================================
    section("");
    section("Orphans, cycles, and bad ids fail safely:");
    // =====================================================================
    // 16-18 orphans (no structural parent)
    const orphanSection = await mkNode("section");
    const orphanSubsection = await mkNode("subsection");
    const orphanUnit = await mkNode("unit", { metadata: readingMeta });
    check("16. an orphan Section is rejected", nf(await assertExactNodePathInCredential(credV, orphanSection, "section")));
    check("17. an orphan Subsection is rejected", nf(await assertExactNodePathInCredential(credV, orphanSubsection, "subsection")));
    check("18. an orphan Unit is rejected", nf(await assertExactNodePathInCredential(credV, orphanUnit, "unit")));

    // 19. Cyclic structural graph must fail safely and not hang.
    const credL = await mkNode("credential");
    const cycA = await mkNode("section");
    const cycB = await mkNode("subsection");
    await link(credL, cycA);
    await link(cycA, cycB);
    // D7-RR3-003: the back edge (cycB -> cycA) is created in a ROLLBACK-ONLY transaction and the
    // assertions run on that same client, so a cyclic `contains` edge is NEVER globally committed —
    // a hard kill cannot leave a cycle that would hang the Day 1 (cycle-unsafe) VISIBLE_CTE. The
    // bounded exact-path walk terminates safely even with the cycle present in the transaction.
    await rollbackTx(async (tx) => {
      await tx.query(`INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1, $2, 'contains', 2)`, [cycB, cycA]);
      check("19. a cyclic structural graph is rejected without hanging", nf(await assertExactNodePathInCredential(credL, cycB, "subsection", tx)));
      check("19b. a node inside the cycle is also rejected", nf(await assertExactNodePathInCredential(credL, cycA, "section", tx)));
    });
    // Prove the cycle edge was never committed globally (rollback safety).
    check(
      "19c. the cycle edge was never committed globally (rollback-only)",
      (await query<{ n: number }>(`SELECT count(*)::int n FROM content_links WHERE parent_id=$1 AND child_id=$2 AND relation='contains'`, [cycB, cycA]))[0].n === 0,
    );

    // 20. Nonexistent but well-formed UUID
    check("20. a well-formed nonexistent UUID is safely rejected", nf(await assertExactNodePathInCredential(credV, randomUUID(), "section")));
    // 21. Malformed UUID
    check("21. a malformed UUID is safely rejected", nf(await assertExactNodePathInCredential(credV, "not-a-uuid", "section")));

    // =====================================================================
    section("");
    section("Create under malformed / multi-owned parents is rejected:");
    // =====================================================================
    // 22. Create Subsection under a two-Credential Section
    check("22. create Subsection under a multi-owned Section is rejected", nf(await createSubsection(adminId, credA, sharedSection, { title: "X" })));
    // 23. Create Unit under a two-Section Subsection
    check("23. create Unit under a multi-owned Subsection is rejected", nf(await createUnit(adminId, credD, sharedSub, READING)));
    // create Unit under a direct Credential->Subsection (malformed parent path)
    check("23b. create Unit under a Credential-parented Subsection is rejected", nf(await createUnit(adminId, credCS, orphanSub, READING)));

    // =====================================================================
    section("");
    section("Every mutation kind is rejected through a malformed path (Unit with 2 subsections):");
    // =====================================================================
    check("24. update through malformed path is rejected", nf(await updateUnit(adminId, credE, sharedUnit, READING)));
    check("25. archive through malformed path is rejected", nf(await archiveStructureNode(adminId, credE, "unit", sharedUnit)));
    check("25b. delete through malformed path is rejected", nf(await deleteStructureNode(adminId, credE, "unit", sharedUnit)));
    check("26. move-up through malformed path is rejected", nf(await moveStructureNode(adminId, credE, "unit", sharedUnit, "up")));
    check("26b. move-down through malformed path is rejected", nf(await moveStructureNode(adminId, credE, "unit", sharedUnit, "down")));
    // 27. Explicit reorder whose parent is a two-Section Subsection
    check("27. explicit reorder under a multi-parent Subsection is rejected", nf(await reorderChildren(adminId, credD, sharedSub, "unit", [sharedUnit])));

    // =====================================================================
    section("");
    section("D7-RX-002 — cross-context delete of a foreign history-bearing Unit is not_found:");
    // =====================================================================
    const credOwner = await mkNode("credential");
    const sOwner = await mkNode("section");
    const subOwner = await mkNode("subsection");
    const uOwner = await mkNode("unit", { metadata: { unit_type: "mcq", mcq: { pass_mark: 50, attempt_limit: 1, questions: [{ id: "q1", prompt: "p", options: [{ id: "o1", text: "a" }, { id: "o2", text: "b" }], correct_option_ids: ["o2"] }] } } });
    await link(credOwner, sOwner);
    await link(sOwner, subOwner);
    await link(subOwner, uOwner);
    await query(`INSERT INTO enrollments (user_id, node_id, status) VALUES ($1,$2,'active')`, [learnerId, credOwner]);
    await query(`INSERT INTO progress_records (user_id, node_id, status, completion) VALUES ($1,$2,'completed',1)`, [learnerId, uOwner]);
    await query(
      `INSERT INTO assessment_attempts (user_id, node_id, credential_id, attempt_number, status, score, max_score, percentage, pass_mark, passed, submitted_at, graded_at)
       VALUES ($1,$2,$3,1,'passed',1,1,100,50,true,now(),now())`,
      [learnerId, uOwner, credOwner],
    );
    // From a DIFFERENT credential's context, delete of uOwner (which has learner history) must be
    // not_found (context first), NOT conflict (which would leak that a foreign unit has history).
    const foreignDelete = await deleteStructureNode(adminId, credV, "unit", uOwner);
    check("28. foreign-context delete of a history-bearing Unit returns not_found (not conflict)", nf(foreignDelete));
    check("28b. the foreign unit still exists", !(await isDeleted(uOwner)));
    check("28c. its progress row is intact", (await query<{ n: number }>(`SELECT count(*)::int n FROM progress_records WHERE node_id=$1`, [uOwner]))[0].n === 1);
    check("28d. its attempt row is intact", (await query<{ n: number }>(`SELECT count(*)::int n FROM assessment_attempts WHERE node_id=$1`, [uOwner]))[0].n === 1);
    // And the correct-context delete of that same history-bearing unit is conflict (not not_found).
    const ownedDelete = await deleteStructureNode(adminId, credOwner, "unit", uOwner);
    check("28e. correct-context delete of the history-bearing Unit is conflict", !ownedDelete.ok && ownedDelete.code === "conflict");

    // =====================================================================
    section("");
    section("Publish readiness + publish action reject an ambiguous graph:");
    // =====================================================================
    // Build a credential with an otherwise-valid tree whose unit is ALSO parented by a second
    // subsection (multi-parent) -> ambiguous. Give it full catalogue metadata so only the
    // structural ambiguity blocks publication.
    const credP = randomUUID();
    ids.push(credP);
    await query(
      `INSERT INTO content_nodes (id, node_type, slug, title, code, organisation, summary, metadata, publication_status, visibility)
       VALUES ($1,'credential',$2,$3,'MFP01','Org','About','{"author":"A"}'::jsonb,'draft','hidden')`,
      [credP, `it-mf-credp-${tag}`, `MF Publish ${tag}`],
    );
    const pSec = await mkNode("section");
    const pSub = await mkNode("subsection");
    const pSub2 = await mkNode("subsection");
    const pUnit = await mkNode("unit", { metadata: readingMeta });
    await link(credP, pSec);
    await link(pSec, pSub);
    await link(pSec, pSub2, 2);
    await link(pSub, pUnit);
    await link(pSub2, pUnit); // pUnit now has two subsection parents -> ambiguous
    const readiness = await getPublishReadinessReport(adminId, credP);
    check(
      "29. publish readiness reports the ambiguous (multi-parent) structure",
      readiness.ok && !readiness.value.ok && readiness.value.structureErrors.some((e) => /more than one parent|ambiguous/i.test(e.message)),
    );
    const pubAttempt = await publishNode(adminId, "credential", credP);
    check("29b. the publish action rejects the ambiguous graph", !pubAttempt.ok && pubAttempt.code === "not_publishable");
    check("29c. the credential stayed draft after the refused publish", (await query<{ s: string }>(`SELECT publication_status s FROM content_nodes WHERE id=$1`, [credP]))[0].s === "draft");

    // =====================================================================
    section("");
    section("No side effects — the rejected malformed mutations changed nothing:");
    // =====================================================================
    check("30. no audit event was written by any rejected malformed mutation", (await auditCount()) === auditStart + 1);
    // (+1 is the single positive-control Section rename above.)
    check("30b. the multi-parent Unit's title is unchanged", (await titleOf(sharedUnit))?.startsWith("MF unit"));
    check("30c. the direct-credential Unit's title is unchanged", (await titleOf(directUnit))?.startsWith("MF unit"));
    const linkCount = (await query<{ n: number }>(`SELECT count(*)::int n FROM content_links WHERE child_id = ANY($1::uuid[])`, [ids]))[0].n;
    check("30d. malformed content_links still present (nothing was deleted by a rejected op)", linkCount > 0);
  } finally {
    await query(`DELETE FROM audit_events WHERE actor_id = $1`, [adminId]);
    await query(`DELETE FROM assessment_attempts WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM progress_records WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM enrollments WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [ids]);
    await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [ids]);
    await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[adminId, learnerId]]);
    await closePool();
  }

  summarize("builder-context-malformed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
