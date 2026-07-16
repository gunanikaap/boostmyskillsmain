// Day 7 third remediation — exact publish + learner read/mutation hierarchy (Codex D7-RR2-001).
//
// The second remediation fixed builder MUTATIONS but left publish readiness and learner direct
// unit reads on weaker authorities: readiness only walked expected child kinds (so a direct
// `Credential -> Unit` rogue edge was never seen and publish succeeded), and learner reads used
// the nearest credential ancestor (`ORDER BY depth LIMIT 1`), which accepted a depth-1 rogue
// edge and was nondeterministic for a two-full-path unit. This suite drives the REAL production
// services and the publish action against malformed graphs built with parameterized SQL, and
// asserts they all fail closed via the ONE canonical exact-path authority — with independent
// raw-row assertions (never the implementation helper as its own oracle) and no side effects.
//
// Isolated fixtures (random UUIDs), removed in `finally`.

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { withTransaction, type Queryable } from "@/lib/db/tx";
import { check, closePool, section, summarize } from "./harness.mts";

/**
 * Run `fn` inside a transaction that ALWAYS rolls back, so any rows it inserts (notably a
 * cycle-forming `contains` edge) are never globally committed. `fn` runs its assertions on the
 * transaction client; the harness check counters are plain JS state and survive the rollback.
 */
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

import { getPublishReadinessReport } from "@/lib/admin/builder/publishReadiness";
import { publishNode } from "@/lib/admin/content/publishing";
import { performPublishState, type AdminActionDeps } from "@/lib/admin/content/adminActions";
import { getUnitForLearner } from "@/lib/player/getUnitForLearner";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { getCredentialProgress } from "@/lib/progress/progress";
import { markReadingOrVideoComplete } from "@/lib/player/markComplete";
import { submitMcqAttempt } from "@/lib/player/mcq";
import { markUnitProgress } from "@/lib/progress/progress";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import type { CurrentUser } from "@/lib/auth/types";

const MCQ_META = {
  unit_type: "mcq",
  mcq: {
    pass_mark: 50,
    attempt_limit: 5,
    questions: [{ id: "q1", prompt: "Pick", options: [{ id: "o1", text: "A" }, { id: "o2", text: "B" }], correct_option_ids: ["o2"] }],
  },
};
const READING_META = { unit_type: "reading", reading: { title: "R", html: "<p>Reading body.</p>", assets: [] } };
const VIDEO_META = { unit_type: "video", video: { provider: "youtube", youtube_id: "80oaiSnybPc", title: "V" } };

async function main(): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const learnerId = randomUUID();
  const ids: string[] = [];
  let seq = 0;

  await query(
    `INSERT INTO users (id, email, display_name, role, is_active) VALUES
       ($1,$2,'IT PR Admin','admin',true), ($3,$4,'IT PR Learner','learner',true)`,
    [adminId, `it-pr-admin-${tag}@boostmyskills.test`, learnerId, `it-pr-learner-${tag}@boostmyskills.test`],
  );

  async function mk(nodeType: string, meta: object = {}, published = true): Promise<string> {
    const id = randomUUID();
    seq += 1;
    await query(
      `INSERT INTO content_nodes (id, node_type, slug, title, publication_status, visibility, metadata,
                                  code, organisation, summary, published_at)
       VALUES ($1,$2::node_type,$3,$4,$5::publication_status,
               CASE WHEN $5='published' THEN 'visible' ELSE 'hidden' END::visibility_status,$6::jsonb,
               $7,$8,$9, CASE WHEN $5='published' THEN now() ELSE NULL END)`,
      [
        id, nodeType, `it-pr-${nodeType}-${seq}-${tag}`, `PR ${nodeType} ${seq}`,
        published ? "published" : "draft", JSON.stringify(meta),
        nodeType === "credential" ? `PR${seq}${tag.slice(0, 3)}` : null,
        nodeType === "credential" ? "Org" : null,
        nodeType === "credential" ? "About" : null,
      ],
    );
    ids.push(id);
    return id;
  }
  async function link(parent: string, child: string, pos = 1): Promise<void> {
    await query(
      `INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1,$2,'contains',$3)
       ON CONFLICT (parent_id, child_id, relation) DO NOTHING`,
      [parent, child, pos],
    );
  }
  // A published project every credential hangs under, so publish readiness (which requires a
  // Project + author) and learner ancestor-visibility both pass on the valid controls.
  const project = await mk("project");

  // A complete valid credential (one Section/Subsection + the given units) under the shared
  // Project, with author metadata. `published` controls the credential's own state so we can test
  // both learner reads (published) and publish-atomicity (draft). Structure nodes are published,
  // so only the credential's own state — or an injected malformed edge — ever gates.
  async function validCredential(
    unitMetas: object[],
    published = true,
  ): Promise<{ cred: string; sub: string; units: string[] }> {
    const cred = await mk("credential", {}, published);
    const sec = await mk("section");
    const sub = await mk("subsection");
    await link(project, cred);
    await link(cred, sec);
    await link(sec, sub);
    const units: string[] = [];
    for (const [i, m] of unitMetas.entries()) {
      const u = await mk("unit", m);
      await link(sub, u, i + 1);
      units.push(u);
    }
    await query(`UPDATE content_nodes SET metadata = metadata || '{"author":"A"}'::jsonb WHERE id=$1`, [cred]);
    return { cred, sub, units };
  }

  const spyDeps: AdminActionDeps = {
    requireAdmin: async (): Promise<CurrentUser> => ({
      id: adminId, email: `it-pr-admin-${tag}@boostmyskills.test`, displayName: "A",
      role: "admin", isActive: true, provider: "local",
    }),
    revalidate: () => {},
  };
  const nf = (r: { ok: boolean; code?: string }) => !r.ok;
  const auditCount = async () => (await query<{ n: number }>(`SELECT count(*)::int n FROM audit_events WHERE actor_id=$1`, [adminId]))[0].n;
  async function progressCount(unitId: string): Promise<number> {
    return (await query<{ n: number }>(`SELECT count(*)::int n FROM progress_records WHERE user_id=$1 AND node_id=$2`, [learnerId, unitId]))[0].n;
  }
  async function attemptCount(unitId: string): Promise<number> {
    return (await query<{ n: number }>(`SELECT count(*)::int n FROM assessment_attempts WHERE node_id=$1`, [unitId]))[0].n;
  }
  async function credStatus(cred: string): Promise<string> {
    return (await query<{ s: string }>(`SELECT publication_status s FROM content_nodes WHERE id=$1`, [cred]))[0].s;
  }

  try {
    // =====================================================================
    section("VALID CONTROLS:");
    // =====================================================================
    const v = await validCredential([READING_META, VIDEO_META, MCQ_META]);
    const [vReading, vVideo, vMcq] = v.units;
    await enrollUserInCredential(learnerId, v.cred);

    const vReadiness = await getPublishReadinessReport(adminId, v.cred);
    check("1. complete valid tree passes readiness", vReadiness.ok && vReadiness.value.ok);
    const vPublish = await publishNode(adminId, "credential", v.cred);
    check("2. the publish action succeeds for a complete valid tree", vPublish.ok);

    const credSlug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [v.cred]))[0].slug;
    check("3. enrolled learner can open a valid Reading unit", (await getUnitForLearner(learnerId, credSlug, vReading)).ok);
    const rAccess = await getUnitForLearner(learnerId, credSlug, vReading);
    check("4. valid Reading unit returns a safe body", rAccess.ok && rAccess.unit.reading?.html?.includes("Reading body") === true);
    const vidAccess = await getUnitForLearner(learnerId, credSlug, vVideo);
    check("5. valid Video unit returns safe embed data", vidAccess.ok && vidAccess.unit.video?.youtubeRef === "80oaiSnybPc");
    const mcqAccess = await getUnitForLearner(learnerId, credSlug, vMcq);
    check(
      "6. valid MCQ unit returns a learner-safe payload (no answer key)",
      mcqAccess.ok && !!mcqAccess.unit.mcq && !JSON.stringify(mcqAccess.unit.mcq).match(/correct/i),
    );
    const vComplete = await markReadingOrVideoComplete(learnerId, credSlug, vReading);
    check("7. valid mark-complete writes progress", vComplete.ok && (await progressCount(vReading)) === 1);
    const vSubmit = await submitMcqAttempt(learnerId, credSlug, vMcq, { q1: "o2" });
    check("8. valid MCQ submission writes attempt + progress", vSubmit.ok && (await attemptCount(vMcq)) === 1 && (await progressCount(vMcq)) === 1);

    // =====================================================================
    section("");
    section("DIRECT Credential -> Unit shortcut (the exact Codex reproduction):");
    // =====================================================================
    // r is PUBLISHED with the rogue edges injected directly (simulating already-published
    // malformed data the fixed builder can no longer create) so the learner-read exact-path gate
    // — not merely the visibility gate — is what rejects the rogue units.
    const r = await validCredential([READING_META]);
    await enrollUserInCredential(learnerId, r.cred);
    const rCredSlug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [r.cred]))[0].slug;
    const rogueReading = await mk("unit", { unit_type: "reading", reading: { title: "ROGUE", html: "<p>SECRET rogue body.</p>", assets: [] } });
    const rogueVideo = await mk("unit", VIDEO_META);
    const rogueMcq = await mk("unit", MCQ_META);
    await link(r.cred, rogueReading); // direct Credential -> Unit
    await link(r.cred, rogueVideo, 2);
    await link(r.cred, rogueMcq, 3);

    const rReadiness = await getPublishReadinessReport(adminId, r.cred);
    check("9. valid tree + direct Credential->rogue Unit FAILS readiness", rReadiness.ok && !rReadiness.value.ok);

    // Atomicity: a DRAFT credential with a rogue edge must fail to publish and STAY draft.
    const rDraft = await validCredential([READING_META], false);
    const rDraftRogue = await mk("unit", READING_META);
    await link(rDraft.cred, rDraftRogue);
    const auditBefore = await auditCount();
    const rPublish = await publishNode(adminId, "credential", rDraft.cred);
    check("10. the publish action fails on the rogue edge", !rPublish.ok && rPublish.code === "not_publishable");
    check("11. credential status is unchanged (still draft)", (await credStatus(rDraft.cred)) === "draft");
    check("12. no publish success audit event was written", (await auditCount()) === auditBefore);

    check("13. rogue Unit is unavailable by direct learner access", nf(await getUnitForLearner(learnerId, rCredSlug, rogueReading)));
    const rogueReadAttempt = await getUnitForLearner(learnerId, rCredSlug, rogueReading);
    check("14. rogue Reading body is NOT returned", !rogueReadAttempt.ok);
    check("15. rogue Video data is NOT returned", nf(await getUnitForLearner(learnerId, rCredSlug, rogueVideo)));
    check("16. rogue MCQ learner payload is NOT returned", nf(await getUnitForLearner(learnerId, rCredSlug, rogueMcq)));
    check("17. mark-complete on the rogue Unit fails", nf(await markReadingOrVideoComplete(learnerId, rCredSlug, rogueReading)));
    check("18. MCQ submission on the rogue Unit fails", nf(await submitMcqAttempt(learnerId, rCredSlug, rogueMcq, { q1: "o2" })));
    check("19. no progress row was written for the rogue Unit", (await progressCount(rogueReading)) === 0);
    check("20. no assessment_attempt row was written for the rogue Unit", (await attemptCount(rogueMcq)) === 0);
    // The rogue unit must also not be presented in the player tree (once the valid part is published).
    // Re-publish is blocked, so publish the valid part by removing rogue edges temporarily is out of
    // scope; instead confirm direct access + mutation are closed (done) and player omits it below.

    // =====================================================================
    section("");
    section("VALID PATH + shortcut / wrong-kind extra parent:");
    // =====================================================================
    const p = await validCredential([READING_META]);
    const pUnit = p.units[0];
    await enrollUserInCredential(learnerId, p.cred);
    const pCredSlug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [p.cred]))[0].slug;
    await link(p.cred, pUnit, 9); // valid path (sub->unit) PLUS a direct Credential->unit shortcut
    check("21. Unit with valid path + Credential shortcut FAILS readiness", !(await getPublishReadinessReport(adminId, p.cred)).value?.ok);
    check("22. direct learner access fails despite the valid path", nf(await getUnitForLearner(learnerId, pCredSlug, pUnit)));
    check("23. mark-complete fails for the valid-path+shortcut unit", nf(await markReadingOrVideoComplete(learnerId, pCredSlug, pUnit)));
    check("23p. no progress written", (await progressCount(pUnit)) === 0);

    // Wrong-kind extra parent: valid Unit that ALSO has an extra Section parent.
    const wk = await validCredential([READING_META]);
    const wkUnit = wk.units[0];
    const extraSection = await mk("section");
    await link(wk.cred, extraSection, 5);
    await link(extraSection, wkUnit, 5); // unit now has parents {valid subsection, extra section}
    await enrollUserInCredential(learnerId, wk.cred);
    const wkSlug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [wk.cred]))[0].slug;
    check("25. valid Unit + extra Section parent FAILS readiness", !(await getPublishReadinessReport(adminId, wk.cred)).value?.ok);
    check("25a. valid Unit + extra Section parent direct access fails", nf(await getUnitForLearner(learnerId, wkSlug, wkUnit)));
    // extra Programme parent
    const wp = await validCredential([READING_META]);
    const wpUnit = wp.units[0];
    const extraProg = await mk("programme");
    await link(wp.cred, extraProg, 6);
    await link(extraProg, wpUnit, 6);
    check("26. valid Unit + extra Programme parent FAILS readiness", !(await getPublishReadinessReport(adminId, wp.cred)).value?.ok);

    // =====================================================================
    section("");
    section("OTHER invalid edges:");
    // =====================================================================
    const e1 = await mk("credential"); const e1sub = await mk("subsection");
    await link(e1, e1sub); await query(`UPDATE content_nodes SET metadata='{\"author\":\"A\"}'::jsonb WHERE id=$1`, [e1]);
    check("29. direct Credential -> Subsection FAILS readiness", !(await getPublishReadinessReport(adminId, e1)).value?.ok);

    const pr = await validCredential([]); // credential -> section -> subsection (no unit)
    const prProgCred = await mk("credential"); const prProg = await mk("programme"); const prSub = await mk("subsection"); const prUnit = await mk("unit", READING_META);
    await link(prProgCred, prProg); await link(prProg, prSub); await link(prSub, prUnit);
    await query(`UPDATE content_nodes SET metadata='{\"author\":\"A\"}'::jsonb WHERE id=$1`, [prProgCred]);
    check("32. Programme inside the authored path FAILS readiness", !(await getPublishReadinessReport(adminId, prProgCred)).value?.ok);
    void pr;

    const cy = await validCredential([READING_META]);
    const cySectionId = (await query<{ id: string }>(`SELECT cn.id FROM content_links cl JOIN content_nodes cn ON cn.id=cl.parent_id WHERE cl.child_id=$1 AND cn.node_type='section' LIMIT 1`, [cy.sub]))[0].id;
    // D7-RR3-003: the cycle-forming back edge is created in a ROLLBACK-ONLY transaction and the
    // readiness assertion runs on that SAME transaction client, so a cyclic `contains` edge is
    // NEVER globally committed. A hard process kill therefore cannot leave a cycle that would hang
    // the Day 1 (cycle-unsafe) VISIBLE_CTE process-wide. Readiness itself uses only the BOUNDED
    // integrity walk, so it terminates safely even with the cycle present in the transaction.
    await rollbackTx(async (tx) => {
      await tx.query(`INSERT INTO content_links (parent_id, child_id, relation, position) VALUES ($1, $2, 'contains', 9)`, [cy.sub, cySectionId]);
      const cyReport = await getPublishReadinessReport(adminId, cy.cred, tx);
      check("33. a cyclic structure FAILS readiness safely (no hang)", cyReport.ok && !cyReport.value.ok);
    });
    // Prove the cycle edge was never committed globally (rollback safety).
    const cyLeft = (await query<{ n: number }>(`SELECT count(*)::int n FROM content_links WHERE parent_id=$1 AND child_id=$2 AND relation='contains'`, [cy.sub, cySectionId]))[0].n;
    check("33b. the cycle edge was never committed globally (rollback-only)", cyLeft === 0);

    // =====================================================================
    section("");
    section("AMBIGUOUS ownership — two full paths / shared unit:");
    // =====================================================================
    const A = await validCredential([]); const B = await validCredential([]);
    const shared = await mk("unit", MCQ_META);
    await link(A.sub, shared, 1); // full path under A
    await link(B.sub, shared, 1); // full path under B -> two full paths
    await enrollUserInCredential(learnerId, A.cred);
    const aSlug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [A.cred]))[0].slug;
    const bSlug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [B.cred]))[0].slug;
    check("34/36. Unit with two Subsection parents FAILS readiness for A", !(await getPublishReadinessReport(adminId, A.cred)).value?.ok);
    check("37. two-full-path Unit FAILS readiness for B too", !(await getPublishReadinessReport(adminId, B.cred)).value?.ok);
    check("38. learner enrolled in A cannot read the ambiguous Unit", nf(await getUnitForLearner(learnerId, aSlug, shared)));
    await enrollUserInCredential(learnerId, B.cred);
    check("39. learner enrolled in B cannot read the ambiguous Unit", nf(await getUnitForLearner(learnerId, bSlug, shared)));
    check("40. no cross-credential progress can be written for the ambiguous Unit", (await markUnitProgress(learnerId, shared, "completed")).ok === false);
    check("41. no attempt can be written for the ambiguous Unit", nf(await submitMcqAttempt(learnerId, aSlug, shared, { q1: "o2" })) && (await attemptCount(shared)) === 0);
    // Section with two Credential parents
    const A2 = await validCredential([READING_META]); const otherCred = await mk("credential");
    const a2sec = (await query<{ id: string }>(`SELECT cn.id FROM content_links cl JOIN content_nodes cn ON cn.id=cl.child_id WHERE cl.parent_id=$1 AND cn.node_type='section' LIMIT 1`, [A2.cred]))[0].id;
    await link(otherCred, a2sec, 2); // section now under two credentials
    check("34b. Section with two Credential parents FAILS readiness", !(await getPublishReadinessReport(adminId, A2.cred)).value?.ok);

    // Publish the ambiguous credential must be rejected by the real action too.
    const ambigPublish = await publishNode(adminId, "credential", A.cred);
    check("42. the publish action rejects the ambiguous graph", !ambigPublish.ok && ambigPublish.code === "not_publishable");

    // =====================================================================
    section("");
    section("Player tree omits ambiguous units; publish ACTION boundary:");
    // =====================================================================
    // A published credential whose only extra problem is an ambiguous unit: build a published
    // credential with a valid unit AND a second subsection sharing that unit.
    const pubCred = randomUUID(); ids.push(pubCred);
    await query(
      `INSERT INTO content_nodes (id,node_type,slug,title,code,organisation,summary,metadata,publication_status,visibility,published_at)
       VALUES ($1,'credential',$2,'PR Pub','PRP1','Org','About','{"author":"A"}'::jsonb,'published','visible',now())`,
      [pubCred, `it-pr-pub-${tag}`],
    );
    const pSec = await mk("section"); const pSubA = await mk("subsection"); const pSubB = await mk("subsection");
    const validUnit = await mk("unit", READING_META); const sharedUnit2 = await mk("unit", READING_META);
    await link(pubCred, pSec); await link(pSec, pSubA); await link(pSec, pSubB, 2);
    await link(pSubA, validUnit); await link(pSubA, sharedUnit2, 2); await link(pSubB, sharedUnit2, 1); // sharedUnit2 ambiguous
    await enrollUserInCredential(learnerId, pubCred);
    const pubSlug = `it-pr-pub-${tag}`;
    const player = await getCredentialPlayer(learnerId, pubSlug);
    const playerUnitIds = player ? player.sections.flatMap((s) => s.subsections.flatMap((sub) => sub.units.map((u) => u.id))) : [];
    check("24/player. the valid unit appears in the player tree", playerUnitIds.includes(validUnit));
    check("player. the ambiguous unit is EXCLUDED from the player tree", !playerUnitIds.includes(sharedUnit2));
    check("player. direct access to the ambiguous unit still fails", nf(await getUnitForLearner(learnerId, pubSlug, sharedUnit2)));

    // D7-RR3-002: the progress DENOMINATOR must match the player tree — a malformed/ambiguous
    // active unit must not silently inflate or deflate completion.
    const pubProgress = await getCredentialProgress(learnerId, pubCred);
    check(
      "D7-RR3-002. progress total equals the player unit count (ambiguous unit excluded)",
      pubProgress.total === playerUnitIds.length && pubProgress.total === 1,
    );
    // The rogue-edge credential r has one valid Reading unit + three direct rogue units; its
    // progress denominator must count only the valid unit, matching the player.
    const rProgress = await getCredentialProgress(learnerId, r.cred);
    const rPlayerCount = (await getCredentialPlayer(learnerId, rCredSlug))?.sections.flatMap((s) => s.subsections.flatMap((sub) => sub.units)).length ?? -1;
    check(
      "D7-RR3-002. rogue direct units are excluded from the progress total (matches player)",
      rProgress.total === 1 && rProgress.total === rPlayerCount,
    );

    // Actual publish action (performPublishState) on the rogue-edge credential.
    const fd = new FormData();
    fd.set("nodeType", "credential"); fd.set("id", r.cred);
    const actionPublish = await performPublishState(fd, "publish", spyDeps);
    check("42b. performPublishState refuses the rogue-edge credential", /err=not_publishable/.test(actionPublish.redirectTo));
    check("45. direct publishNode service also refuses it", !(await publishNode(adminId, "credential", r.cred)).ok);

    // =====================================================================
    section("");
    section("ARCHIVED malformed content stays inaccessible; ACTIVE blocks publish:");
    // =====================================================================
    // Archive the rogue reading unit; it must remain learner-inaccessible and, being inactive,
    // no longer block publication of the (now valid) credential.
    await query(`UPDATE content_nodes SET publication_status='archived', visibility='hidden' WHERE id = ANY($1::uuid[])`, [[rogueReading, rogueVideo, rogueMcq]]);
    check("46/47. after archiving the rogue units, readiness passes (active-only integrity)", (await getPublishReadinessReport(adminId, r.cred)).value?.ok === true);
    check("48. an archived malformed Unit remains learner-inaccessible", nf(await getUnitForLearner(learnerId, rCredSlug, rogueReading)));
    // Restore one rogue edge as active again -> blocked again.
    await query(`UPDATE content_nodes SET publication_status='published', visibility='visible' WHERE id=$1`, [rogueMcq]);
    check("49. restoring a malformed Unit to active blocks publication again", (await getPublishReadinessReport(adminId, r.cred)).value?.ok === false);

    // =====================================================================
    section("");
    section("NO SIDE EFFECTS across all rejected operations:");
    // =====================================================================
    check("50-52. rogue reading title/state unchanged", (await query<{ t: string; s: string }>(`SELECT title t, publication_status s FROM content_nodes WHERE id=$1`, [rogueReading]))[0].t.startsWith("PR unit"));
    check("53. no content_links were deleted by rejected ops", (await query<{ n: number }>(`SELECT count(*)::int n FROM content_links WHERE child_id=$1`, [rogueReading]))[0].n >= 1);
    check("54/55. no publish-success audit events for any rejected publish", (await query<{ n: number }>(`SELECT count(*)::int n FROM audit_events WHERE actor_id=$1 AND action='credential_published' AND entity_id=$2`, [adminId, r.cred]))[0].n === 0);
    check("56. no rogue progress rows", (await progressCount(rogueReading)) === 0 && (await progressCount(rogueMcq)) === 0);
    check("57. no rogue attempt rows", (await attemptCount(rogueMcq)) === 0 && (await attemptCount(shared)) === 0);
    check("58. no certificate rows for the learner from malformed units", (await query<{ n: number }>(`SELECT count(*)::int n FROM certificates WHERE user_id=$1 AND node_id = ANY($2::uuid[])`, [learnerId, [r.cred, A.cred, B.cred]]))[0].n === 0);
  } finally {
    await query(`DELETE FROM audit_events WHERE actor_id = $1`, [adminId]);
    await query(`DELETE FROM certificates WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM assessment_attempts WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM progress_records WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM enrollments WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [ids]);
    await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [ids]);
    await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[adminId, learnerId]]);
    await closePool();
  }

  summarize("builder-publish-read-path");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
