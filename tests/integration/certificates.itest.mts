// Day 5 — production-module integration test for certificate eligibility, issuance,
// idempotency/concurrency, revocation, public-view privacy, learner scoping (IDOR),
// the Day 4 MCQ integration, and the PDF Option-C honesty constraints.
//
// Invokes the REAL services. Direct SQL only arranges fixtures and inspects stored rows.
//
// Run: node --env-file=.env.local --import tsx tests/integration/certificates.itest.mts

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { submitMcqAttempt, getRemainingAttempts } from "@/lib/player/mcq";
import { evaluateCredentialCertificateEligibility } from "@/lib/certificates/eligibility";
import {
  issueCertificateIfEligible,
  issueCertificateInTransaction,
  getActiveCertificate,
} from "@/lib/certificates/issue";
import {
  getCertificateByUuid,
  verifyCertificateByUuid,
  listCertificatesForUser,
  getCertificateForUserAndCredential,
} from "@/lib/certificates/lookup";
import { getPublicCertificateViewModel } from "@/lib/certificates/publicView";
import { check, section, summarize, createFixture, closePool, type Fixture } from "./harness.mts";

// Two questions, both answer "a". The UNIT pass mark (Day 4) is separate from the
// CREDENTIAL pass mark (Day 5) — the certificate rule uses the credential's.
const TWO_Q = {
  pass_mark: 50,
  attempt_limit: 1,
  questions: [
    { id: "q1", prompt: "Q1?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct_option_ids: ["a"] },
    { id: "q2", prompt: "Q2?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct_option_ids: ["a"] },
  ],
};

async function setMcq(unitId: string): Promise<void> {
  await query(`UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`, [
    unitId,
    JSON.stringify({ unit_type: "mcq", mcq: TWO_Q }),
  ]);
}

/** An MCQ the author marked practice-only: it must drop OUT of the certificate decision. */
async function setPracticeMcq(unitId: string): Promise<void> {
  await query(`UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`, [
    unitId,
    JSON.stringify({ unit_type: "mcq", mcq: { ...TWO_Q, counts_toward_certificate: false } }),
  ]);
}

/** Make a unit NOT an MCQ, so it is not a "required MCQ unit". */
async function setReading(unitId: string): Promise<void> {
  await query(`UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`, [
    unitId,
    JSON.stringify({ unit_type: "reading", reading: { html: "<p>x</p>" } }),
  ]);
}

/** Set the CREDENTIAL-level certificate pass mark (Day 5 rule input). */
async function setCredentialPassMark(credentialId: string, meta: object): Promise<void> {
  await query(`UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`, [
    credentialId,
    JSON.stringify(meta),
  ]);
}

async function countActiveCertificates(userId: string, credentialId: string): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM certificates
      WHERE user_id = $1 AND node_id = $2 AND status = 'issued'`,
    [userId, credentialId],
  );
  return rows[0]?.n ?? 0;
}

function readSource(relativeToRepoRoot: string): Promise<string> {
  return readFile(fileURLToPath(new URL(`../../${relativeToRepoRoot}`, import.meta.url)), "utf8");
}

/**
 * Strip `//` and block comments so source assertions test the CODE, not the prose that
 * describes it. (Without this, a comment saying "renders no download button" would
 * itself trip a `!includes("download")` check.)
 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
}

const fixtures: Fixture[] = [];
async function newFixture(): Promise<Fixture> {
  const fx = await createFixture();
  fixtures.push(fx);
  return fx;
}

// ---------------------------------------------------------------------------
// D5-CX-001 / D7-RR2-001 fixture: ONE MCQ unit reachable from TWO credentials via MALFORMED
// structural edges.
//
//     project
//       ├── credential A ── unit U                (credential -> unit SHORTCUT)
//       └── credential B ── section B ── unit U    (section -> unit SHORTCUT)
//
// Historically Day 5 treated a shared unit as legitimate and relied on Day 4's nearest-ancestor
// `getCredentialAncestorId` (ORDER BY depth LIMIT 1) plus a credential-scoped attempt predicate.
// The Day 7 exact-path authority (D7-RR2-001) supersedes that: U is now MALFORMED — neither edge
// is a valid authored path (Credential -> Section -> Subsection -> Unit), and U has two structural
// parents. So U is rejected by the player, by MCQ submission and by certificate eligibility for
// BOTH credentials, which is strictly stronger than the old scoped-attempt behaviour. The tests
// below assert that stronger, fail-closed behaviour.
// ---------------------------------------------------------------------------
interface SharedUnitFixture {
  learnerId: string;
  otherLearnerId: string;
  credAId: string;
  credASlug: string;
  credBId: string;
  unitId: string;
  cleanup: () => Promise<void>;
}

async function createSharedUnitFixture(): Promise<SharedUnitFixture> {
  const tag = randomUUID().slice(0, 8);
  const ids = {
    learner: randomUUID(),
    other: randomUUID(),
    project: randomUUID(),
    credA: randomUUID(),
    credB: randomUUID(),
    sectionB: randomUUID(),
    unit: randomUUID(),
  };
  const credASlug = `it-shared-a-${tag}`;

  await query(
    `INSERT INTO users (id, email, display_name, role) VALUES
       ($1, $2, $3, 'learner'), ($4, $5, $6, 'learner')`,
    [
      ids.learner,
      `it-shared-learner-${tag}@boostmyskills.test`,
      `IT Shared Learner ${tag}`,
      ids.other,
      `it-shared-other-${tag}@boostmyskills.test`,
      `IT Shared Other ${tag}`,
    ],
  );

  const node = (id: string, type: string, slug: string, title: string, metadata: object = {}) =>
    query(
      `INSERT INTO content_nodes
         (id, node_type, slug, title, publication_status, visibility, position, published_at, metadata)
       VALUES ($1, $2, $3, $4, 'published'::publication_status, 'visible'::visibility_status, 1, now(), $5::jsonb)`,
      [id, type, slug, title, JSON.stringify(metadata)],
    );

  await node(ids.project, "project", `it-shared-proj-${tag}`, `IT Shared Project ${tag}`);
  await node(ids.credA, "credential", credASlug, `IT Shared Credential A ${tag}`);
  await node(ids.credB, "credential", `it-shared-b-${tag}`, `IT Shared Credential B ${tag}`);
  await node(ids.sectionB, "section", `it-shared-secb-${tag}`, `IT Shared Section B ${tag}`);
  await node(ids.unit, "unit", `it-shared-u-${tag}`, `IT Shared MCQ ${tag}`, {
    unit_type: "mcq",
    mcq: TWO_Q,
  });

  const link = (parent: string, child: string, pos: number) =>
    query(
      `INSERT INTO content_links (parent_id, child_id, relation, position)
       VALUES ($1, $2, 'contains', $3)`,
      [parent, child, pos],
    );

  await link(ids.project, ids.credA, 1);
  await link(ids.project, ids.credB, 2);
  await link(ids.credA, ids.unit, 1); // U is 1 hop from A  -> A is nearest
  await link(ids.credB, ids.sectionB, 1);
  await link(ids.sectionB, ids.unit, 1); // U is 2 hops from B -> still B's descendant

  const nodeIds = [ids.project, ids.credA, ids.credB, ids.sectionB, ids.unit];
  const userIds = [ids.learner, ids.other];

  return {
    learnerId: ids.learner,
    otherLearnerId: ids.other,
    credAId: ids.credA,
    credASlug,
    credBId: ids.credB,
    unitId: ids.unit,
    async cleanup() {
      await query(`DELETE FROM certificates WHERE user_id = ANY($1::uuid[])`, [userIds]);
      await query(`DELETE FROM assessment_attempts WHERE user_id = ANY($1::uuid[])`, [userIds]);
      await query(`DELETE FROM progress_records WHERE user_id = ANY($1::uuid[])`, [userIds]);
      await query(`DELETE FROM enrollments WHERE user_id = ANY($1::uuid[])`, [userIds]);
      await query(
        `DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`,
        [nodeIds],
      );
      await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [nodeIds]);
      await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [userIds]);
    },
  };
}

/**
 * Arrange ONE authoritative assessment_attempts row, using exactly the column shape
 * `submitMcqAttempt` writes (lib/player/mcq.ts). Fixture arrangement only — the
 * eligibility algorithm itself is never reimplemented in this test.
 *
 * Needed because the production player can only ever record an attempt against the
 * NEAREST credential ancestor, so an attempt scoped to credential B (the farther one)
 * cannot be produced through the route.
 */
async function insertAttempt(opts: {
  userId: string;
  unitId: string;
  credentialId: string | null;
  attemptNumber: number;
  percentage: number;
}): Promise<void> {
  const passed = opts.percentage >= 50;
  await query(
    `INSERT INTO assessment_attempts
       (user_id, node_id, credential_id, attempt_number, status, score, max_score,
        percentage, pass_mark, passed, answers, submitted_at, graded_at)
     VALUES ($1,$2,$3,$4,$5,$6,2,$7,50,$8,'{}'::jsonb, now(), now())`,
    [
      opts.userId,
      opts.unitId,
      opts.credentialId,
      opts.attemptNumber,
      passed ? "passed" : "failed",
      opts.percentage / 100,
      opts.percentage,
      passed,
    ],
  );
}

async function countActiveCerts(userId: string, credentialId: string): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM certificates
      WHERE user_id = $1 AND node_id = $2 AND status = 'issued'`,
    [userId, credentialId],
  );
  return rows[0]?.n ?? 0;
}

const sharedFixtures: SharedUnitFixture[] = [];

async function main(): Promise<void> {
  try {
    // =====================================================================
    // A. Happy path — Day 4 MCQ pass issues a certificate automatically.
    // (#1 eligible learner receives a certificate, #20 Day 4 flow triggers issuance)
    // =====================================================================
    const fxA = await newFixture();
    const mcqA = fxA.unitIds[2]; // u3
    await setMcq(mcqA);
    await setReading(fxA.unitIds[0]);
    await setReading(fxA.unitIds[1]);
    await enrollUserInCredential(fxA.learnerId, fxA.credentialId);

    section("A passing Day 4 MCQ submission issues a certificate server-side (#1, #20):");
    const before = await getActiveCertificate(fxA.learnerId, fxA.credentialId);
    check("no certificate before the assessment", before === null);

    const passSubmit = await submitMcqAttempt(fxA.learnerId, fxA.credentialSlug, mcqA, {
      q1: "a",
      q2: "a",
    });
    check("MCQ submission ok", passSubmit.ok === true);
    if (passSubmit.ok) {
      check("server graded 100%", passSubmit.result.percentage === 100);
      check("submission reports a certificate was issued", passSubmit.certificate?.issued === true);
      check(
        "submission returns the public verification uuid",
        typeof passSubmit.certificate?.verificationUuid === "string",
      );
    }
    const certA = await getActiveCertificate(fxA.learnerId, fxA.credentialId);
    check("certificate row exists after passing", certA !== null);
    check("exactly one active certificate", (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 1);
    check("status is issued", certA?.status === "issued");
    check("percentage snapshot is the server-graded 100", Number(certA?.percentage) === 100);
    check("pass mark snapshot is the default 50", certA?.passMark === 50);
    check("credential title snapshotted", certA?.credentialTitle === `IT Credential ${fxA.tag}`);
    check("credential code snapshotted", certA?.credentialCode === `ITC${fxA.tag}`);
    check("learner display name snapshotted", certA?.recipientName === `IT Learner ${fxA.tag}`);
    check("project name snapshotted", certA?.projectName === `IT Project ${fxA.tag}`);

    section("The rule + template snapshots are frozen onto the row:");
    const snapRows = await query<{ rule_snapshot: Record<string, unknown>; template_snapshot: Record<string, unknown> }>(
      `SELECT rule_snapshot, template_snapshot FROM certificates WHERE id = $1`,
      [certA!.id],
    );
    const rule = snapRows[0]?.rule_snapshot ?? {};
    const template = snapRows[0]?.template_snapshot ?? {};
    check("rule snapshot records the rule version", rule.ruleVersion === "day5.v1");
    check("rule snapshot records the applied pass mark", rule.passMark === 50);
    check("rule snapshot records the pass-mark source", rule.passMarkSource === "default");
    check("rule snapshot records one required MCQ unit", rule.requiredMcqUnitCount === 1);
    check("template snapshot carries the verification uuid", template.verificationUuid === certA!.verificationUuid);
    check(
      "template snapshot carries a verification URL (PDF regeneration seam)",
      typeof template.verificationUrl === "string" &&
        (template.verificationUrl as string).includes(certA!.verificationUuid),
    );
    check(
      "template snapshot contains NO email",
      !JSON.stringify(template).includes("@boostmyskills.test"),
    );

    // =====================================================================
    // B. Idempotency + concurrency (#9, #10)
    // =====================================================================
    section("Repeated issuance returns the EXISTING active certificate (#9):");
    const again = await issueCertificateIfEligible(fxA.learnerId, fxA.credentialId);
    check("second issuance did not create a new certificate", again.issued === false);
    check("second issuance reports alreadyIssued", again.issued === false && again.alreadyIssued === true);
    check(
      "second issuance returns the SAME certificate",
      again.issued === false && again.alreadyIssued && again.certificate.id === certA!.id,
    );
    check("still exactly one active certificate", (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 1);

    section("Concurrent issuance cannot create duplicate active rows (#10):");
    // Clear the certificate so both racers see "none exists", then race two REAL
    // transactions. The DB partial unique index is the only thing preventing a duplicate.
    await query(`DELETE FROM certificates WHERE user_id = $1 AND node_id = $2`, [
      fxA.learnerId,
      fxA.credentialId,
    ]);
    check("certificate cleared for the race", (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 0);

    const raced = await Promise.all([
      issueCertificateInTransaction(fxA.learnerId, fxA.credentialId),
      issueCertificateInTransaction(fxA.learnerId, fxA.credentialId),
      issueCertificateInTransaction(fxA.learnerId, fxA.credentialId),
    ]);
    check("no concurrent issuance threw", raced.length === 3);
    check(
      "exactly ONE active certificate row despite 3 concurrent issuers",
      (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 1,
    );
    const createdCount = raced.filter((r) => r.issued).length;
    check("exactly one racer reports issued:true", createdCount === 1);
    const racedUuids = new Set(
      raced.filter((r) => "certificate" in r).map((r) => (r as { certificate: { id: string } }).certificate.id),
    );
    check("every racer returned the same certificate (no duplicates, no errors)", racedUuids.size === 1);

    const certAId = [...racedUuids][0];
    const certARecord = await getActiveCertificate(fxA.learnerId, fxA.credentialId);
    check("the surviving certificate is the one returned to all racers", certARecord?.id === certAId);

    // =====================================================================
    // C. Public verification + privacy (#11..#16)
    // =====================================================================
    const publicUuid = certARecord!.verificationUuid;

    section("Public verification works with NO authentication (#16):");
    const publicView = await getPublicCertificateViewModel(publicUuid);
    check("public view model returned without any auth context", publicView !== null);
    check("reported valid", publicView?.valid === true);
    check("shows the learner display name snapshot", publicView?.learnerName === `IT Learner ${fxA.tag}`);
    check("shows the credential title", publicView?.credentialTitle === `IT Credential ${fxA.tag}`);
    check("shows the credential code", publicView?.credentialCode === `ITC${fxA.tag}`);
    check("shows the issue date", typeof publicView?.issuedAt === "string");
    check("shows the verification uuid", publicView?.verificationUuid === publicUuid);

    const publicPageSrc = await readSource("app/certificates/[certificateUuid]/page.tsx");
    check(
      "the public verification page never consults the auth adapter",
      !publicPageSrc.includes("getCurrentUser") && !publicPageSrc.includes("requireAdmin"),
    );
    const publicViewSrc = await readSource("lib/certificates/publicView.ts");
    check(
      "the public view service never imports auth",
      !publicViewSrc.includes("@/lib/auth/"),
    );

    section("Public view model contains ONLY allowlisted fields (#14):");
    const ALLOWED = [
      "credentialCode",
      "credentialTitle",
      "externalBadgeUrl",
      "issuedAt",
      "issuerName",
      "learnerName",
      "projectName",
      "revokedAt",
      "status",
      "valid",
      "verificationUuid",
    ];
    const actualKeys = Object.keys(publicView!).sort();
    check(
      `exactly the ${ALLOWED.length} allowlisted keys (got: ${actualKeys.join(",")})`,
      JSON.stringify(actualKeys) === JSON.stringify(ALLOWED),
    );

    section("Public view model leaks NO PII / ids / private fields (#15):");
    // Give the row a revocation note + external ids, so their absence is meaningful.
    await query(
      `UPDATE certificates
          SET revocation_reason = 'ADMIN-ONLY-NOTE-DO-NOT-LEAK',
              source_system = 'parchment',
              source_id = 'SRC-INTERNAL-123'
        WHERE id = $1`,
      [certAId],
    );
    const leakView = await getPublicCertificateViewModel(publicUuid);
    const json = JSON.stringify(leakView);
    check("no learner email", !json.includes("@boostmyskills.test"));
    check("no internal user id", !json.includes(fxA.learnerId));
    check("no internal credential/node id", !json.includes(fxA.credentialId));
    check("no internal project id", !json.includes(fxA.projectId));
    check("no internal certificate id", !json.includes(certAId));
    check("no admin revocation note", !json.includes("ADMIN-ONLY-NOTE-DO-NOT-LEAK"));
    check("no internal source identifier", !json.includes("SRC-INTERNAL-123"));
    check("no rule snapshot", !json.includes("ruleVersion") && !json.includes("passMark"));
    check("no score / percentage disclosed publicly", !json.includes("percentage"));
    check("no private storage/file reference", !json.includes("pdfFileId") && !json.includes("storage_key"));

    section("Malformed and unknown UUIDs are a SAFE not-found, never a DB error (#12, #13):");
    for (const bad of [
      "not-a-uuid",
      "'; DROP TABLE certificates;--",
      "12345",
      "",
      "00000000-0000-0000-0000-00000000000",  // one char short
    ]) {
      const view = await getPublicCertificateViewModel(bad);
      check(`malformed uuid ${JSON.stringify(bad.slice(0, 24))} -> null (no throw)`, view === null);
    }
    const unknown = await getPublicCertificateViewModel(randomUUID());
    check("unknown (well-formed) uuid -> null", unknown === null);
    const unknownVerify = await verifyCertificateByUuid(randomUUID());
    check("unknown uuid verifies as not-found + not-valid", unknownVerify.found === false && unknownVerify.valid === false);
    const malformedVerify = await verifyCertificateByUuid("not-a-uuid");
    check("malformed uuid verifies as not-found + not-valid", malformedVerify.found === false && malformedVerify.valid === false);
    check("certificates table survived the injection-shaped input", (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 1);

    section("A REVOKED certificate is retained but never reported as valid (#11):");
    await query(
      `UPDATE certificates SET status = 'revoked', revoked_at = now() WHERE id = $1`,
      [certAId],
    );
    const revokedVerify = await verifyCertificateByUuid(publicUuid);
    check("revoked certificate is still FOUND (retained, not deleted)", revokedVerify.found === true);
    check("revoked certificate is NOT valid", revokedVerify.valid === false);
    const revokedView = await getPublicCertificateViewModel(publicUuid);
    check("public view reports valid:false", revokedView?.valid === false);
    check("public view reports status revoked", revokedView?.status === "revoked");
    check("public view of a revoked cert still hides the admin note", !JSON.stringify(revokedView).includes("ADMIN-ONLY-NOTE-DO-NOT-LEAK"));
    check("revoked cert no longer counts as active", (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 0);

    section("A revoked certificate does not block a legitimate re-issue:");
    const reissue = await issueCertificateIfEligible(fxA.learnerId, fxA.credentialId);
    check("re-issue after revocation succeeds", reissue.issued === true);
    check("exactly one active certificate again", (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 1);
    const stillRevoked = await getCertificateByUuid(publicUuid);
    check("the revoked certificate is still stored and still revoked", stillRevoked?.status === "revoked");

    // =====================================================================
    // D. Ineligibility (#2, #3, #4, #5)
    // =====================================================================
    section("A learner with NO enrolment is ineligible (#2):");
    const notEnrolled = await evaluateCredentialCertificateEligibility(fxA.otherLearnerId, fxA.credentialId);
    check("ineligible", notEnrolled.eligible === false);
    check("reason not_enrolled", notEnrolled.eligible === false && notEnrolled.reason === "not_enrolled");
    const notEnrolledIssue = await issueCertificateIfEligible(fxA.otherLearnerId, fxA.credentialId);
    check("no certificate issued", notEnrolledIssue.issued === false);
    check("no certificate row for the non-enrolled learner", (await countActiveCertificates(fxA.otherLearnerId, fxA.credentialId)) === 0);

    section("Missing authoritative assessment data is ineligible (#4):");
    const fxD = await newFixture();
    await setMcq(fxD.unitIds[2]);
    await setReading(fxD.unitIds[0]);
    await setReading(fxD.unitIds[1]);
    await enrollUserInCredential(fxD.learnerId, fxD.credentialId);
    const noData = await evaluateCredentialCertificateEligibility(fxD.learnerId, fxD.credentialId);
    check("enrolled but never assessed -> ineligible", noData.eligible === false);
    check("reason no_assessment_data", noData.eligible === false && noData.reason === "no_assessment_data");
    const noDataIssue = await issueCertificateIfEligible(fxD.learnerId, fxD.credentialId);
    check("no certificate issued without assessment data", noDataIssue.issued === false);

    section("A credential with NO MCQ unit at all is ineligible (fails closed):");
    const fxNoMcq = await newFixture();
    await setReading(fxNoMcq.unitIds[0]);
    await setReading(fxNoMcq.unitIds[1]);
    await setReading(fxNoMcq.unitIds[2]);
    await enrollUserInCredential(fxNoMcq.learnerId, fxNoMcq.credentialId);
    const noMcq = await evaluateCredentialCertificateEligibility(fxNoMcq.learnerId, fxNoMcq.credentialId);
    check("no assessable content -> ineligible (fails closed)", noMcq.eligible === false);
    check("reason no_assessment_data", noMcq.eligible === false && noMcq.reason === "no_assessment_data");

    section("Author-selected quizzes: practice-only MCQs are excluded from the decision:");
    {
      // unit[2] counts; unit[0] is an MCQ the author marked practice-only. The learner
      // answers ONLY the counting quiz. If the practice quiz were still required, this
      // would be no_assessment_data — so an eligible result proves it dropped out.
      const fxSel = await newFixture();
      await setMcq(fxSel.unitIds[2]);
      await setPracticeMcq(fxSel.unitIds[0]);
      await setReading(fxSel.unitIds[1]);
      await enrollUserInCredential(fxSel.learnerId, fxSel.credentialId);

      const counted = await submitMcqAttempt(fxSel.learnerId, fxSel.credentialSlug, fxSel.unitIds[2], {
        q1: "a",
        q2: "a",
      });
      check("the counting quiz was graded", counted.ok === true);

      const sel = await evaluateCredentialCertificateEligibility(fxSel.learnerId, fxSel.credentialId);
      check(
        "passing ONLY the counting quiz is eligible — the practice quiz is not required",
        sel.eligible === true,
      );
      check(
        "the practice quiz is absent from the scored units",
        sel.eligible === true && !sel.unitScores.some((u) => u.unitId === fxSel.unitIds[0]),
      );
      check(
        "only the counting quiz is scored",
        sel.eligible === true && sel.unitScores.length === 1 && sel.unitScores[0].unitId === fxSel.unitIds[2],
      );
    }

    section("Marking EVERY quiz practice-only fails CLOSED (no free certificate):");
    {
      // The dangerous case: if excluding every quiz meant "nothing to fail", an admin could
      // hand out certificates for no assessment at all. The empty required set must instead
      // be treated exactly like "no MCQ at all".
      const fxAllPractice = await newFixture();
      await setPracticeMcq(fxAllPractice.unitIds[0]);
      await setPracticeMcq(fxAllPractice.unitIds[1]);
      await setPracticeMcq(fxAllPractice.unitIds[2]);
      await enrollUserInCredential(fxAllPractice.learnerId, fxAllPractice.credentialId);

      const allPractice = await evaluateCredentialCertificateEligibility(
        fxAllPractice.learnerId,
        fxAllPractice.credentialId,
      );
      check("every quiz practice-only -> ineligible (fails closed)", allPractice.eligible === false);
      check(
        "reason no_assessment_data",
        allPractice.eligible === false && allPractice.reason === "no_assessment_data",
      );
      const noIssue = await issueCertificateIfEligible(fxAllPractice.learnerId, fxAllPractice.credentialId);
      check("no certificate is issued when nothing counts", noIssue.issued === false);
    }

    section("A BELOW-pass result is ineligible (#5):");
    const fxE = await newFixture();
    const mcqE = fxE.unitIds[2];
    await setMcq(mcqE);
    await setReading(fxE.unitIds[0]);
    await setReading(fxE.unitIds[1]);
    await enrollUserInCredential(fxE.learnerId, fxE.credentialId);
    const failSubmit = await submitMcqAttempt(fxE.learnerId, fxE.credentialSlug, mcqE, { q1: "b", q2: "b" });
    check("failing submission still graded ok", failSubmit.ok === true);
    if (failSubmit.ok) {
      check("server graded 0%", failSubmit.result.percentage === 0);
      check("server marked NOT passed", failSubmit.result.passed === false);
      // #21 — a failed MCQ must not trigger issuance.
      check("failed MCQ issued NO certificate (#21)", failSubmit.certificate?.issued === false);
      check("failed MCQ reports no certificate held (#21)", failSubmit.certificate?.hasCertificate === false);
    }
    const belowEval = await evaluateCredentialCertificateEligibility(fxE.learnerId, fxE.credentialId);
    check("0% is below the 50% default pass mark -> ineligible", belowEval.eligible === false);
    check("reason below_pass_mark", belowEval.eligible === false && belowEval.reason === "below_pass_mark");
    check("no certificate row after a failed assessment (#21)", (await countActiveCertificates(fxE.learnerId, fxE.credentialId)) === 0);

    section("A draft / hidden / ancestor-hidden credential is ineligible (#3):");
    // fxE's learner has assessment data; hide the credential's ANCESTOR project.
    await fxE.setVisibility(fxE.projectId, { pub: "published", vis: "hidden" });
    const ancestorHidden = await evaluateCredentialCertificateEligibility(fxE.learnerId, fxE.credentialId);
    check("ancestor-hidden project -> ineligible", ancestorHidden.eligible === false);
    check("reason not_visible", ancestorHidden.eligible === false && ancestorHidden.reason === "not_visible");
    await fxE.setVisibility(fxE.projectId, { pub: "published", vis: "visible" });

    // Draft credential.
    await fxE.setVisibility(fxE.credentialId, { pub: "draft", vis: "visible" });
    const draftCred = await evaluateCredentialCertificateEligibility(fxE.learnerId, fxE.credentialId);
    check("draft credential -> ineligible", draftCred.eligible === false);
    check("reason not_visible", draftCred.eligible === false && draftCred.reason === "not_visible");
    const draftIssue = await issueCertificateIfEligible(fxE.learnerId, fxE.credentialId);
    check("no certificate issued for a draft credential", draftIssue.issued === false);
    await fxE.setVisibility(fxE.credentialId, { pub: "published", vis: "visible" });

    // =====================================================================
    // E. Pass marks (#6, #7) + multi-MCQ determinism
    // =====================================================================
    section("The DEFAULT 50% pass mark is used when none is configured (#7):");
    const fxF = await newFixture();
    const mcqF = fxF.unitIds[2];
    await setMcq(mcqF);
    await setReading(fxF.unitIds[0]);
    await setReading(fxF.unitIds[1]);
    await enrollUserInCredential(fxF.learnerId, fxF.credentialId);
    // 1 of 2 correct -> exactly 50%.
    const halfSubmit = await submitMcqAttempt(fxF.learnerId, fxF.credentialSlug, mcqF, { q1: "a", q2: "b" });
    check("server graded 50%", halfSubmit.ok === true && halfSubmit.result.percentage === 50);
    const defaultEval = await evaluateCredentialCertificateEligibility(fxF.learnerId, fxF.credentialId);
    check("50% meets the default 50% pass mark -> eligible", defaultEval.eligible === true);
    check("applied pass mark is 50", defaultEval.eligible === true && defaultEval.passMark === 50);
    check("pass-mark source is 'default'", defaultEval.eligible === true && defaultEval.passMarkSource === "default");
    check("certificate issued at exactly the pass mark (#7)", halfSubmit.ok === true && halfSubmit.certificate?.issued === true);

    section("A CONFIGURED credential pass mark is respected (#6):");
    // Same 50% result, but the credential now requires 90%.
    await query(`DELETE FROM certificates WHERE user_id = $1 AND node_id = $2`, [fxF.learnerId, fxF.credentialId]);
    await setCredentialPassMark(fxF.credentialId, { certificate: { pass_mark: 90 } });
    const strictEval = await evaluateCredentialCertificateEligibility(fxF.learnerId, fxF.credentialId);
    check("50% < configured 90% -> ineligible", strictEval.eligible === false);
    check("reason below_pass_mark", strictEval.eligible === false && strictEval.reason === "below_pass_mark");
    check("the configured 90 was applied, not the default 50", strictEval.eligible === false && strictEval.passMark === 90);
    const strictIssue = await issueCertificateIfEligible(fxF.learnerId, fxF.credentialId);
    check("no certificate issued below the configured pass mark", strictIssue.issued === false);

    // A configured pass mark the learner DOES meet.
    await setCredentialPassMark(fxF.credentialId, { certificate: { pass_mark: 40 } });
    const lenientEval = await evaluateCredentialCertificateEligibility(fxF.learnerId, fxF.credentialId);
    check("50% >= configured 40% -> eligible", lenientEval.eligible === true);
    check("applied pass mark is the configured 40", lenientEval.eligible === true && lenientEval.passMark === 40);
    check(
      "pass-mark source is the credential certificate metadata",
      lenientEval.eligible === true && lenientEval.passMarkSource === "credential_certificate_metadata",
    );

    // An INVALID configured pass mark falls back to the default (same idiom as Day 4).
    await setCredentialPassMark(fxF.credentialId, { certificate: { pass_mark: 150 } });
    const invalidEval = await evaluateCredentialCertificateEligibility(fxF.learnerId, fxF.credentialId);
    check("out-of-range configured pass mark falls back to the default 50", invalidEval.eligible === true && invalidEval.passMark === 50);
    check("fallback source is 'default'", invalidEval.eligible === true && invalidEval.passMarkSource === "default");

    section("Multiple MCQ units average deterministically:");
    const fxG = await newFixture();
    const [g1, g2, g3] = fxG.unitIds;
    await setMcq(g1);
    await setMcq(g2);
    await setReading(g3);
    await enrollUserInCredential(fxG.learnerId, fxG.credentialId);
    // 100% on one required unit, but the OTHER required unit is unassessed.
    const g1Submit = await submitMcqAttempt(fxG.learnerId, fxG.credentialSlug, g1, { q1: "a", q2: "a" });
    check("first MCQ graded 100%", g1Submit.ok === true && g1Submit.result.percentage === 100);
    const partial = await evaluateCredentialCertificateEligibility(fxG.learnerId, fxG.credentialId);
    check("one required MCQ still unassessed -> ineligible (fails closed)", partial.eligible === false);
    check("reason no_assessment_data", partial.eligible === false && partial.reason === "no_assessment_data");
    check("no certificate issued while an MCQ is unassessed", g1Submit.ok === true && g1Submit.certificate?.issued === false);

    // Now assess the second required unit at 0% -> mean(100, 0) = 50 >= 50 -> eligible.
    const g2Submit = await submitMcqAttempt(fxG.learnerId, fxG.credentialSlug, g2, { q1: "b", q2: "b" });
    check("second MCQ graded 0%", g2Submit.ok === true && g2Submit.result.percentage === 0);
    const multiEval = await evaluateCredentialCertificateEligibility(fxG.learnerId, fxG.credentialId);
    check("mean(100, 0) = 50 -> eligible at the default pass mark", multiEval.eligible === true);
    check("credential percentage is the mean, 50", multiEval.eligible === true && multiEval.credentialPercentage === 50);
    check("both required MCQ units are in the rule snapshot", multiEval.eligible === true && multiEval.unitScores.length === 2);
    check("certificate issued on the final required MCQ", g2Submit.ok === true && g2Submit.certificate?.issued === true);

    // =====================================================================
    // F. Client-supplied fields (#8) + Day 4 one-attempt rule (#22)
    // =====================================================================
    section("Client-supplied score/passed fields CANNOT cause issuance (#8):");
    const fxH = await newFixture();
    const mcqH = fxH.unitIds[2];
    await setMcq(mcqH);
    await setReading(fxH.unitIds[0]);
    await setReading(fxH.unitIds[1]);
    await enrollUserInCredential(fxH.learnerId, fxH.credentialId);
    const cheat = await submitMcqAttempt(fxH.learnerId, fxH.credentialSlug, mcqH, {
      q1: "b", // wrong
      q2: "b", // wrong
      score: 100,
      passed: true,
      percentage: 100,
      pass_mark: 0,
      eligible: true,
      certificate: true,
      completion: 1,
      correct_option_ids: ["b"],
    } as unknown);
    check("submission accepted (graded on the server)", cheat.ok === true);
    if (cheat.ok) {
      check("server graded 0% — client 'score:100' ignored", cheat.result.percentage === 0);
      check("server marked NOT passed — client 'passed:true' ignored", cheat.result.passed === false);
      check("NO certificate issued — client 'eligible/certificate:true' ignored (#8)", cheat.certificate?.issued === false);
    }
    check("no certificate row exists for the cheating submission (#8)", (await countActiveCertificates(fxH.learnerId, fxH.credentialId)) === 0);
    const cheatEval = await evaluateCredentialCertificateEligibility(fxH.learnerId, fxH.credentialId);
    check("eligibility recomputed from server records is still below pass", cheatEval.eligible === false);

    section("Day 4's one-attempt rule is UNCHANGED by certificate issuance (#22):");
    const remaining = await getRemainingAttempts(fxA.learnerId, mcqA);
    check("attempt limit still 1", remaining.attemptLimit === 1);
    check("no attempts remaining after the single attempt", remaining.remaining === 0);
    const secondAttempt = await submitMcqAttempt(fxA.learnerId, fxA.credentialSlug, mcqA, { q1: "a", q2: "a" });
    check(
      "second submission still blocked (attempt_limit_reached)",
      secondAttempt.ok === false && (secondAttempt as { code: string }).code === "attempt_limit_reached",
    );
    const attemptRows = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
      [fxA.learnerId, mcqA],
    );
    check("still exactly one stored attempt", attemptRows[0]?.n === 1);
    check("a blocked re-submission created no extra certificate", (await countActiveCertificates(fxA.learnerId, fxA.credentialId)) === 1);

    // =====================================================================
    // G. Learner scoping / IDOR (#17, #18, #19)
    // =====================================================================
    section("The learner certificate list is scoped to ONE user (#18, #19):");
    // fxA's learner holds TWO rows by now: the one revoked above, and the re-issued
    // active one. Revoked certificates are deliberately RETAINED and shown as revoked.
    const activeA = (await getActiveCertificate(fxA.learnerId, fxA.credentialId))!;
    const mine = await listCertificatesForUser(fxA.learnerId);
    check("the owner sees both their certificates (active + retained revoked)", mine.length === 2);
    check("exactly one of them is valid", mine.filter((c) => c.valid).length === 1);
    check("exactly one of them is revoked", mine.filter((c) => c.status === "revoked").length === 1);
    check(
      "the valid one is the owner's active certificate",
      mine.find((c) => c.valid)?.verificationUuid === activeA.verificationUuid,
    );
    check("newest first (the re-issued certificate leads)", mine[0]?.verificationUuid === activeA.verificationUuid);
    check(
      "the learner's own list never exposes the admin revocation note",
      !JSON.stringify(mine).includes("ADMIN-ONLY-NOTE-DO-NOT-LEAK"),
    );

    const theirs = await listCertificatesForUser(fxA.otherLearnerId);
    check("another learner sees NONE of the owner's certificates (#19)", theirs.length === 0);
    check(
      "the other learner's list contains no reference to the owner's certificate",
      !JSON.stringify(theirs).includes(activeA.verificationUuid),
    );

    const crossFixture = await listCertificatesForUser(fxG.learnerId);
    check(
      "a learner from another fixture sees only their own certificate",
      crossFixture.length > 0 && crossFixture.every((c) => c.verificationUuid !== activeA.verificationUuid),
    );

    section("Cross-learner lookup by (user, credential) cannot be widened (#19):");
    const foreign = await getCertificateForUserAndCredential(fxA.otherLearnerId, fxA.credentialId);
    check("other learner has no certificate for the owner's credential", foreign === null);
    const malformedScope = await getCertificateForUserAndCredential("not-a-uuid", fxA.credentialId);
    check("malformed user id -> safe null (no DB error)", malformedScope === null);
    const listMalformed = await listCertificatesForUser("'; DROP TABLE certificates;--");
    check("malformed user id in the list -> empty, no DB error", listMalformed.length === 0);

    section("The account page derives identity SERVER-SIDE and accepts no user id (#17, #19):");
    const accountSrc = await readSource("app/account/certificates/page.tsx");
    const accountCode = stripComments(accountSrc); // assert on CODE, not on comments
    check("the account page uses the Day 2 auth adapter", accountCode.includes("getCurrentUser"));
    check("it lists using the server-derived user id", accountCode.includes("listCertificatesForUser(user.id)"));
    check("it renders a sign-in prompt when unauthenticated (#17)", accountCode.includes("Sign in to see your certificates"));
    check(
      "the page component takes NO props — no searchParams/params to tamper with (#19)",
      /export default async function AccountCertificatesPage\(\s*\)/.test(accountCode),
    );
    check(
      "it reads no searchParams anywhere (#19)",
      !accountCode.includes("searchParams"),
    );
    check(
      "it never reads a userId from a request",
      !/userId\s*=\s*(formData|searchParams|params)/.test(accountCode),
    );

    // =====================================================================
    // H. PDF — Option C honesty constraints (#23 N/A, #24)
    // =====================================================================
    section("PDF Option C: no renderer, and NO fake download action (#24):");
    check("list items report pdfAvailable:false", mine.every((c) => c.pdfAvailable === false));
    // `.pdf` as a FILE extension — not the `pdfAvailable` / `pdfFileId` identifiers,
    // which are exactly how the code says "there is no PDF".
    const PDF_FILE_REF = /\.pdf(?![A-Za-z])/i;
    check("no .pdf file reference anywhere in the account page", !PDF_FILE_REF.test(accountCode));
    check("no HTML download attribute", !/\bdownload\s*=/i.test(accountCode));
    check("no button element at all (no fake/disabled download control)", !/<button/i.test(accountCode));
    check(
      "no link is labelled 'Download'",
      !/<a[^>]*>[^<]*download/i.test(accountCode) && !/Download\s+(PDF|certificate)/i.test(accountCode),
    );
    check(
      "the honest non-action status is INERT text in a span, not an action",
      /<span className="certificate-pdf-status">[^<]*PDF download: not available yet/.test(accountCode),
    );
    const publicPageCode = stripComments(publicPageSrc);
    check(
      "the public verification page offers no PDF download either",
      !PDF_FILE_REF.test(publicPageCode) &&
        !/download/i.test(publicPageCode) &&
        !/<button/i.test(publicPageCode),
    );
    check(
      "no getLearnerCertificateDownload API was shipped (it could not produce a PDF)",
      !(await readSource("lib/certificates/lookup.ts")).includes("getLearnerCertificateDownload") &&
        !(await readSource("lib/certificates/issue.ts")).includes("getLearnerCertificateDownload"),
    );
    check(
      "the pdf_file_id seam exists but is unused (NULL) today",
      (await query<{ n: number }>(`SELECT count(*)::int AS n FROM certificates WHERE pdf_file_id IS NOT NULL`))[0].n === 0,
    );
    // #23 (PDF authorization/privacy/regeneration) is NOT APPLICABLE on Day 5 — no PDF
    // is implemented. See docs/ai-findings/day5_pdf_decision.md.

    // =====================================================================
    // I. D5-CX-001 REGRESSION — an attempt may only count for the credential it
    //    was actually recorded under.
    //
    //    INVARIANT: an assessment attempt contributes to certificate eligibility only
    //    when its LEARNER, CREDENTIAL and UNIT all match the evaluation target. A
    //    matching unit id alone is NOT sufficient.
    //
    //    Pre-fix, `getBestAttemptsPerUnit` matched on (user_id, node_id) only, so a
    //    pass recorded under credential A made credential B eligible whenever both
    //    credentials contained the same unit. These checks FAIL on the pre-fix code.
    // =====================================================================
    // D7-RR2-001 UPDATE: the `createSharedUnitFixture` graph (credential A -> unit U, and
    // credential B -> section B -> unit U) is now recognised as MALFORMED — U is a
    // credential->unit shortcut under A and a section->unit shortcut under B, and it has two
    // structural parents. The exact-path authority rejects it everywhere, which is a STRONGER
    // guarantee than the old credential-scoped-attempt behaviour: the shared unit can never get
    // an attempt and is never a valid requirement for either credential, so a cross-credential
    // leak is impossible by construction. (The (user, credential, unit) predicate in
    // getBestAttemptsPerUnit remains as defence in depth.)
    section("D7-RR2-001: a unit shared across two credentials is malformed and fully rejected:");
    const sh = await createSharedUnitFixture();
    sharedFixtures.push(sh);

    await enrollUserInCredential(sh.learnerId, sh.credAId);
    await enrollUserInCredential(sh.learnerId, sh.credBId);

    // The real production player submit path must reject the malformed shared unit BEFORE any
    // attempt is written — its exact authored path to credential A does not exist.
    const shSubmit = await submitMcqAttempt(sh.learnerId, sh.credASlug, sh.unitId, {
      q1: "a",
      q2: "a",
    });
    check("submitting the malformed shared unit via credential A is rejected", shSubmit.ok === false);
    check(
      "rejection is credential_mismatch (fails closed on the exact authored path)",
      shSubmit.ok === false && shSubmit.code === "credential_mismatch",
    );
    const attemptRow = await query<{ credential_id: string | null }>(
      `SELECT credential_id FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
      [sh.learnerId, sh.unitId],
    );
    check("NO attempt row was written for the malformed unit", attemptRow.length === 0);

    // The malformed shared unit makes each credential's ACTIVE hierarchy invalid -> both fail
    // CLOSED with `invalid_hierarchy` (D7-RR3-001: a malformed active descendant is never dropped
    // from the requirement set; it invalidates new eligibility until the graph is valid).
    const aEval = await evaluateCredentialCertificateEligibility(sh.learnerId, sh.credAId);
    check(
      "credential A is ineligible via invalid_hierarchy (malformed active graph)",
      aEval.eligible === false && aEval.reason === "invalid_hierarchy",
    );
    const bEval = await evaluateCredentialCertificateEligibility(sh.learnerId, sh.credBId);
    check(
      "credential B is ineligible via invalid_hierarchy (the shared unit does not leak into B)",
      bEval.eligible === false && bEval.reason === "invalid_hierarchy",
    );

    section("D7-RR2-001: even a hand-inserted, credential-scoped attempt on it cannot earn a cert:");
    // Force a perfectly credential-A-scoped attempt straight into the table (bypassing the
    // player gate that now rejects it). Eligibility must STILL fail closed, because the
    // ambiguous unit is excluded from the credential's required-unit set.
    await insertAttempt({
      userId: sh.learnerId,
      unitId: sh.unitId,
      credentialId: sh.credAId,
      attemptNumber: 1,
      percentage: 100,
    });
    const aEval2 = await evaluateCredentialCertificateEligibility(sh.learnerId, sh.credAId);
    check("a scoped attempt on a malformed unit still cannot earn a certificate", aEval2.eligible === false);
    check("reason remains invalid_hierarchy", aEval2.eligible === false && aEval2.reason === "invalid_hierarchy");
    const aIssue = await issueCertificateIfEligible(sh.learnerId, sh.credAId);
    check("no certificate is issued for the malformed shared unit", aIssue.issued === false);
    check("no active certificate for credential A", (await countActiveCerts(sh.learnerId, sh.credAId)) === 0);
    check("no active certificate for credential B", (await countActiveCerts(sh.learnerId, sh.credBId)) === 0);

    // A foreign / other-learner attempt on the malformed unit likewise cannot count.
    await insertAttempt({ userId: sh.otherLearnerId, unitId: sh.unitId, credentialId: sh.credBId, attemptNumber: 1, percentage: 100 });
    const bOther = await evaluateCredentialCertificateEligibility(sh.learnerId, sh.credBId);
    check("another learner's attempt on the shared unit does not count", bOther.eligible === false);
  } finally {
    // certificates + assessment_attempts reference users/nodes with ON DELETE RESTRICT.
    // The harness cleanup() now removes certificates itself; attempts are ours to clear.
    const userIds = fixtures.flatMap((fx) => [fx.learnerId, fx.otherLearnerId]);
    if (userIds.length > 0) {
      await query(`DELETE FROM assessment_attempts WHERE user_id = ANY($1::uuid[])`, [userIds]);
    }
    for (const fx of fixtures) await fx.cleanup();
    for (const sh of sharedFixtures) await sh.cleanup();
    await closePool();
  }

  summarize("certificate");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
