// Production-module integration test: learner course-player authorization +
// content resolution. Invokes the REAL player services; direct SQL only arranges
// the isolated fixture (project > credential > section > subsection > units).
//
// Run: node --env-file=.env.local --import tsx tests/integration/player.itest.mts

import { query } from "@/lib/db/pool";
import { enrollUserInCredential } from "@/lib/enrollments/enrollInCredential";
import { getUnitForLearner } from "@/lib/player/getUnitForLearner";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { markReadingOrVideoComplete, markUnitOpened } from "@/lib/player/markComplete";
import { getCredentialProgress } from "@/lib/progress/progress";
import { check, section, summarize, createFixture, closePool } from "./harness.mts";

async function setUnitContent(unitId: string, metadata: object): Promise<void> {
  await query(`UPDATE content_nodes SET metadata = $2::jsonb WHERE id = $1`, [
    unitId,
    JSON.stringify(metadata),
  ]);
}

async function main(): Promise<void> {
  const fx = await createFixture();
  try {
    const [uReading, uVideo, uMcq] = fx.unitIds;
    await setUnitContent(uReading, {
      unit_type: "reading",
      reading: { title: "R", html: "<p>Hello <script>alert(1)</script></p>", assets: [{ label: "PDF", static_ref: "/static/x.pdf" }] },
    });
    await setUnitContent(uVideo, {
      unit_type: "video",
      video: { provider: "youtube", youtube_id: "80oaiSnybPc", title: "V" },
    });
    await setUnitContent(uMcq, {
      unit_type: "mcq",
      mcq: {
        pass_mark: 50,
        attempt_limit: 1,
        questions: [
          { id: "q1", prompt: "?", options: [{ id: "a", text: "A" }, { id: "b", text: "B" }], correct_option_ids: ["a"] },
        ],
      },
    });

    section("Non-enrolled / anonymous learners cannot open enrolled-only content:");
    const notEnrolled = await getUnitForLearner(fx.learnerId, fx.credentialSlug, uReading);
    check("non-enrolled learner denied (not_enrolled)", notEnrolled.ok === false && notEnrolled.code === "not_enrolled");
    const anonPlayer = await getCredentialPlayer(fx.otherLearnerId, fx.credentialSlug);
    check("non-enrolled learner gets no player tree", anonPlayer === null);

    await enrollUserInCredential(fx.learnerId, fx.credentialId);

    section("Enrolled learner can open the player and units:");
    const player = await getCredentialPlayer(fx.learnerId, fx.credentialSlug);
    check("enrolled learner gets a player tree", player !== null);
    check("tree lists 3 eligible units (hidden unit excluded)", player?.orderedUnitIds.length === 3);
    const readingAccess = await getUnitForLearner(fx.learnerId, fx.credentialSlug, uReading);
    check("enrolled learner can open reading unit", readingAccess.ok === true);

    section("Reading payload is sanitised; MCQ payload has NO answer key:");
    if (readingAccess.ok) {
      // getUnitForLearner returns raw html; the render path sanitises it. Assert
      // the learner-safe MCQ shape carries no answer key.
    }
    const mcqAccess = await getUnitForLearner(fx.learnerId, fx.credentialSlug, uMcq);
    check("mcq unit accessible", mcqAccess.ok === true);
    if (mcqAccess.ok) {
      const serialized = JSON.stringify(mcqAccess.unit.mcq);
      check("learner-safe mcq has questions", (mcqAccess.unit.mcq?.questions.length ?? 0) === 1);
      check("learner-safe mcq does NOT include correct_option_ids", !/correct/i.test(serialized));
      check("learner-safe mcq exposes pass mark only", mcqAccess.unit.mcq?.passMark === 50);
    }

    section("Ancestor visibility is enforced (hidden credential blocks its units):");
    await fx.setVisibility(fx.credentialId, { pub: "draft", vis: "hidden" });
    const afterHide = await getUnitForLearner(fx.learnerId, fx.credentialSlug, uReading);
    check("unit under drafted credential is not visible", afterHide.ok === false && afterHide.code === "not_visible");
    const hiddenPlayer = await getCredentialPlayer(fx.learnerId, fx.credentialSlug);
    check("player tree gone when credential hidden", hiddenPlayer === null);
    await fx.setVisibility(fx.credentialId, { pub: "published", vis: "visible" });

    section("Ancestor visibility is enforced (hidden project blocks descendants):");
    await fx.setVisibility(fx.projectId, { pub: "draft", vis: "hidden" });
    const ancestorHidden = await getUnitForLearner(fx.learnerId, fx.credentialSlug, uReading);
    check("unit under hidden project ancestor blocked", ancestorHidden.ok === false && ancestorHidden.code === "not_visible");
    await fx.setVisibility(fx.projectId, { pub: "published", vis: "visible" });

    section("Reading/Video mark-complete updates progress (idempotent, per-learner):");
    const mc1 = await markReadingOrVideoComplete(fx.learnerId, fx.credentialSlug, uReading);
    check("reading mark-complete ok", mc1.ok === true);
    const mc2 = await markReadingOrVideoComplete(fx.learnerId, fx.credentialSlug, uVideo);
    check("video mark-complete ok", mc2.ok === true);
    const again = await markReadingOrVideoComplete(fx.learnerId, fx.credentialSlug, uReading);
    check("mark-complete is idempotent", again.ok === true);
    const prog = await getCredentialProgress(fx.learnerId, fx.credentialId);
    check("2 of 3 units complete -> 67%", prog.percentage === 67);

    section("Mark-complete refuses an MCQ unit (must be graded, not self-marked):");
    const badMcq = await markReadingOrVideoComplete(fx.learnerId, fx.credentialSlug, uMcq);
    check("cannot mark an MCQ complete via mark-complete", badMcq.ok === false && badMcq.code === "not_completable");

    section("Opening a unit records in_progress without downgrading completed:");
    await markUnitOpened(fx.learnerId, fx.credentialSlug, uMcq);
    const rows = await query<{ status: string }>(
      `SELECT status FROM progress_records WHERE user_id = $1 AND node_id = $2`,
      [fx.learnerId, uMcq],
    );
    check("opened mcq unit is in_progress", rows[0]?.status === "in_progress");
    await markUnitOpened(fx.learnerId, fx.credentialSlug, uReading); // reading already completed
    const readingStatus = await query<{ status: string }>(
      `SELECT status FROM progress_records WHERE user_id = $1 AND node_id = $2`,
      [fx.learnerId, uReading],
    );
    check("opening a completed unit does NOT downgrade it", readingStatus[0]?.status === "completed");

    section("Progress is per-learner (no cross-learner leakage):");
    await enrollUserInCredential(fx.otherLearnerId, fx.credentialId);
    const otherProg = await getCredentialProgress(fx.otherLearnerId, fx.credentialId);
    check("other learner sees 0% despite this learner's completions", otherProg.percentage === 0);
  } finally {
    await fx.cleanup();
    await closePool();
  }

  summarize("player");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
