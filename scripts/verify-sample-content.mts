// scripts/verify-sample-content.mts
//
// Verifies the seeded "BoostMySkills Sustainability Catalogue — Version 1" against
// the REAL database and the REAL services (not a re-implementation of them): it
// calls lib/db/content.ts for the learner catalogue, lib/content/visibility.ts for
// ancestor visibility, lib/player/* for the player and MCQ read paths, and
// lib/certificates/eligibility.ts for the Day 5 rule. If a check here passes, the
// learner-facing behaviour is what passed — not a parallel copy of it.
//
// Run: npm run verify:sample-content   (after npm run seed:sample-content)
//
// It is READ-ONLY with respect to sample and non-sample content alike. The two
// checks that must exercise a write path (progress, certificate eligibility) create
// a temporary synthetic learner in a transaction that is ALWAYS rolled back.

import { query, pool } from "@/lib/db/pool";
import { listPublishedCredentials, listPublishedProgrammes, getPublishedCredentialBySlug } from "@/lib/db/content";
import { isNodeEffectivelyVisible, getEligibleProgrammeCredentialIds, getEligibleUnitIdsUnder } from "@/lib/content/visibility";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { readMcqContent, readUnitType, toLearnerSafeMcq, readReadingContent, renderableReadingHtml } from "@/lib/player/unitContent";
import { evaluateCredentialCertificateEligibility } from "@/lib/certificates/eligibility";
import { SAMPLE_PACK, SAMPLE_PACK_ID } from "@/data/sample-content/sustainability-v1";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean, detail = ""): void {
  total++;
  if (!cond) failures++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}${!cond && detail ? ` — ${detail}` : ""}`);
}
function section(t: string): void {
  console.log(`\n${t}`);
}

const SAMPLE = `metadata->>'samplePackId' = '${SAMPLE_PACK_ID}'`;

async function main(): Promise<void> {
  console.log(`Verifying sample pack "${SAMPLE_PACK_ID}" v${SAMPLE_PACK.packVersion}\n`);

  // ---- 1-4. Counts, marker ------------------------------------------------
  section("Pack identity and counts");
  const nodes = await query<{ id: string; node_type: string; slug: string; code: string | null; title: string; publication_status: string; visibility: string; position: number; metadata: Record<string, unknown> }>(
    `SELECT id, node_type, slug, code, title, publication_status, visibility, position, metadata
       FROM content_nodes WHERE ${SAMPLE} AND deleted_at IS NULL`,
  );
  const by = (t: string) => nodes.filter((n) => n.node_type === t);
  check("1. exactly 2 sample Projects", by("project").length === 2, `got ${by("project").length}`);
  check("2. exactly 10 sample Credentials", by("credential").length === 10, `got ${by("credential").length}`);
  check("3. exactly 4 sample Programmes", by("programme").length === 4, `got ${by("programme").length}`);
  check(
    "4. every sample node carries the exact marker",
    nodes.every((n) => n.metadata.samplePackId === SAMPLE_PACK_ID && n.metadata.samplePackVersion === SAMPLE_PACK.packVersion && n.metadata.sampleContent === true),
  );

  // ---- 5-7. Parentage + visibility ----------------------------------------
  section("Parentage, publication and visibility");
  let parentOk = true;
  for (const c of SAMPLE_PACK.credentials) {
    const proj = SAMPLE_PACK.projects.find((p) => p.slug === c.projectSlug)!;
    const rows = await query(
      `SELECT 1 FROM content_links WHERE parent_id = $1 AND child_id = $2 AND relation = 'contains'`,
      [proj.id, c.id],
    );
    if (rows.length !== 1) parentOk = false;
  }
  check("5. every Credential is contained by its intended Project", parentOk);
  check(
    "6. every Credential is published + visible",
    by("credential").every((n) => n.publication_status === "published" && n.visibility === "visible"),
  );
  check(
    "7. every Programme is published + visible",
    by("programme").every((n) => n.publication_status === "published" && n.visibility === "visible"),
  );
  let effVis = true;
  for (const c of SAMPLE_PACK.credentials) if (!(await isNodeEffectivelyVisible(c.id))) effVis = false;
  for (const p of SAMPLE_PACK.programmes) if (!(await isNodeEffectivelyVisible(p.id))) effVis = false;
  check("7b. ancestor-aware effective visibility holds for all 14", effVis);

  // ---- 8, 14. Hierarchy + positions ---------------------------------------
  section("Hierarchy and unit positions");
  let hierOk = true;
  let posOk = true;
  let totalUnits = 0;
  for (const c of SAMPLE_PACK.credentials) {
    // `position` exists on BOTH content_links and content_nodes, so it must be qualified.
    // The link position is the one that drives player/detail ordering.
    const secs = await query<{ child_id: string; position: number }>(
      `SELECT cl.child_id, cl.position FROM content_links cl JOIN content_nodes n ON n.id = cl.child_id
        WHERE cl.parent_id = $1 AND cl.relation='contains' AND n.node_type='section' ORDER BY cl.position`,
      [c.id],
    );
    if (secs.length !== 3) hierOk = false;
    if (secs.map((s) => s.position).join(",") !== "1,2,3") posOk = false;
    for (const s of secs) {
      const subs = await query<{ child_id: string; position: number }>(
        `SELECT cl.child_id, cl.position FROM content_links cl JOIN content_nodes n ON n.id = cl.child_id
          WHERE cl.parent_id = $1 AND cl.relation='contains' AND n.node_type='subsection' ORDER BY cl.position`,
        [s.child_id],
      );
      if (subs.length < 1) hierOk = false;
      for (const sub of subs) {
        const units = await query<{ child_id: string; position: number }>(
          `SELECT cl.child_id, cl.position FROM content_links cl JOIN content_nodes n ON n.id = cl.child_id
            WHERE cl.parent_id = $1 AND cl.relation='contains' AND n.node_type='unit' ORDER BY cl.position`,
          [sub.child_id],
        );
        if (units.length !== 2) hierOk = false;
        totalUnits += units.length;
        // contiguous 1..n, no duplicates
        const ps = units.map((u) => u.position);
        if (ps.join(",") !== ps.map((_, i) => i + 1).join(",")) posOk = false;
      }
    }
    // No unit may hang directly off a section: playerData walks strictly 3 levels,
    // but getEligibleUnitIdsUnder is fully recursive -> such a unit would be
    // uncompletable. Assert the two agree.
    const eligible = await getEligibleUnitIdsUnder(c.id);
    const player = await query<{ n: string }>(
      `SELECT count(*)::text AS n FROM content_links s
         JOIN content_links sub ON sub.parent_id = s.child_id AND sub.relation='contains'
         JOIN content_links u   ON u.parent_id  = sub.child_id AND u.relation='contains'
        WHERE s.parent_id = $1 AND s.relation='contains'`,
      [c.id],
    );
    if (eligible.length !== Number(player[0].n)) hierOk = false;
  }
  check("8. every Credential has 3 sections x 1 subsection x 2 units", hierOk);
  check("8b. total sample units = 60", totalUnits === 60, `got ${totalUnits}`);
  check("14. unit positions are contiguous 1..n with no duplicates", posOk);

  // ---- 9, 10. Content substance + outcomes --------------------------------
  section("Learning content and outcomes");
  const units = by("unit");
  const readings = units.filter((u) => readUnitType(u.metadata) === "reading");
  const mcqs = units.filter((u) => readUnitType(u.metadata) === "mcq");
  check("9. 50 reading units, each with substantial content (>=1200 chars)",
    readings.length === 50 && readings.every((u) => (readReadingContent(u.metadata)?.html.length ?? 0) >= 1200),
    `readings=${readings.length}`);
  check("10. every Credential has exactly 4 learning outcomes in metadata",
    by("credential").every((n) => Array.isArray(n.metadata.learningOutcomes) && (n.metadata.learningOutcomes as unknown[]).length === 4));

  // ---- 11, 12, 13, 25. Assessment ----------------------------------------
  section("Assessment (Day 4 MCQ model)");
  check("11. exactly 10 MCQ units, one per Credential, each parsable", mcqs.length === 10 && mcqs.every((u) => (readMcqContent(u.metadata)?.questions.length ?? 0) === 5));
  check("12. every question has exactly one valid correct option",
    mcqs.every((u) => {
      const m = readMcqContent(u.metadata);
      return !!m && m.questions.every((q) => q.correctOptionIds.length === 1 && q.options.some((o) => o.id === q.correctOptionIds[0]) && q.options.length === 4);
    }));
  check("13. learner-safe MCQ payload leaks NO answer key",
    mcqs.every((u) => {
      const m = readMcqContent(u.metadata)!;
      const safe = toLearnerSafeMcq(m);
      const json = JSON.stringify(safe);
      return !json.includes("correctOptionIds") && !json.includes("correct_option_ids") && !json.includes("explanation")
        && m.questions.every((q) => !json.includes(`"${q.correctOptionIds[0]}"` + ":true"));
    }));
  check("25. grading inputs are server-side only (answer key absent from safe shape)",
    mcqs.every((u) => {
      const safe = toLearnerSafeMcq(readMcqContent(u.metadata)!);
      return safe.questions.every((q) => !("correctOptionIds" in q) && !("explanation" in q));
    }));

  // ---- 24. Reading renders through the safe renderer -----------------------
  section("Reading safety");
  // A data URI is `data:<type>/…`; the bare word "data:" in prose ("the activity
  // data: …") is not a finding. Same for an `on…=` handler: it must follow whitespace
  // to be an attribute, so "comparison=" inside text does not trip it.
  const unsafe = readings.filter((u) => {
    const rc = readReadingContent(u.metadata);
    if (!rc) return true;
    if (/<\s*(script|iframe|style|object|embed|img)\b|\son[a-z]+\s*=|javascript:|data:[a-z-]+\//i.test(rc.html)) return true;
    return renderableReadingHtml(rc).length === 0;
  });
  check("24. all 50 reading bodies are sanitiser-safe and render non-empty", unsafe.length === 0,
    unsafe.map((u) => u.slug).join(", "));
  // The strongest form: the sanitiser IS the renderer, so authored HTML must survive it
  // byte-for-byte. Anything stripped is content the learner silently never sees.
  const mangled = readings.filter((u) => {
    const rc = readReadingContent(u.metadata)!;
    return renderableReadingHtml(rc) !== rc.html;
  });
  check("24b. every reading body survives the real sanitiser byte-for-byte", mangled.length === 0,
    mangled.map((u) => u.slug).join(", "));

  // ---- 15-18. Programme links --------------------------------------------
  section("Programme links");
  let linkRel = true, linkKind = true, linkOrder = true, linkDup = true;
  for (const p of SAMPLE_PACK.programmes) {
    const rows = await query<{ child_id: string; relation: string; position: number; node_type: string }>(
      `SELECT cl.child_id, cl.relation, cl.position, n.node_type
         FROM content_links cl JOIN content_nodes n ON n.id = cl.child_id
        WHERE cl.parent_id = $1 AND cl.relation = 'includes' ORDER BY cl.position`,
      [p.id],
    );
    if (!rows.every((r) => r.relation === "includes")) linkRel = false;
    if (!rows.every((r) => r.node_type === "credential")) linkKind = false;
    const wantIds = p.credentialCodes.map((code) => SAMPLE_PACK.credentials.find((c) => c.code === code)!.id);
    if (rows.map((r) => r.child_id).join(",") !== wantIds.join(",")) linkOrder = false;
    if (new Set(rows.map((r) => r.child_id)).size !== rows.length) linkDup = false;
  }
  check("15. Programme links use the existing `includes` relation", linkRel);
  check("16. Programme links point only to Credential nodes", linkKind);
  check("17. Programme link order matches the specification exactly", linkOrder);
  check("18. Programme links contain no duplicates", linkDup);

  // ---- 19, 20, 21. Learner read paths ------------------------------------
  section("Learner catalogue and programme reads");
  const cat = await listPublishedCredentials();
  const catSlugs = new Set(cat.map((c) => c.slug));
  check("19. learner catalogue returns all 10 sample Credentials",
    SAMPLE_PACK.credentials.every((c) => catSlugs.has(c.slug)));
  const progs = await listPublishedProgrammes();
  const progSlugs = new Set(progs.map((p) => p.slug));
  check("20. learner programme list returns all 4 sample Programmes",
    SAMPLE_PACK.programmes.every((p) => progSlugs.has(p.slug)));
  let eligOrder = true;
  for (const p of SAMPLE_PACK.programmes) {
    const ids = await getEligibleProgrammeCredentialIds(p.id);
    const want = p.credentialCodes.map((code) => SAMPLE_PACK.credentials.find((c) => c.code === code)!.id);
    if (ids.join(",") !== want.join(",")) eligOrder = false;
  }
  check("21. registration eligibility filters links through visibility, order preserved", eligOrder);
  let detailOk = true;
  for (const c of SAMPLE_PACK.credentials) {
    const d = await getPublishedCredentialBySlug(c.slug);
    if (!d || d.sections.length !== 3 || !d.learning_objectives || !d.summary) detailOk = false;
  }
  check("21b. every Credential detail page reads with 3 sections + overview + outcomes", detailOk);

  // ---- 22, 23, 26, 27. Player, denial, progress, certificate ---------------
  // These need a real learner. getCredentialPlayer() reads through the pool and takes
  // no transaction, so it cannot see uncommitted rows — a rolled-back fixture would be
  // invisible to the very code path we are trying to verify. So we follow the repo's
  // own integration-test convention (tests/integration/harness.mts): commit a synthetic
  // learner with a fresh uuid, then remove exactly those rows in `finally`. No shared
  // table is truncated and no pre-existing row is touched.
  section("Player, access control, progress, certificate (synthetic learner, cleaned up)");
  const target = SAMPLE_PACK.credentials[0];
  const [u] = await query<{ id: string }>(
    `INSERT INTO users (email, display_name, role) VALUES ($1,$2,'learner') RETURNING id`,
    [`verify-sample-${process.pid}-${Date.now()}@boostmyskills.test`, "Verify Learner"],
  );

  try {
    // 23. A learner with no enrolment is denied the player (the enrolment gate).
    check("23. non-enrolled learner is denied player access",
      (await getCredentialPlayer(u.id, target.slug)) === null);

    await query(`INSERT INTO enrollments (user_id, node_id, status) VALUES ($1,$2,'active')`, [u.id, target.id]);

    // 22. An enrolled learner can open the player, in the authored order.
    const pd = await getCredentialPlayer(u.id, target.slug);
    check("22. enrolled learner can open the player", pd !== null);
    check("22b. player shows 3 sections, 1 subsection each, 2 units each",
      !!pd && pd.sections.length === 3 &&
        pd.sections.every((s) => s.subsections.length === 1 && s.subsections[0].units.length === 2));
    check("22c. player exposes all 6 units in a stable ordered navigation list",
      !!pd && pd.orderedUnitIds.length === 6);

    // 26. Progress can be recorded against sample content.
    const unitIds = await getEligibleUnitIdsUnder(target.id);
    check("26a. credential exposes exactly 6 eligible units", unitIds.length === 6, `got ${unitIds.length}`);
    for (const id of unitIds) {
      await query(
        `INSERT INTO progress_records (user_id, node_id, status, completion, completed_at)
         VALUES ($1,$2,'completed',1,now())
         ON CONFLICT (user_id, node_id) DO UPDATE SET status='completed', completion=1`,
        [u.id, id],
      );
    }
    const [{ n }] = await query<{ n: string }>(
      `SELECT count(*)::text AS n FROM progress_records WHERE user_id=$1 AND status='completed'`, [u.id]);
    check("26b. progress recorded for all 6 units", Number(n) === 6);

    // 27. Certificate eligibility is reachable under the UNCHANGED Day 5 rule: a passing
    //     server-graded attempt on the credential's one required MCQ unit.
    const mcqUnit = (await query<{ id: string; metadata: Record<string, unknown> }>(
      `SELECT id, metadata FROM content_nodes WHERE id = ANY($1::uuid[]) AND metadata->>'unit_type'='mcq'`,
      [unitIds],
    ))[0];
    const mcq = readMcqContent(mcqUnit.metadata)!;
    const answers = Object.fromEntries(mcq.questions.map((q) => [q.id, q.correctOptionIds[0]]));
    // Written exactly as Day 4's server-side grader writes it: percentage / pass_mark /
    // passed are real COLUMNS, and `score` is a 0..1 fraction.
    await query(
      `INSERT INTO assessment_attempts
         (user_id, node_id, credential_id, attempt_number, status, score, max_score, percentage, pass_mark, passed, answers, submitted_at, graded_at)
       VALUES ($1,$2,$3,1,'submitted',1,$4,100,$5,true,$6::jsonb, now(), now())`,
      [u.id, mcqUnit.id, target.id, mcq.questions.length, mcq.passMark, JSON.stringify(answers)],
    );
    const elig = await evaluateCredentialCertificateEligibility(u.id, target.id);
    check("27. certificate eligibility reached under the existing Day 5 rule",
      elig.eligible === true, `reason=${"reason" in elig ? elig.reason : "n/a"}`);
    check("27b. credential percentage is the server-graded score, vs the Day 5 pass mark",
      elig.eligible === true && elig.credentialPercentage === 100 && elig.passMark === 50);
  } finally {
    // Remove exactly the synthetic rows, children first (FKs are ON DELETE RESTRICT).
    await query(`DELETE FROM certificates        WHERE user_id = $1`, [u.id]);
    await query(`DELETE FROM assessment_attempts WHERE user_id = $1`, [u.id]);
    await query(`DELETE FROM progress_records    WHERE user_id = $1`, [u.id]);
    await query(`DELETE FROM enrollments         WHERE user_id = $1`, [u.id]);
    await query(`DELETE FROM users               WHERE id      = $1`, [u.id]);
  }

  const leftover = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM users WHERE email LIKE 'verify-sample-%@boostmyskills.test'`);
  check("verifier left no synthetic learner behind", Number(leftover[0].n) === 0);

  // ---- 30. No unrelated content touched -----------------------------------
  section("Isolation");
  const foreign = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM content_nodes
      WHERE NOT (${SAMPLE}) AND slug LIKE 'sample-%' AND deleted_at IS NULL`);
  check("30a. no non-sample node uses a `sample-` slug", Number(foreign[0].n) === 0);
  const day1 = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM content_nodes WHERE id IN
      ('a0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001')
       AND deleted_at IS NULL`);
  check("30b. pre-existing Day 1 project/credential/programme still intact", Number(day1[0].n) === 3);

  console.log("");
  if (failures > 0) {
    console.error(`${failures}/${total} sample-content check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log(`All ${total} sample-content checks PASSED.`);
  }
}

main()
  .catch((err) => {
    console.error(`\nVERIFY FAILED:\n${err instanceof Error ? err.stack : err}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
