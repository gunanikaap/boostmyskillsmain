// Day 7 remediation — cross-Credential builder-context isolation (Codex D7-CX-001).
//
// The rejected candidate let an admin acting from Credential A's builder mutate a node under
// Credential B by posting B's node id with A's route context. These tests build two real
// Credentials (A and B), each with its own Section > Subsection > Unit, and prove — through
// BOTH the service layer AND the real server-action layer — that an A-context request naming
// a B node is rejected with no write, no audit success event, and no misleading redirect,
// while the same admin using B's correct context still succeeds.
//
// Isolated fixtures (random UUIDs), removed in `finally`.

import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/pool";
import { check, closePool, section, summarize } from "./harness.mts";

import {
  archiveStructureNode,
  createSection,
  createSubsection,
  createUnit,
  deleteStructureNode,
  updateSection,
  updateSubsection,
  updateUnit,
} from "@/lib/admin/builder/structure";
import { moveStructureNode, reorderChildren } from "@/lib/admin/builder/reorder";
import {
  defaultBuilderActionDeps,
  performArchiveStructureNode,
  performCreateStructureNode,
  performDeleteStructureNode,
  performMoveStructureNode,
  performUpdateStructureNode,
} from "@/lib/admin/builder/builderActions";
import type { BuilderActionDeps } from "@/lib/admin/builder/builderActions";
import type { CurrentUser } from "@/lib/auth/types";
import type { UnitInput } from "@/lib/admin/builder/types";

const READING: UnitInput = {
  title: "Reading",
  unitType: "reading",
  html: "<h2>Heading</h2><p>Body content.</p>",
};
const MCQ: UnitInput = {
  title: "MCQ",
  unitType: "mcq",
  passMark: 50,
  attemptLimit: 1,
  mcqQuestions: [
    {
      id: "q1",
      prompt: "Pick one",
      options: [
        { id: "o1", text: "A" },
        { id: "o2", text: "B" },
      ],
      correctOptionIds: ["o2"],
    },
  ],
};

async function insertCredential(projectId: string, tag: string, suffix: string): Promise<string> {
  const id = randomUUID();
  await query(
    `INSERT INTO content_nodes
       (id, node_type, slug, title, code, organisation, summary, metadata,
        publication_status, visibility)
     VALUES ($1, 'credential', $2, $3, $4, 'IT University', 'About', '{"author":"A"}'::jsonb,
             'draft', 'hidden')`,
    [id, `it-ctx-cred-${suffix}-${tag}`, `IT Ctx Credential ${suffix} ${tag}`, `ITX${suffix}${tag.slice(0, 3)}`],
  );
  await query(
    `INSERT INTO content_links (parent_id, child_id, relation, position)
     VALUES ($1, $2, 'contains', 1)`,
    [projectId, id],
  );
  return id;
}

async function titleOf(id: string): Promise<string | null> {
  const rows = await query<{ title: string }>(`SELECT title FROM content_nodes WHERE id = $1`, [id]);
  return rows[0]?.title ?? null;
}
async function stateOf(id: string): Promise<string | null> {
  const rows = await query<{ publication_status: string }>(
    `SELECT publication_status FROM content_nodes WHERE id = $1 AND deleted_at IS NULL`,
    [id],
  );
  return rows[0]?.publication_status ?? null;
}

async function main(): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const learnerId = randomUUID();
  const projectId = randomUUID();

  await query(
    `INSERT INTO users (id, email, display_name, role, is_active) VALUES
       ($1, $2, 'IT Ctx Admin', 'admin', true),
       ($3, $4, 'IT Ctx Learner', 'learner', true)`,
    [adminId, `it-ctx-admin-${tag}@boostmyskills.test`, learnerId, `it-ctx-learner-${tag}@boostmyskills.test`],
  );
  await query(
    `INSERT INTO content_nodes (id, node_type, slug, title, publication_status, visibility)
     VALUES ($1, 'project', $2, 'IT Ctx Project', 'published', 'visible')`,
    [projectId, `it-ctx-proj-${tag}`],
  );

  const credA = await insertCredential(projectId, tag, "A");
  const credB = await insertCredential(projectId, tag, "B");
  const nodeIds: string[] = [];

  const spyDeps: BuilderActionDeps = {
    ...defaultBuilderActionDeps,
    requireAdmin: async (): Promise<CurrentUser> => ({
      id: adminId,
      email: `it-ctx-admin-${tag}@boostmyskills.test`,
      displayName: "IT Ctx Admin",
      role: "admin",
      isActive: true,
      provider: "local",
    }),
    revalidate: () => {},
  };

  try {
    // Build both trees through the REAL services, each with its own correct context.
    const sA = await createSection(adminId, credA, { title: "A Section" });
    const sB = await createSection(adminId, credB, { title: "B Section" });
    if (!sA.ok || !sB.ok) throw new Error("section setup failed");
    const subA = await createSubsection(adminId, credA, sA.value.id, { title: "A Subsection" });
    const subB = await createSubsection(adminId, credB, sB.value.id, { title: "B Subsection" });
    if (!subA.ok || !subB.ok) throw new Error("subsection setup failed");
    const uA = await createUnit(adminId, credA, subA.value.id, READING);
    const uB = await createUnit(adminId, credB, subB.value.id, { ...READING, title: "B Unit" });
    const uB2 = await createUnit(adminId, credB, subB.value.id, { ...MCQ, title: "B Unit History" });
    if (!uA.ok || !uB.ok || !uB2.ok) throw new Error("unit setup failed");
    nodeIds.push(credA, credB, sA.value.id, sB.value.id, subA.value.id, subB.value.id, uA.value.id, uB.value.id, uB2.value.id);

    // Give uB2 real learner history, to prove failed cross-context ops never touch it.
    await query(`INSERT INTO enrollments (user_id, node_id, status) VALUES ($1, $2, 'active')`, [learnerId, credB]);
    await query(
      `INSERT INTO progress_records (user_id, node_id, status, completion) VALUES ($1, $2, 'completed', 1)`,
      [learnerId, uB2.value.id],
    );
    await query(
      `INSERT INTO assessment_attempts
         (user_id, node_id, credential_id, attempt_number, status, score, max_score, percentage, pass_mark, passed, submitted_at, graded_at)
       VALUES ($1, $2, $3, 1, 'passed', 1, 1, 100, 50, true, now(), now())`,
      [learnerId, uB2.value.id, credB],
    );

    // Snapshot the audit count so we can prove failures write nothing.
    const auditBefore = (
      await query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_events WHERE actor_id = $1`, [adminId])
    )[0].n;

    // ---------------------------------------------------------------------
    section("Cross-Credential SERVICE calls (A context, B target) are all rejected:");
    // ---------------------------------------------------------------------
    const nf = (r: { ok: boolean; code?: string }) => !r.ok && r.code === "not_found";

    // 1-3 Section B via A context
    check("1. update Section B from A is rejected", nf(await updateSection(adminId, credA, sB.value.id, { title: "HACKED" })));
    check("2. archive Section B from A is rejected", nf(await archiveStructureNode(adminId, credA, "section", sB.value.id)));
    check("3. move Section B from A is rejected", nf(await moveStructureNode(adminId, credA, "section", sB.value.id, "up")));
    // 4-6 Subsection B via A context
    check("4. update Subsection B from A is rejected", nf(await updateSubsection(adminId, credA, subB.value.id, { title: "HACKED" })));
    check("5. archive Subsection B from A is rejected", nf(await archiveStructureNode(adminId, credA, "subsection", subB.value.id)));
    check("6. move Subsection B from A is rejected", nf(await moveStructureNode(adminId, credA, "subsection", subB.value.id, "up")));
    // 7-9 Unit B via A context
    check("7. update Unit B from A is rejected", nf(await updateUnit(adminId, credA, uB.value.id, { ...READING, title: "HACKED" })));
    check("8. archive Unit B from A is rejected", nf(await archiveStructureNode(adminId, credA, "unit", uB.value.id)));
    check("9. move Unit B from A is rejected", nf(await moveStructureNode(adminId, credA, "unit", uB.value.id, "up")));
    // 8b. delete Unit B (clean, no history) from A is rejected by context, not silently done
    check("8b. delete Unit B (clean) from A is rejected", nf(await deleteStructureNode(adminId, credA, "unit", uB.value.id)));
    // 10-11 create under B's nodes from A context
    check("10. cannot create a Subsection under Section B from A", nf(await createSubsection(adminId, credA, sB.value.id, { title: "X" })));
    check("11. cannot create a Unit under Subsection B from A", nf(await createUnit(adminId, credA, subB.value.id, READING)));
    // 12 reorder for A rejects B's sibling
    check(
      "12a. reorder under Subsection B from A is rejected (parent owned by B)",
      nf(await reorderChildren(adminId, credA, subB.value.id, "unit", [uB.value.id, uB2.value.id])),
    );
    const foreignSibling = await reorderChildren(adminId, credA, subA.value.id, "unit", [uB.value.id]);
    check(
      "12b. reorder of A's Subsection rejects a valid B unit id",
      !foreignSibling.ok && foreignSibling.code === "invalid_input",
    );
    // 13 mismatched parent/target: create Unit under a Section id (wrong level) from A
    check("13. create Unit under Section B (wrong level) from A is rejected", !(await createUnit(adminId, credA, sB.value.id, READING)).ok);
    // 14 wrong-kind id: address Unit A as a Section
    check("14. update where a Unit id is passed as a Section is rejected", nf(await updateSection(adminId, credA, uA.value.id, { title: "X" })));
    // 15 nonexistent well-formed uuid
    check("15. a nonexistent well-formed UUID is safely rejected", nf(await updateSection(adminId, credA, randomUUID(), { title: "X" })));

    // ---------------------------------------------------------------------
    section("");
    section("No side effects from the rejected cross-Credential operations:");
    // ---------------------------------------------------------------------
    // 16 no audit success events
    const auditAfter = (
      await query<{ n: number }>(`SELECT count(*)::int AS n FROM audit_events WHERE actor_id = $1`, [adminId])
    )[0].n;
    check("16. the rejected operations wrote NO audit event", auditAfter === auditBefore);

    // 17 target nodes and order unchanged
    check("17a. Section B title is unchanged", (await titleOf(sB.value.id)) === "B Section");
    check("17b. Subsection B title is unchanged", (await titleOf(subB.value.id)) === "B Subsection");
    check("17c. Unit B title is unchanged", (await titleOf(uB.value.id)) === "B Unit");
    check("17d. Section B is still published (not archived)", (await stateOf(sB.value.id)) === "published");
    check("17e. Unit B still exists (not deleted)", (await titleOf(uB.value.id)) !== null);
    const orderB = await query<{ position: number }>(
      `SELECT cl.position FROM content_links cl JOIN content_nodes cn ON cn.id = cl.child_id
        WHERE cl.parent_id = $1 AND cl.relation = 'contains' ORDER BY cl.position`,
      [subB.value.id],
    );
    check("17f. Subsection B's unit order is intact (1,2)", orderB.map((r) => r.position).join(",") === "1,2");

    // 18-19 progress + attempts unchanged
    const prog = (
      await query<{ n: number }>(`SELECT count(*)::int AS n FROM progress_records WHERE node_id = $1`, [uB2.value.id])
    )[0].n;
    check("18. progress_records for B's history unit are unchanged", prog === 1);
    const att = (
      await query<{ n: number }>(`SELECT count(*)::int AS n FROM assessment_attempts WHERE node_id = $1`, [uB2.value.id])
    )[0].n;
    check("19. assessment_attempts for B's history unit are unchanged", att === 1);

    // ---------------------------------------------------------------------
    section("");
    section("Cross-Credential ACTION-LAYER posts (the real exploit path) are rejected:");
    // ---------------------------------------------------------------------
    // The Codex reproduction was a create action redirecting to `?ok=added`. Prove the
    // action returns an error redirect and writes nothing, for every mutating action.
    function fd(fields: Record<string, string>): FormData {
      const f = new FormData();
      for (const [k, v] of Object.entries(fields)) f.set(k, v);
      return f;
    }
    const notOk = (redirect: string) => !/[?&]ok=/.test(redirect) && /[?&]err=/.test(redirect);

    const actCreate = await performCreateStructureNode(
      fd({ credentialId: credA, nodeType: "subsection", parentId: sB.value.id, title: "ACTION HACK" }),
      spyDeps,
    );
    check("action: create a Subsection under B's Section from A context is refused", notOk(actCreate.redirectTo));
    const leaked = (
      await query<{ n: number }>(`SELECT count(*)::int AS n FROM content_nodes WHERE title = 'ACTION HACK' AND deleted_at IS NULL`)
    )[0].n;
    check("action: nothing was written for the refused create", leaked === 0);

    const actUpdate = await performUpdateStructureNode(
      fd({ credentialId: credA, nodeType: "section", id: sB.value.id, title: "ACTION HACK" }),
      spyDeps,
    );
    check("action: update Section B from A context is refused", notOk(actUpdate.redirectTo));
    check("action: Section B title still unchanged after refused update", (await titleOf(sB.value.id)) === "B Section");

    const actMove = await performMoveStructureNode(
      fd({ credentialId: credA, nodeType: "unit", id: uB.value.id, direction: "up" }),
      spyDeps,
    );
    check("action: move Unit B from A context is refused", notOk(actMove.redirectTo));

    const actArchive = await performArchiveStructureNode(
      fd({ credentialId: credA, nodeType: "unit", id: uB.value.id }),
      spyDeps,
    );
    check("action: archive Unit B from A context is refused", notOk(actArchive.redirectTo));
    check("action: Unit B still published after refused archive", (await stateOf(uB.value.id)) === "published");

    const actDelete = await performDeleteStructureNode(
      fd({ credentialId: credA, nodeType: "unit", id: uB.value.id }),
      spyDeps,
    );
    check("action: delete Unit B from A context is refused", notOk(actDelete.redirectTo));
    check("action: Unit B still exists after refused delete", (await titleOf(uB.value.id)) !== null);

    // ---------------------------------------------------------------------
    section("");
    section("Positive controls — the SAME admin with B's correct context succeeds:");
    // ---------------------------------------------------------------------
    const okUpdate = await updateSection(adminId, credB, sB.value.id, { title: "B Section Renamed" });
    check("service: updating Section B from B's own context succeeds", okUpdate.ok);
    check("service: the rename actually applied", (await titleOf(sB.value.id)) === "B Section Renamed");

    const okAction = await performUpdateStructureNode(
      fd({ credentialId: credB, nodeType: "unit", id: uB.value.id, title: "B Unit Renamed", unitType: "reading", html: "<p>Updated body.</p>" }),
      spyDeps,
    );
    check("action: updating Unit B from B's own context succeeds", /[?&]ok=saved/.test(okAction.redirectTo));
    check("action: the unit rename actually applied", (await titleOf(uB.value.id)) === "B Unit Renamed");

    const okCreate = await performCreateStructureNode(
      fd({ credentialId: credB, nodeType: "subsection", parentId: sB.value.id, title: "B Subsection 2" }),
      spyDeps,
    );
    check("action: creating a Subsection under B's Section from B context succeeds", /[?&]ok=added/.test(okCreate.redirectTo));
    const created = await query<{ id: string }>(
      `SELECT id FROM content_nodes WHERE title = 'B Subsection 2' AND deleted_at IS NULL`,
    );
    if (created[0]) nodeIds.push(created[0].id);
    check("action: the new Subsection exists under B", created.length === 1);
  } finally {
    await query(`DELETE FROM audit_events WHERE actor_id = $1`, [adminId]);
    await query(`DELETE FROM assessment_attempts WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM progress_records WHERE user_id = $1`, [learnerId]);
    await query(`DELETE FROM enrollments WHERE user_id = $1`, [learnerId]);
    await query(
      `DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`,
      [[projectId, ...nodeIds]],
    );
    await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [[projectId, ...nodeIds]]);
    await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[adminId, learnerId]]);
    await closePool();
  }

  summarize("builder-context");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
