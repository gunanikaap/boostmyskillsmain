// Day 7 — native builder integration tests (real database, real services).
//
// Exercises the production services end to end: hierarchy, typed unit payloads, reorder,
// deletion safety, publish readiness, the certification rule — and, crucially, that the
// LEARNER PLAYER sees exactly what the builder wrote, in the same order.
//
// Fixtures are isolated (random uuids) and removed in `finally`. Nothing is truncated.

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, closePool, createFixture, section, summarize } from "./harness.mts";

import {
  archiveStructureNode,
  canDeleteStructureNode,
  createSection,
  createSubsection,
  createUnit,
  deleteStructureNode,
  listCredentialStructure,
  updateUnit,
} from "@/lib/admin/builder/structure";
import { moveStructureNode, reorderChildren } from "@/lib/admin/builder/reorder";
import { getPublishReadinessReport } from "@/lib/admin/builder/publishReadiness";
import {
  getCredentialCertificationRule,
  updateCredentialCertificationRule,
} from "@/lib/admin/builder/certificationRule";
import { publishNode } from "@/lib/admin/content/publishing";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { getUnitForLearner } from "@/lib/player/getUnitForLearner";
import { submitMcqAttempt } from "@/lib/player/mcq";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { resolveCredentialPassMark } from "@/lib/certificates/eligibility";
import { performCreateStructureNode } from "@/lib/admin/builder/builderActions";
import type { BuilderActionDeps } from "@/lib/admin/builder/builderActions";
import type { CurrentUser } from "@/lib/auth/types";
import type { UnitInput } from "@/lib/admin/builder/types";

const READING: UnitInput = {
  title: "Reading unit",
  unitType: "reading",
  html: "<h2>Decarbonising cities</h2><p>Cities emit most of the world's CO2.</p>",
};
const VIDEO: UnitInput = {
  title: "Video unit",
  unitType: "video",
  youtubeRef: "https://www.youtube.com/watch?v=80oaiSnybPc",
};
const MCQ: UnitInput = {
  title: "MCQ unit",
  unitType: "mcq",
  passMark: 50,
  attemptLimit: 1,
  mcqQuestions: [
    {
      id: "q1",
      prompt: "Which gas drives anthropogenic warming?",
      options: [
        { id: "o1", text: "Nitrogen" },
        { id: "o2", text: "Carbon dioxide" },
      ],
      correctOptionIds: ["o2"],
    },
  ],
};

async function main(): Promise<void> {
  const fx = await createFixture();
  const tag = fx.tag;

  const adminId = randomUUID();
  const learnerId = fx.learnerId;
  await query(
    `INSERT INTO users (id, email, display_name, role, is_active)
     VALUES ($1, $2, 'IT Builder Admin', 'admin', true)`,
    [adminId, `it-builder-admin-${tag}@boostmyskills.test`],
  );

  // A second, EMPTY credential of our own, so publish-readiness can be tested from zero
  // without disturbing the shared fixture tree.
  const credId = randomUUID();
  await query(
    `INSERT INTO content_nodes
       (id, node_type, slug, title, code, organisation, summary, metadata,
        publication_status, visibility)
     VALUES ($1, 'credential', $2, $3, 'ITB01', 'IT University', 'About this credential',
             $4::jsonb, 'draft', 'hidden')`,
    [credId, `it-builder-cred-${tag}`, `IT Builder Credential ${tag}`, JSON.stringify({ author: "IT Author" })],
  );
  await query(
    `INSERT INTO content_links (parent_id, child_id, relation, position)
     VALUES ($1, $2, 'contains', 1)`,
    [fx.projectId, credId],
  );

  const createdIds: string[] = [credId, adminId];

  try {
    // -----------------------------------------------------------------------
    section("Authorization — every builder service re-checks users.role:");
    // -----------------------------------------------------------------------
    const anon = await createSection(null, credId, { title: "Nope" });
    check("anonymous cannot create a Section", !anon.ok && anon.code === "forbidden");

    const asLearner = await createSection(learnerId, credId, { title: "Nope" });
    check("a learner cannot create a Section", !asLearner.ok && asLearner.code === "forbidden");

    const badActor = await createSection("not-a-uuid", credId, { title: "Nope" });
    check("a malformed actor id is forbidden, not a DB error", !badActor.ok && badActor.code === "forbidden");

    const learnerMove = await moveStructureNode(learnerId, credId, "section", randomUUID(), "up");
    check("a learner cannot reorder", !learnerMove.ok && learnerMove.code === "forbidden");

    const learnerRule = await updateCredentialCertificationRule(learnerId, credId, {
      ruleType: "pass_score",
      passMark: 10,
    });
    check("a learner cannot change the certification rule", !learnerRule.ok && learnerRule.code === "forbidden");

    // -----------------------------------------------------------------------
    section("");
    section("Hierarchy — credential > section > subsection > unit:");
    // -----------------------------------------------------------------------
    const s1 = await createSection(adminId, credId, { title: "Section One" });
    check("a Section is created under a Credential", s1.ok);
    if (!s1.ok) throw new Error("cannot continue without a section");
    createdIds.push(s1.value.id);

    const sub1 = await createSubsection(adminId, credId, s1.value.id, { title: "Subsection One" });
    check("a Subsection is created under a Section", sub1.ok);
    if (!sub1.ok) throw new Error("cannot continue without a subsection");
    createdIds.push(sub1.value.id);

    const uReading = await createUnit(adminId, credId, sub1.value.id, READING);
    const uVideo = await createUnit(adminId, credId, sub1.value.id, VIDEO);
    const uMcq = await createUnit(adminId, credId, sub1.value.id, MCQ);
    check("a Reading Unit is created under a Subsection", uReading.ok);
    check("a Video Unit is created under a Subsection", uVideo.ok);
    check("an MCQ Unit is created under a Subsection", uMcq.ok);
    if (!uReading.ok || !uVideo.ok || !uMcq.ok) throw new Error("cannot continue without units");
    createdIds.push(uReading.value.id, uVideo.value.id, uMcq.value.id);

    section("Hierarchy — illegal parents are refused by the SERVICE, not just the form:");
    const sectionUnderProject = await createSection(adminId, fx.projectId, { title: "Bad" });
    check(
      "a Section under a PROJECT is rejected (invalid_link)",
      !sectionUnderProject.ok && sectionUnderProject.code === "invalid_link",
    );
    const sectionUnderProgramme = await createSection(adminId, fx.programmeId, { title: "Bad" });
    check(
      "a Section under a PROGRAMME is rejected — no programme-authored hierarchy",
      !sectionUnderProgramme.ok && sectionUnderProgramme.code === "invalid_link",
    );
    const subUnderCredential = await createSubsection(adminId, credId, credId, { title: "Bad" });
    check(
      "a Subsection directly under a Credential is rejected (level skipped)",
      !subUnderCredential.ok && subUnderCredential.code === "invalid_link",
    );
    const unitUnderSection = await createUnit(adminId, credId, s1.value.id, READING);
    check(
      "a Unit directly under a Section is rejected (level skipped)",
      !unitUnderSection.ok && unitUnderSection.code === "invalid_link",
    );
    const unitUnderUnit = await createUnit(adminId, credId, uReading.value.id, READING);
    check("a Unit under a UNIT is rejected — a unit is never a parent", !unitUnderUnit.ok && unitUnderUnit.code === "invalid_link");
    const subUnderProgramme = await createSubsection(adminId, credId, fx.programmeId, { title: "Bad" });
    check("a Subsection under a PROGRAMME is rejected", !subUnderProgramme.ok && subUnderProgramme.code === "invalid_link");
    const unitUnderProgramme = await createUnit(adminId, credId, fx.programmeId, READING);
    check("a Unit under a PROGRAMME is rejected", !unitUnderProgramme.ok && unitUnderProgramme.code === "invalid_link");
    const sectionUnderMissing = await createSection(adminId, randomUUID(), { title: "Bad" });
    check("a Section under a non-existent parent is not_found", !sectionUnderMissing.ok && sectionUnderMissing.code === "not_found");

    // -----------------------------------------------------------------------
    section("");
    section("Typed unit payloads are rejected server-side when unsafe:");
    // -----------------------------------------------------------------------
    const badVideo = await createUnit(adminId, credId, sub1.value.id, {
      title: "Bad video",
      unitType: "video",
      youtubeRef: '<iframe src="https://evil.example"></iframe>',
    });
    check("an iframe payload is refused for a Video unit", !badVideo.ok && badVideo.code === "invalid_input");

    const badReading = await createUnit(adminId, credId, sub1.value.id, {
      title: "Bad reading",
      unitType: "reading",
      html: "<p>hi</p><script>alert(1)</script>",
    });
    check("a <script> payload is refused for a Reading unit", !badReading.ok && badReading.code === "invalid_input");

    const badMcq = await createUnit(adminId, credId, sub1.value.id, {
      title: "Bad mcq",
      unitType: "mcq",
      passMark: 50,
      attemptLimit: 1,
      mcqQuestions: [
        {
          id: "q1",
          prompt: "p",
          options: [
            { id: "o1", text: "a" },
            { id: "o2", text: "b" },
          ],
          correctOptionIds: ["o1", "o2"], // two answers — the grader is single-select
        },
      ],
    });
    check("a two-answer MCQ is refused (the grader is single-select)", !badMcq.ok && badMcq.code === "invalid_input");

    const rows = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM content_nodes
        WHERE title IN ('Bad video','Bad reading','Bad mcq') AND deleted_at IS NULL`,
    );
    check("no rejected unit was written to the database", rows[0].n === 0);

    // -----------------------------------------------------------------------
    section("");
    section("The stored payload is the shape the Day 4 player parses:");
    // -----------------------------------------------------------------------
    const stored = await query<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM content_nodes WHERE id = $1`,
      [uVideo.value.id],
    );
    const video = stored[0].metadata.video as Record<string, unknown>;
    check("the video URL was NORMALISED to a bare 11-char id", video.youtube_id === "80oaiSnybPc");
    check("the video payload uses snake_case unit_type", stored[0].metadata.unit_type === "video");

    const storedMcq = await query<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM content_nodes WHERE id = $1`,
      [uMcq.value.id],
    );
    const mcqMeta = storedMcq[0].metadata.mcq as Record<string, unknown>;
    check("the MCQ payload uses snake_case pass_mark", mcqMeta.pass_mark === 50);
    check("the MCQ payload uses snake_case attempt_limit", mcqMeta.attempt_limit === 1);

    // -----------------------------------------------------------------------
    section("");
    section("Reorder — sibling-scoped, atomic, deterministic:");
    // -----------------------------------------------------------------------
    const tree1 = await listCredentialStructure(adminId, credId);
    if (!tree1.ok) throw new Error("tree read failed");
    const unitOrder1 = tree1.value.sections[0].subsections[0].units.map((u) => u.title);
    check(
      "units are in creation order to start with",
      unitOrder1.join(" > ") === "Reading unit > Video unit > MCQ unit",
    );
    check(
      "positions are normalised gapless 1..N",
      tree1.value.sections[0].subsections[0].units.map((u) => u.position).join(",") === "1,2,3",
    );

    const moved = await moveStructureNode(adminId, credId, "unit", uMcq.value.id, "up");
    check("moving the MCQ unit up succeeds", moved.ok);

    const tree2 = await listCredentialStructure(adminId, credId);
    if (!tree2.ok) throw new Error("tree read failed");
    check(
      "the MCQ unit moved one place up",
      tree2.value.sections[0].subsections[0].units.map((u) => u.title).join(" > ") ===
        "Reading unit > MCQ unit > Video unit",
    );

    const first = tree2.value.sections[0].subsections[0].units[0];
    const nudge = await moveStructureNode(adminId, credId, "unit", first.id, "up");
    const tree3 = await listCredentialStructure(adminId, credId);
    check("moving the FIRST unit up is a successful no-op, not an error", nudge.ok);
    check(
      "the order is unchanged after the no-op",
      tree3.ok &&
        tree3.value.sections[0].subsections[0].units.map((u) => u.title).join(" > ") ===
          "Reading unit > MCQ unit > Video unit",
    );

    section("Reorder — explicit full reorder rejects bad input:");
    const dup = await reorderChildren(adminId, credId, sub1.value.id, "unit", [
      uReading.value.id,
      uReading.value.id,
      uVideo.value.id,
    ]);
    check("a DUPLICATE id is rejected", !dup.ok && dup.code === "invalid_input");

    const missing = await reorderChildren(adminId, credId, sub1.value.id, "unit", [uReading.value.id]);
    check("an OMITTED sibling is rejected", !missing.ok && missing.code === "invalid_input");

    const foreign = await reorderChildren(adminId, credId, sub1.value.id, "unit", [
      uReading.value.id,
      uVideo.value.id,
      fx.unitIds[0], // a unit belonging to ANOTHER subsection
    ]);
    check("a FOREIGN (cross-parent) id is rejected", !foreign.ok && foreign.code === "invalid_input");

    const wrongParent = await reorderChildren(adminId, credId, credId, "unit", [uReading.value.id]);
    check(
      "reordering units under a CREDENTIAL is rejected (wrong parent kind)",
      !wrongParent.ok && wrongParent.code === "invalid_link",
    );

    const goodReorder = await reorderChildren(adminId, credId, sub1.value.id, "unit", [
      uVideo.value.id,
      uReading.value.id,
      uMcq.value.id,
    ]);
    check("an exact, complete reorder succeeds", goodReorder.ok);

    const tree4 = await listCredentialStructure(adminId, credId);
    check(
      "the explicit order was applied",
      tree4.ok &&
        tree4.value.sections[0].subsections[0].units.map((u) => u.title).join(" > ") ===
          "Video unit > Reading unit > MCQ unit",
    );

    // -----------------------------------------------------------------------
    section("");
    section("Publish readiness — structure-aware, and it gates the real Publish action:");
    // -----------------------------------------------------------------------
    // Add a second, EMPTY section so an incomplete branch blocks publication.
    const sEmpty = await createSection(adminId, credId, { title: "Empty Section" });
    if (!sEmpty.ok) throw new Error("section create failed");
    createdIds.push(sEmpty.value.id);

    const r1 = await getPublishReadinessReport(adminId, credId);
    check(
      "a Section with no Subsections blocks publication",
      r1.ok && !r1.value.ok && r1.value.structureErrors.some((e) => e.nodeId === sEmpty.value.id),
    );

    const pub1 = await publishNode(adminId, "credential", credId);
    check(
      "the EXISTING publish action is blocked by the new readiness rules",
      !pub1.ok && pub1.code === "not_publishable",
    );
    const stillDraft = await query<{ publication_status: string }>(
      `SELECT publication_status FROM content_nodes WHERE id = $1`,
      [credId],
    );
    check("the refused publish did not change the credential (atomic)", stillDraft[0].publication_status === "draft");

    // An empty SUBSECTION also blocks.
    const subEmpty = await createSubsection(adminId, credId, sEmpty.value.id, { title: "Empty Subsection" });
    if (!subEmpty.ok) throw new Error("subsection create failed");
    createdIds.push(subEmpty.value.id);

    const r2 = await getPublishReadinessReport(adminId, credId);
    check(
      "a Subsection with no Units blocks publication",
      r2.ok && !r2.value.ok && r2.value.structureErrors.some((e) => e.nodeId === subEmpty.value.id),
    );

    // Archiving the incomplete branch is a legitimate way to become publishable.
    const archived = await archiveStructureNode(adminId, credId, "section", sEmpty.value.id);
    check("the incomplete Section can be archived", archived.ok);

    const r3 = await getPublishReadinessReport(adminId, credId);
    check("an ARCHIVED incomplete Section no longer blocks publication", r3.ok && r3.value.ok);

    const pub2 = await publishNode(adminId, "credential", credId);
    check("a complete Credential now publishes", pub2.ok);

    section("Publish readiness — a malformed stored payload blocks publication:");
    // Corrupt a unit's payload directly in the DB, as an older code path or a raw SQL edit
    // could. Readiness must catch it even though it never went through the validator.
    await query(
      `UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`,
      [
        uVideo.value.id,
        JSON.stringify({ unit_type: "video", video: { youtube_id: "https://evil.example/x" } }),
      ],
    );
    const r4 = await getPublishReadinessReport(adminId, credId);
    check(
      "a stored Video unit with a junk reference blocks publication",
      r4.ok && !r4.value.ok && r4.value.structureErrors.some((e) => e.nodeId === uVideo.value.id),
    );
    const rePublish = await publishNode(adminId, "credential", credId);
    check("re-publishing is refused while a unit payload is invalid", !rePublish.ok && rePublish.code === "not_publishable");

    // Repair it through the service.
    const fixed = await updateUnit(adminId, credId, uVideo.value.id, VIDEO);
    check("the unit is repaired through the builder", fixed.ok);
    const r5 = await getPublishReadinessReport(adminId, credId);
    check("readiness passes again after the repair", r5.ok && r5.value.ok);

    // -----------------------------------------------------------------------
    section("");
    section("The LEARNER PLAYER sees exactly what the builder wrote:");
    // -----------------------------------------------------------------------
    await publishNode(adminId, "credential", credId);
    await enrollUserInCredential(learnerId, credId);

    const credSlug = `it-builder-cred-${tag}`;
    const player = await getCredentialPlayer(learnerId, credSlug);
    check("the learner can open the builder-created credential", player !== null);
    check(
      "the learner sees the one active Section (the archived one is hidden)",
      player !== null && player.sections.length === 1,
    );
    check(
      "the learner sees the Units in the SAME order the admin set",
      player !== null &&
        player.sections[0].subsections[0].units.map((u) => u.title).join(" > ") ===
          "Video unit > Reading unit > MCQ unit",
    );

    section("Reorder immediately changes the learner's order:");
    await moveStructureNode(adminId, credId, "unit", uMcq.value.id, "up");
    const player2 = await getCredentialPlayer(learnerId, credSlug);
    check(
      "after an admin reorder, the learner order changes to match",
      player2 !== null &&
        player2.sections[0].subsections[0].units.map((u) => u.title).join(" > ") ===
          "Video unit > MCQ unit > Reading unit",
    );

    section("MCQ answer-key protection and server-side grading:");
    const learnerUnit = await getUnitForLearner(learnerId, credSlug, uMcq.value.id);
    check("the learner can open the builder-created MCQ unit", learnerUnit.ok);
    const serialized = JSON.stringify(learnerUnit);
    check("the learner payload leaks no answer key", !/correct/i.test(serialized));
    check("the learner payload carries the options", learnerUnit.ok && (learnerUnit.unit.mcq?.questions[0].options.length ?? 0) === 2);

    const graded = await submitMcqAttempt(learnerId, credSlug, uMcq.value.id, { q1: "o2" });
    check("a correct answer is graded 100% on the server", graded.ok && graded.result.percentage === 100);
    check("the server marks it passed", graded.ok && graded.result.passed === true);

    const attempts = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM assessment_attempts WHERE user_id = $1 AND node_id = $2`,
      [learnerId, uMcq.value.id],
    );
    check("exactly one attempt row was written", attempts[0].n === 1);

    const progress = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM progress_records WHERE user_id = $1 AND node_id = $2 AND status = 'completed'`,
      [learnerId, uMcq.value.id],
    );
    check("progress was recorded for the builder-created unit", progress[0].n === 1);

    // -----------------------------------------------------------------------
    section("");
    section("Deletion safety — learner history is never destroyed:");
    // -----------------------------------------------------------------------
    const safety = await canDeleteStructureNode(uMcq.value.id);
    check("the MCQ unit is now UNDELETABLE (it has an attempt)", !safety.deletable);

    const refused = await deleteStructureNode(adminId, credId, "unit", uMcq.value.id);
    check("deleting a unit with learner history is REFUSED", !refused.ok && refused.code === "conflict");

    const stillThere = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM content_nodes WHERE id = $1 AND deleted_at IS NULL`,
      [uMcq.value.id],
    );
    check("the unit still exists after the refused delete", stillThere[0].n === 1);
    const historyIntact = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM assessment_attempts WHERE node_id = $1`,
      [uMcq.value.id],
    );
    check("the learner's attempt survives untouched", historyIntact[0].n === 1);

    section("Archiving is the safe alternative, and it never touches learner data:");
    const arch = await archiveStructureNode(adminId, credId, "unit", uMcq.value.id);
    check("the used unit CAN be archived", arch.ok);
    const afterArchive = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM assessment_attempts WHERE node_id = $1`,
      [uMcq.value.id],
    );
    check("archiving preserved the attempt row", afterArchive[0].n === 1);
    const playerAfterArchive = await getCredentialPlayer(learnerId, credSlug);
    check(
      "the archived unit disappears from the learner's tree",
      playerAfterArchive !== null &&
        !playerAfterArchive.sections[0].subsections[0].units.some((u) => u.id === uMcq.value.id),
    );

    section("An UNUSED unit can be deleted, and siblings renormalise:");
    const spare = await createUnit(adminId, credId, sub1.value.id, { ...READING, title: "Spare unit" });
    if (!spare.ok) throw new Error("spare create failed");
    createdIds.push(spare.value.id);
    const del = await deleteStructureNode(adminId, credId, "unit", spare.value.id);
    check("a unit with no learner history is deleted", del.ok);
    const gone = await query<{ deleted_at: string | null }>(
      `SELECT deleted_at FROM content_nodes WHERE id = $1`,
      [spare.value.id],
    );
    check("the delete is a SOFT delete (deleted_at set, row retained)", gone[0]?.deleted_at !== null);

    // NB: the ADMIN tree still lists the archived MCQ unit — archived is not deleted — so
    // three units remain here (Video, MCQ[archived], Reading) even though the learner sees two.
    const treeAfterDelete = await listCredentialStructure(adminId, credId);
    const positionsAfterDelete = treeAfterDelete.ok
      ? treeAfterDelete.value.sections[0].subsections[0].units.map((u) => u.position)
      : [];
    check(
      "sibling positions renormalise to a gapless 1..N after a delete",
      positionsAfterDelete.join(",") === "1,2,3",
    );
    check(
      "the deleted unit is gone from the admin tree, the archived one is not",
      treeAfterDelete.ok &&
        !treeAfterDelete.value.sections[0].subsections[0].units.some((u) => u.id === spare.value.id) &&
        treeAfterDelete.value.sections[0].subsections[0].units.some((u) => u.id === uMcq.value.id),
    );

    // -----------------------------------------------------------------------
    section("");
    section("Certification rule — configures the Day 5 engine, does not replace it:");
    // -----------------------------------------------------------------------
    const rule0 = await getCredentialCertificationRule(adminId, credId);
    check("an unconfigured credential reports the default threshold of 50", rule0.ok && rule0.value.passMark === 50);
    check("and reports that it is NOT configured", rule0.ok && rule0.value.configured === false);

    const badRule = await updateCredentialCertificationRule(adminId, credId, {
      ruleType: "pass_score",
      passMark: 101,
    });
    check("a threshold above 100 is rejected", !badRule.ok && badRule.code === "invalid_input");
    const badType = await updateCredentialCertificationRule(adminId, credId, {
      ruleType: "completion",
      passMark: 50,
    });
    check("an unsupported rule type is rejected", !badType.ok && badType.code === "invalid_input");

    const setRule = await updateCredentialCertificationRule(adminId, credId, {
      ruleType: "pass_score",
      passMark: 70,
    });
    check("a valid threshold is saved", setRule.ok && setRule.value.passMark === 70);

    const meta = await query<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM content_nodes WHERE id = $1`,
      [credId],
    );
    const cert = meta[0].metadata.certificate as Record<string, unknown>;
    check("it is written to metadata.certificate.pass_mark — the field Day 5 reads", cert.pass_mark === 70);
    check("the author metadata survived the shallow merge", meta[0].metadata.author === "IT Author");

    const resolved = resolveCredentialPassMark(meta[0].metadata);
    check(
      "the Day 5 eligibility service resolves the NEW threshold",
      resolved.passMark === 70 && resolved.passMarkSource === "credential_certificate_metadata",
    );

    // -----------------------------------------------------------------------
    section("");
    section("The ACTION layer calls requireAdmin() before anything else:");
    // -----------------------------------------------------------------------
    // Drives the real server-action logic (FormData in, redirect out) with an injected
    // requireAdmin, which is the same code path the "use server" wrapper runs — only the
    // Next transport is stubbed. This is what proves the page-level guard is never relied
    // on alone.
    let guardCalls = 0;
    const spyDeps: BuilderActionDeps = {
      requireAdmin: async (): Promise<CurrentUser> => {
        guardCalls++;
        return {
          id: adminId,
          email: `it-builder-admin-${tag}@boostmyskills.test`,
          displayName: "IT Builder Admin",
          role: "admin",
          isActive: true,
          provider: "local",
        };
      },
      revalidate: () => {},
    };

    const fdSection = new FormData();
    fdSection.set("credentialId", credId);
    fdSection.set("nodeType", "section");
    fdSection.set("parentId", credId);
    fdSection.set("title", "Action Section");
    // A client trying to smuggle identity or state. None of these fields is ever read.
    fdSection.set("actorId", learnerId);
    fdSection.set("role", "admin");
    fdSection.set("publication_status", "published");

    const actSection = await performCreateStructureNode(fdSection, spyDeps);
    check("the action called requireAdmin() before mutating", guardCalls === 1);
    check("the action redirects back to the builder with ok=added", actSection.redirectTo.includes("ok=added"));

    const actionSectionRow = await query<{ id: string }>(
      `SELECT id FROM content_nodes WHERE title = 'Action Section' AND deleted_at IS NULL`,
    );
    check("the Section really was created through the action layer", actionSectionRow.length === 1);
    if (actionSectionRow[0]) createdIds.push(actionSectionRow[0].id);

    // A unit through the action layer, including the MCQ form grid.
    const fdSub = new FormData();
    fdSub.set("credentialId", credId);
    fdSub.set("nodeType", "subsection");
    fdSub.set("parentId", actionSectionRow[0].id);
    fdSub.set("title", "Action Subsection");
    await performCreateStructureNode(fdSub, spyDeps);
    const actionSubRow = await query<{ id: string }>(
      `SELECT id FROM content_nodes WHERE title = 'Action Subsection' AND deleted_at IS NULL`,
    );
    if (actionSubRow[0]) createdIds.push(actionSubRow[0].id);

    const fdMcq = new FormData();
    fdMcq.set("credentialId", credId);
    fdMcq.set("nodeType", "unit");
    fdMcq.set("unitType", "mcq");
    fdMcq.set("parentId", actionSubRow[0].id);
    fdMcq.set("title", "Action MCQ");
    fdMcq.set("passMark", "50");
    fdMcq.set("attemptLimit", "1");
    fdMcq.set("q1_prompt", "Pick the greenhouse gas");
    fdMcq.set("q1_opt1", "Nitrogen");
    fdMcq.set("q1_opt2", "Carbon dioxide");
    fdMcq.set("q1_correct", "o2");
    // Client-supplied grading claims — must be ignored entirely.
    fdMcq.set("score", "100");
    fdMcq.set("passed", "true");
    fdMcq.set("percentage", "100");

    const actMcq = await performCreateStructureNode(fdMcq, spyDeps);
    check("an MCQ unit is created through the action layer", actMcq.redirectTo.includes("ok=added"));

    const actionMcqRow = await query<{ id: string; metadata: Record<string, unknown> }>(
      `SELECT id, metadata FROM content_nodes WHERE title = 'Action MCQ' AND deleted_at IS NULL`,
    );
    if (actionMcqRow[0]) createdIds.push(actionMcqRow[0].id);
    const actionMcqMeta = actionMcqRow[0]?.metadata.mcq as Record<string, unknown>;
    check(
      "the answer key posted by the author is stored",
      JSON.stringify(actionMcqMeta?.questions).includes('"correct_option_ids":["o2"]'),
    );
    check(
      "the client's score/passed/percentage claims were NOT stored anywhere on the unit",
      !JSON.stringify(actionMcqRow[0]?.metadata).includes("passed") &&
        !JSON.stringify(actionMcqRow[0]?.metadata).includes("percentage"),
    );

    section("An invalid payload posted to the action is refused with a safe message:");
    const fdBad = new FormData();
    fdBad.set("credentialId", credId);
    fdBad.set("nodeType", "unit");
    fdBad.set("unitType", "reading");
    fdBad.set("parentId", actionSubRow[0].id);
    fdBad.set("title", "Bad action reading");
    fdBad.set("html", "<script>alert(1)</script>");
    const actBad = await performCreateStructureNode(fdBad, spyDeps);
    check("an unsafe Reading payload is refused by the action", actBad.redirectTo.includes("err=invalid_input"));
    check(
      "the error surfaced to the admin leaks no SQL, stack trace or path",
      !/select |insert |pg_|node_modules|Error:/i.test(decodeURIComponent(actBad.redirectTo)),
    );
    const badRow = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM content_nodes WHERE title = 'Bad action reading' AND deleted_at IS NULL`,
    );
    check("nothing was written for the refused action", badRow[0].n === 0);

    section("A bogus nodeType posted to the action is refused:");
    const fdBogus = new FormData();
    fdBogus.set("credentialId", credId);
    fdBogus.set("nodeType", "credential"); // not a structure kind
    fdBogus.set("parentId", credId);
    fdBogus.set("title", "Nope");
    const actBogus = await performCreateStructureNode(fdBogus, spyDeps);
    check("posting nodeType=credential to the builder action is refused", actBogus.redirectTo.includes("err=invalid_input"));

    // -----------------------------------------------------------------------
    section("");
    section("Audit events were recorded for every builder mutation:");
    // -----------------------------------------------------------------------
    const audits = await query<{ action: string }>(
      `SELECT DISTINCT action FROM audit_events WHERE actor_id = $1 ORDER BY action`,
      [adminId],
    );
    const actions = audits.map((a) => a.action);
    for (const expected of [
      "section_created",
      "subsection_created",
      "unit_created",
      "unit_updated",
      "units_reordered",
      "unit_archived",
      "unit_deleted",
      "section_archived",
      "certification_rule_updated",
    ]) {
      check(`audit event '${expected}' was recorded`, actions.includes(expected));
    }
    const leak = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_events
        WHERE actor_id = $1 AND diff::text ILIKE '%correct_option%'`,
      [adminId],
    );
    check("no audit diff leaks an MCQ answer key", leak[0].n === 0);
  } finally {
    // Clean up everything this test created, in FK-safe order.
    await query(`DELETE FROM audit_events WHERE actor_id = $1`, [adminId]);
    await query(`DELETE FROM certificates WHERE node_id = $1 OR user_id = $2`, [credId, learnerId]);
    await query(`DELETE FROM assessment_attempts WHERE credential_id = $1`, [credId]);
    await query(
      `DELETE FROM assessment_attempts WHERE node_id = ANY($1::uuid[])`,
      [createdIds],
    );
    await query(`DELETE FROM progress_records WHERE node_id = ANY($1::uuid[])`, [createdIds]);
    await query(`DELETE FROM enrollments WHERE node_id = ANY($1::uuid[])`, [createdIds]);
    await query(
      `DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`,
      [createdIds],
    );
    await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [createdIds]);
    await query(`DELETE FROM users WHERE id = $1`, [adminId]);
    await fx.cleanup();
    await closePool();
  }

  summarize("builder");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
