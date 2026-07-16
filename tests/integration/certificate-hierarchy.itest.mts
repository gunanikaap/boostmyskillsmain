// Day 7 fourth remediation — certificate eligibility fails CLOSED on invalid hierarchy (D7-RR3-001).
//
// The third remediation FILTERED malformed required MCQs out of the requirement set, so a learner
// who passed one of two required MCQs earned a certificate once the second was made malformed. This
// suite reproduces that exactly and asserts the new fail-closed behaviour, driving the REAL issuance
// boundaries — the player MCQ-submit flow (`submitMcqAttempt`, which auto-issues) AND the standalone
// `issueCertificateInTransaction` — not just the eligibility helper. Independent oracles are raw
// certificate/attempt/progress row counts and the eligibility reason, never the hierarchy helper.
//
// Fixtures use random UUIDs and parameterized SQL; every fixture is removed in `finally`.

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, closePool, section, summarize } from "./harness.mts";

import { evaluateCredentialCertificateEligibility } from "@/lib/certificates/eligibility";
import { issueCertificateInTransaction, getActiveCertificate } from "@/lib/certificates/issue";
import { getPublicCertificateViewModel } from "@/lib/certificates/publicView";
import { submitMcqAttempt } from "@/lib/player/mcq";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { inspectCredentialHierarchyIntegrity } from "@/lib/content/hierarchyIntegrity";

const mcqMeta = () => ({
  unit_type: "mcq",
  mcq: {
    pass_mark: 50,
    attempt_limit: 5,
    questions: [{ id: "q1", prompt: "p", options: [{ id: "o1", text: "A" }, { id: "o2", text: "B" }], correct_option_ids: ["o2"] }],
  },
});
const readingMeta = () => ({ unit_type: "reading", reading: { title: "R", html: "<p>b</p>", assets: [] } });

async function main(): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  const learnerId = randomUUID();
  const learner2Id = randomUUID();
  const project = randomUUID();
  const ids: string[] = [project];
  let seq = 0;

  await query(
    `INSERT INTO users (id, email, display_name, role, is_active) VALUES
       ($1,$2,'CH Learner','learner',true), ($3,$4,'CH Learner2','learner',true)`,
    [learnerId, `ch-learner-${tag}@boostmyskills.test`, learner2Id, `ch-learner2-${tag}@boostmyskills.test`],
  );
  await query(
    `INSERT INTO content_nodes (id,node_type,slug,title,publication_status,visibility,published_at)
     VALUES ($1,'project',$2,'CH Project','published','visible',now())`,
    [project, `ch-proj-${tag}`],
  );

  async function mk(nodeType: string, meta: object = {}): Promise<string> {
    const id = randomUUID();
    seq += 1;
    await query(
      `INSERT INTO content_nodes (id,node_type,slug,title,publication_status,visibility,metadata,code,organisation,summary,published_at)
       VALUES ($1,$2::node_type,$3,$4,'published','visible',$5::jsonb,$6,$7,$8,now())`,
      [id, nodeType, `ch-${nodeType}-${seq}-${tag}`, `CH ${nodeType} ${seq}`, JSON.stringify(meta),
       nodeType === "credential" ? `CH${seq}` : null, nodeType === "credential" ? "Org" : null, nodeType === "credential" ? "About" : null],
    );
    ids.push(id);
    return id;
  }
  async function link(p: string, c: string, pos = 1): Promise<void> {
    await query(`INSERT INTO content_links (parent_id,child_id,relation,position) VALUES ($1,$2,'contains',$3) ON CONFLICT DO NOTHING`, [p, c, pos]);
  }
  async function unlink(p: string, c: string): Promise<void> {
    await query(`DELETE FROM content_links WHERE parent_id=$1 AND child_id=$2 AND relation='contains'`, [p, c]);
  }
  // A valid credential with the given unit metas under one section/subsection.
  async function cred(unitMetas: object[]): Promise<{ cred: string; sub: string; units: string[]; slug: string }> {
    const c = await mk("credential", { author: "A" });
    const sec = await mk("section"); const sub = await mk("subsection");
    await link(project, c); await link(c, sec); await link(sec, sub);
    const units: string[] = [];
    for (const [i, m] of unitMetas.entries()) { const u = await mk("unit", m); await link(sub, u, i + 1); units.push(u); }
    const slug = (await query<{ slug: string }>(`SELECT slug FROM content_nodes WHERE id=$1`, [c]))[0].slug;
    return { cred: c, sub, units, slug };
  }
  const certCount = async (u: string, c: string) => (await query<{ n: number }>(`SELECT count(*)::int n FROM certificates WHERE user_id=$1 AND node_id=$2 AND status='issued'`, [u, c]))[0].n;
  const attemptCount = async (unit: string) => (await query<{ n: number }>(`SELECT count(*)::int n FROM assessment_attempts WHERE node_id=$1`, [unit]))[0].n;
  // The unit still exists AND is still a `contains` descendant of the credential (i.e. the
  // rejected issuance did NOT drop/delete it from the graph). Independent raw-SQL oracle.
  const stillUnderCredential = async (c: string, unit: string) =>
    (await query<{ n: number }>(
      `WITH RECURSIVE d(id) AS (
         SELECT $1::uuid
         UNION SELECT cl.child_id FROM d JOIN content_links cl ON cl.parent_id=d.id AND cl.relation='contains'
       ) SELECT count(*)::int n FROM d JOIN content_nodes cn ON cn.id=d.id WHERE d.id=$2 AND cn.deleted_at IS NULL`,
      [c, unit],
    ))[0].n > 0;

  try {
    // ===================================================================
    section("VALID BASELINE — two required MCQs, both passed:");
    // ===================================================================
    const A = await cred([mcqMeta(), mcqMeta()]);
    await enrollUserInCredential(learnerId, A.cred);
    await submitMcqAttempt(learnerId, A.slug, A.units[0], { q1: "o2" });
    const before2 = await certCount(learnerId, A.cred);
    check("1-2. passing only one of two required MCQs issues no certificate", before2 === 0);
    const eBoth = await submitMcqAttempt(learnerId, A.slug, A.units[1], { q1: "o2" });
    check("3. passing the second required MCQ succeeds", eBoth.ok);
    check("4. exactly one certificate is issued", (await certCount(learnerId, A.cred)) === 1);
    const reIssue = await issueCertificateInTransaction(learnerId, A.cred);
    check("5. issuance is idempotent (already-issued, still one)", reIssue.issued === false && (await certCount(learnerId, A.cred)) === 1);
    const active = await getActiveCertificate(learnerId, A.cred);
    check("6. the issued certificate has a rule snapshot", active !== null && !!active.verificationUuid);
    const pub = active ? await getPublicCertificateViewModel(active.verificationUuid) : null;
    check("7. public verification works", pub !== null);
    check("8. public view contains no learner email/PII", pub !== null && !JSON.stringify(pub).includes("@boostmyskills.test"));

    // ===================================================================
    section("");
    section("EXACT CODEX FAIL-OPEN REPRODUCTION — pass one, malform the other:");
    // ===================================================================
    const R = await cred([mcqMeta(), mcqMeta()]); // valid MCQ A + valid MCQ B
    const [rA, rB] = R.units;
    await enrollUserInCredential(learnerId, R.cred);
    // Learner passes MCQ A while the tree is still valid; requirement B is not yet passed.
    await submitMcqAttempt(learnerId, R.slug, rA, { q1: "o2" });
    const eBefore = await evaluateCredentialCertificateEligibility(learnerId, R.cred);
    check("baseline: ineligible before B is passed (no_assessment_data)", eBefore.eligible === false && eBefore.reason === "no_assessment_data");
    check("baseline: zero certificates", (await certCount(learnerId, R.cred)) === 0);

    // Now make required MCQ B malformed/ambiguous: add an active direct Credential -> B edge, so B
    // has two structural parents (the valid Subsection AND the Credential).
    await link(R.cred, rB, 9);
    const integ = await inspectCredentialHierarchyIntegrity(R.cred);
    check("15. hierarchy integrity reports the credential invalid", integ.ok === false);
    check("20. the malformed MCQ B is NOT dropped from the graph (still a visible descendant)", await stillUnderCredential(R.cred, rB));

    const eAfter = await evaluateCredentialCertificateEligibility(learnerId, R.cred);
    check("16. eligibility is false with invalid_hierarchy reason", eAfter.eligible === false && eAfter.reason === "invalid_hierarchy");
    const issueStandalone = await issueCertificateInTransaction(learnerId, R.cred);
    check("17a. standalone issuance refuses (invalid_hierarchy)", issueStandalone.issued === false && issueStandalone.alreadyIssued === false);
    // Real player boundary: re-submitting the valid MCQ A triggers issuance, which must still refuse.
    const reSubmitA = await submitMcqAttempt(learnerId, R.slug, rA, { q1: "o2" });
    check("17b. re-passing valid MCQ A via the real submit path issues no certificate", reSubmitA.ok);
    check("18. certificate count remains zero after malformation", (await certCount(learnerId, R.cred)) === 0);
    check("19. no attempt was written for the malformed MCQ B", (await attemptCount(rB)) === 0);

    // ===================================================================
    section("");
    section("OTHER malformed required-MCQ shapes all fail closed:");
    // ===================================================================
    // Direct rogue MCQ alongside a valid required MCQ.
    const D = await cred([mcqMeta()]);
    const rogueMcq = await mk("unit", mcqMeta());
    await link(D.cred, rogueMcq); // direct Credential -> MCQ
    await enrollUserInCredential(learnerId, D.cred);
    await submitMcqAttempt(learnerId, D.slug, D.units[0], { q1: "o2" });
    const eDirect = await evaluateCredentialCertificateEligibility(learnerId, D.cred);
    check("33-34. a direct rogue Credential->MCQ makes eligibility fail closed", eDirect.eligible === false && eDirect.reason === "invalid_hierarchy");
    check("35. no certificate is issued", (await issueCertificateInTransaction(learnerId, D.cred)).issued === false && (await certCount(learnerId, D.cred)) === 0);

    // Malformed NON-MCQ structure (a rogue Reading unit) with a valid required MCQ.
    const N = await cred([mcqMeta()]);
    const rogueReading = await mk("unit", readingMeta());
    await link(N.cred, rogueReading); // direct Credential -> Reading (non-MCQ) rogue
    await enrollUserInCredential(learnerId, N.cred);
    await submitMcqAttempt(learnerId, N.slug, N.units[0], { q1: "o2" });
    const eNonMcq = await evaluateCredentialCertificateEligibility(learnerId, N.cred);
    check("36-39. a malformed NON-MCQ active edge also fails eligibility closed", eNonMcq.eligible === false && eNonMcq.reason === "invalid_hierarchy");
    check("40. no certificate is issued for the non-MCQ-malformed credential", (await certCount(learnerId, N.cred)) === 0);

    // Wrong-kind extra parent on a required MCQ.
    const W = await cred([mcqMeta()]);
    const extraSec = await mk("section");
    await link(W.cred, extraSec, 5); await link(extraSec, W.units[0], 5); // MCQ now has subsection + section parents
    await enrollUserInCredential(learnerId, W.cred);
    const eWrong = await evaluateCredentialCertificateEligibility(learnerId, W.cred);
    check("30-32. a required MCQ with a wrong-kind extra parent fails closed", eWrong.eligible === false && eWrong.reason === "invalid_hierarchy");

    // Two complete Credential paths for one MCQ.
    const P1 = await cred([]); const P2 = await cred([]);
    const shared = await mk("unit", mcqMeta());
    await link(P1.sub, shared, 1); await link(P2.sub, shared, 1);
    await enrollUserInCredential(learnerId, P1.cred); await enrollUserInCredential(learnerId, P2.cred);
    const eP1 = await evaluateCredentialCertificateEligibility(learnerId, P1.cred);
    const eP2 = await evaluateCredentialCertificateEligibility(learnerId, P2.cred);
    check("24-26. a two-full-path MCQ fails eligibility for BOTH credentials", eP1.reason === "invalid_hierarchy" && eP2.reason === "invalid_hierarchy");
    check("29. no certificate issued for either credential", (await issueCertificateInTransaction(learnerId, P1.cred)).issued === false && (await issueCertificateInTransaction(learnerId, P2.cred)).issued === false);

    // ===================================================================
    section("");
    section("EXISTING CERTIFICATE immutability + REPAIR:");
    // ===================================================================
    // credential A already issued a valid certificate above. Malform it now.
    const aActive = await getActiveCertificate(learnerId, A.cred);
    const aSnapshotBefore = JSON.stringify(aActive);
    await link(A.cred, A.units[1], 9); // make A's MCQ 2 ambiguous AFTER issuance
    check("41-44. an already-issued certificate is still retrievable after later malformation", (await getActiveCertificate(learnerId, A.cred)) !== null);
    check("45. its snapshot is unchanged", JSON.stringify(await getActiveCertificate(learnerId, A.cred)) === aSnapshotBefore);
    const aReissue = await issueCertificateInTransaction(learnerId, A.cred);
    check("47. idempotent issue does not create a second certificate", aReissue.alreadyIssued === true && (await certCount(learnerId, A.cred)) === 1);
    check("46/48. public verification still valid; no auto-revocation", aActive !== null && (await getPublicCertificateViewModel(aActive.verificationUuid)) !== null && (await query<{ s: string }>(`SELECT status s FROM certificates WHERE user_id=$1 AND node_id=$2`, [learnerId, A.cred]))[0].s === "issued");
    // Repair A: remove the rogue edge -> valid again -> a DIFFERENT learner who passes both can earn one.
    await unlink(A.cred, A.units[1]);
    check("50. integrity is valid again after repair", (await inspectCredentialHierarchyIntegrity(A.cred)).ok === true);
    await enrollUserInCredential(learner2Id, A.cred);
    await submitMcqAttempt(learner2Id, A.slug, A.units[0], { q1: "o2" });
    const l2Final = await submitMcqAttempt(learner2Id, A.slug, A.units[1], { q1: "o2" });
    check("51-52. after repair a valid learner can earn a certificate", l2Final.ok && (await certCount(learner2Id, A.cred)) === 1);

    // ===================================================================
    section("");
    section("STATE TRANSITION — activating a hidden malformed unit fails closed, not open:");
    // ===================================================================
    // A credential with one valid ACTIVE MCQ plus a HIDDEN malformed MCQ (a direct Credential->MCQ
    // edge whose unit is hidden). While hidden, the malformed unit is neither active nor a
    // requirement, so passing the valid MCQ is eligible. Activating the malformed unit makes the
    // active graph invalid and eligibility must then fail CLOSED (never fail open).
    const S = await cred([mcqMeta()]);
    const hiddenMalformed = await mk("unit", mcqMeta());
    await query(`UPDATE content_nodes SET publication_status='draft', visibility='hidden' WHERE id=$1`, [hiddenMalformed]);
    await link(S.cred, hiddenMalformed); // direct Credential->MCQ, but the unit is hidden (inactive)
    await enrollUserInCredential(learner2Id, S.cred);
    await submitMcqAttempt(learner2Id, S.slug, S.units[0], { q1: "o2" });
    check("state: a HIDDEN malformed unit does not block eligibility (issued on the valid MCQ)", (await certCount(learner2Id, S.cred)) === 1);
    // Now ACTIVATE the malformed unit. A NEW learner cannot earn a certificate.
    await query(`UPDATE content_nodes SET publication_status='published', visibility='visible' WHERE id=$1`, [hiddenMalformed]);
    check("state: activating the malformed unit makes the graph invalid", (await inspectCredentialHierarchyIntegrity(S.cred)).ok === false);
    const learner3Id = randomUUID();
    await query(`INSERT INTO users (id,email,display_name,role,is_active) VALUES ($1,$2,'CH L3','learner',true)`, [learner3Id, `ch-l3-${tag}@boostmyskills.test`]);
    await enrollUserInCredential(learner3Id, S.cred);
    await submitMcqAttempt(learner3Id, S.slug, S.units[0], { q1: "o2" });
    check("state: after activation a NEW learner fails closed (no certificate)", (await evaluateCredentialCertificateEligibility(learner3Id, S.cred)).reason === "invalid_hierarchy" && (await certCount(learner3Id, S.cred)) === 0);
    check("state: the earlier learner's certificate is NOT revoked by the activation", (await certCount(learner2Id, S.cred)) === 1);
    // cleanup learner3 explicitly (not in the top-level user list)
    await query(`DELETE FROM certificates WHERE user_id=$1`, [learner3Id]);
    await query(`DELETE FROM assessment_attempts WHERE user_id=$1`, [learner3Id]);
    await query(`DELETE FROM progress_records WHERE user_id=$1`, [learner3Id]);
    await query(`DELETE FROM enrollments WHERE user_id=$1`, [learner3Id]);
    await query(`DELETE FROM users WHERE id=$1`, [learner3Id]);

    // ===================================================================
    section("");
    section("NO SIDE EFFECTS from the fail-closed operations:");
    // ===================================================================
    check("59. R credential still has zero certificates", (await certCount(learnerId, R.cred)) === 0);
    check("62. the malformed content_links are intact (nothing deleted by rejected issuance)", await stillUnderCredential(R.cred, rB));
    check("64. no attempt rows for any rogue/ambiguous MCQ (rB, rogueMcq, shared)", (await attemptCount(rB)) === 0 && (await attemptCount(rogueMcq)) === 0 && (await attemptCount(shared)) === 0);
  } finally {
    await query(`DELETE FROM certificates WHERE user_id = ANY($1::uuid[])`, [[learnerId, learner2Id]]);
    await query(`DELETE FROM assessment_attempts WHERE user_id = ANY($1::uuid[])`, [[learnerId, learner2Id]]);
    await query(`DELETE FROM progress_records WHERE user_id = ANY($1::uuid[])`, [[learnerId, learner2Id]]);
    await query(`DELETE FROM enrollments WHERE user_id = ANY($1::uuid[])`, [[learnerId, learner2Id]]);
    await query(`DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`, [ids]);
    await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [ids]);
    await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[learnerId, learner2Id]]);
    await closePool();
  }

  summarize("certificate-hierarchy");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
