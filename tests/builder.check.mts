// Day 7 — pure builder validator checks. No database.
//
// Run under tsx (like tests/sample-content.check.mts) so the `@/` alias resolves, which
// lets the validators import the REAL Day 3/4 authorities they delegate to
// (validateHierarchyEdge, extractYouTubeId, sanitizeReadingHtml) instead of restating
// their rules. That reuse is the point, so the test exercises it end to end.

import {
  isValidAttemptLimit,
  isValidPassMark,
  parseMcqQuestions,
  readCertificationRule,
  validateCertificationRule,
  validateContentNodeKind,
  validateMcqUnitPayload,
  validateParentChildPair,
  validateReadingUnitPayload,
  validateStoredUnitMetadata,
  validateUnitPayload,
  validateVideoUnitPayload,
} from "@/lib/admin/builder/validators";
import { readMcqContent, toLearnerSafeMcq } from "@/lib/player/unitContent";
import type { McqQuestionInput } from "@/lib/admin/builder/types";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}
function section(title: string): void {
  console.log(title);
}

/** A valid single-select question, the shape the Day 4 grader requires. */
function goodQuestion(id = "q1"): McqQuestionInput {
  return {
    id,
    prompt: "Which gas is the main driver of anthropogenic warming?",
    options: [
      { id: "o1", text: "Nitrogen" },
      { id: "o2", text: "Carbon dioxide" },
      { id: "o3", text: "Argon" },
    ],
    correctOptionIds: ["o2"],
  };
}

// ---------------------------------------------------------------------------
section("Node kinds:");
// ---------------------------------------------------------------------------
check("'section' is a structure kind", validateContentNodeKind("section"));
check("'subsection' is a structure kind", validateContentNodeKind("subsection"));
check("'unit' is a structure kind", validateContentNodeKind("unit"));
check("'credential' is NOT a structure kind", !validateContentNodeKind("credential"));
check("'programme' is NOT a structure kind", !validateContentNodeKind("programme"));
check("junk is NOT a structure kind", !validateContentNodeKind("../etc/passwd"));

// ---------------------------------------------------------------------------
section("");
section("Hierarchy — the allowed authored pairs:");
// ---------------------------------------------------------------------------
check("credential -> section is allowed", validateParentChildPair("credential", "section").ok);
check("section -> subsection is allowed", validateParentChildPair("section", "subsection").ok);
check("subsection -> unit is allowed", validateParentChildPair("subsection", "unit").ok);

section("Hierarchy — every pair the brief requires rejecting:");
check("project -> unit is REJECTED", !validateParentChildPair("project", "unit").ok);
check("programme -> section is REJECTED", !validateParentChildPair("programme", "section").ok);
check("programme -> subsection is REJECTED", !validateParentChildPair("programme", "subsection").ok);
check("programme -> unit is REJECTED", !validateParentChildPair("programme", "unit").ok);
check("section -> section is REJECTED", !validateParentChildPair("section", "section").ok);
check("subsection -> credential is REJECTED", !validateParentChildPair("subsection", "credential").ok);
check("unit -> unit is REJECTED", !validateParentChildPair("unit", "unit").ok);
check("unit -> section is REJECTED", !validateParentChildPair("unit", "section").ok);
check("unit -> anything is REJECTED", !validateParentChildPair("unit", "subsection").ok);
check("credential -> unit (skipping levels) is REJECTED", !validateParentChildPair("credential", "unit").ok);
check("credential -> subsection (skipping a level) is REJECTED", !validateParentChildPair("credential", "subsection").ok);
check("unknown parent type is REJECTED", !validateParentChildPair("banana", "unit").ok);

// ---------------------------------------------------------------------------
section("");
section("Video units:");
// ---------------------------------------------------------------------------
const bareId = validateVideoUnitPayload({ youtubeRef: "80oaiSnybPc" });
check("a bare 11-char video ID is accepted", bareId.ok && bareId.youtubeId === "80oaiSnybPc");

const watchUrl = validateVideoUnitPayload({
  youtubeRef: "https://www.youtube.com/watch?v=80oaiSnybPc",
});
check(
  "a /watch?v= URL is accepted and NORMALISED to the bare id",
  watchUrl.ok && watchUrl.youtubeId === "80oaiSnybPc",
);
const shortUrl = validateVideoUnitPayload({ youtubeRef: "https://youtu.be/80oaiSnybPc" });
check("a youtu.be URL normalises to the same id", shortUrl.ok && shortUrl.youtubeId === "80oaiSnybPc");

check(
  "raw iframe embed HTML is REJECTED",
  !validateVideoUnitPayload({
    youtubeRef: '<iframe src="https://www.youtube.com/embed/80oaiSnybPc"></iframe>',
  }).ok,
);
check(
  "a javascript: URL is REJECTED",
  !validateVideoUnitPayload({ youtubeRef: "javascript:alert(1)" }).ok,
);
check(
  "a data: URL is REJECTED",
  !validateVideoUnitPayload({ youtubeRef: "data:text/html,<script>alert(1)</script>" }).ok,
);
check(
  "a non-YouTube host is REJECTED",
  !validateVideoUnitPayload({ youtubeRef: "https://vimeo.com/12345678" }).ok,
);
check(
  "a look-alike host (youtube.com.evil.example) is REJECTED",
  !validateVideoUnitPayload({ youtubeRef: "https://youtube.com.evil.example/watch?v=80oaiSnybPc" }).ok,
);
check("an empty video ref is REJECTED", !validateVideoUnitPayload({ youtubeRef: "" }).ok);

// ---------------------------------------------------------------------------
section("");
section("Reading units:");
// ---------------------------------------------------------------------------
const safeReading = validateReadingUnitPayload({
  html: "<h2>Why cities decarbonise</h2><p>Cities emit <strong>most</strong> CO2.</p><ul><li>One</li></ul>",
});
check("safe formatting HTML is accepted", safeReading.ok);

check(
  "a <script> payload is REJECTED",
  !validateReadingUnitPayload({ html: "<p>Hi</p><script>alert(1)</script>" }).ok,
);
check(
  "an <iframe> is REJECTED",
  !validateReadingUnitPayload({ html: '<iframe src="https://evil.example"></iframe>' }).ok,
);
check(
  "an <object> embed is REJECTED",
  !validateReadingUnitPayload({ html: '<object data="x.swf"></object>' }).ok,
);
check(
  "an onerror= event handler is REJECTED",
  !validateReadingUnitPayload({ html: '<img src="x.png" onerror="alert(1)">' }).ok,
);
check(
  "an onclick= event handler is REJECTED",
  !validateReadingUnitPayload({ html: '<p onclick="alert(1)">Hi</p>' }).ok,
);
check(
  "a javascript: href is REJECTED",
  !validateReadingUnitPayload({ html: '<a href="javascript:alert(1)">x</a>' }).ok,
);
check(
  "a data: href is REJECTED",
  !validateReadingUnitPayload({ html: '<a href="data:text/html,<b>x</b>">x</a>' }).ok,
);
check(
  "a <form> is REJECTED (no credential-harvesting markup)",
  !validateReadingUnitPayload({ html: '<form action="https://evil.example"><input name="pw"></form>' }).ok,
);
check("empty reading content is REJECTED", !validateReadingUnitPayload({ html: "" }).ok);
check(
  "markup that would render empty after sanitising is REJECTED",
  !validateReadingUnitPayload({ html: "<div><span></span></div>" }).ok,
);
check(
  "a safe https link IS accepted",
  validateReadingUnitPayload({ html: '<p><a href="https://example.org">Source</a></p>' }).ok,
);
check(
  "a relative link IS accepted",
  validateReadingUnitPayload({ html: '<p><a href="/courses">Catalogue</a></p>' }).ok,
);

// ---------------------------------------------------------------------------
section("");
section("MCQ units:");
// ---------------------------------------------------------------------------
const goodMcq = validateMcqUnitPayload({
  mcqQuestions: [goodQuestion()],
  passMark: 50,
  attemptLimit: 1,
});
check("a well-formed single-select question is accepted", goodMcq.ok);

check(
  "zero questions is REJECTED",
  !validateMcqUnitPayload({ mcqQuestions: [], passMark: 50, attemptLimit: 1 }).ok,
);
check(
  "a question with only ONE option is REJECTED",
  !validateMcqUnitPayload({
    mcqQuestions: [{ ...goodQuestion(), options: [{ id: "o1", text: "Only" }], correctOptionIds: ["o1"] }],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);
check(
  "a correct answer that matches NO option is REJECTED",
  !validateMcqUnitPayload({
    mcqQuestions: [{ ...goodQuestion(), correctOptionIds: ["o99"] }],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);
check(
  "NO correct answer is REJECTED (the grader would mark it wrong for everyone)",
  !validateMcqUnitPayload({
    mcqQuestions: [{ ...goodQuestion(), correctOptionIds: [] }],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);
check(
  "TWO correct answers are REJECTED (the grader is single-select)",
  !validateMcqUnitPayload({
    mcqQuestions: [{ ...goodQuestion(), correctOptionIds: ["o1", "o2"] }],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);
check(
  "duplicate option ids are REJECTED",
  !validateMcqUnitPayload({
    mcqQuestions: [
      {
        ...goodQuestion(),
        options: [
          { id: "o1", text: "A" },
          { id: "o1", text: "B" },
        ],
        correctOptionIds: ["o1"],
      },
    ],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);
check(
  "duplicate question ids are REJECTED",
  !validateMcqUnitPayload({
    mcqQuestions: [goodQuestion("q1"), goodQuestion("q1")],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);
check(
  "an empty question id is REJECTED (readMcqContent would silently DROP it)",
  !validateMcqUnitPayload({
    mcqQuestions: [{ ...goodQuestion(), id: "" }],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);
check(
  "an empty prompt is REJECTED",
  !validateMcqUnitPayload({
    mcqQuestions: [{ ...goodQuestion(), prompt: "" }],
    passMark: 50,
    attemptLimit: 1,
  }).ok,
);

section("MCQ pass mark and attempt limit:");
check("pass mark 0 is valid", isValidPassMark(0));
check("pass mark 100 is valid", isValidPassMark(100));
check("pass mark 50 is valid", isValidPassMark(50));
check("pass mark -1 is INVALID", !isValidPassMark(-1));
check("pass mark 101 is INVALID", !isValidPassMark(101));
check("pass mark 'abc' is INVALID", !isValidPassMark("abc"));
check("pass mark NaN is INVALID", !isValidPassMark(NaN));
check(
  "an out-of-range pass mark REJECTS the whole payload",
  !validateMcqUnitPayload({ mcqQuestions: [goodQuestion()], passMark: 101, attemptLimit: 1 }).ok,
);
check("attempt limit 1 is valid", isValidAttemptLimit(1));
check("attempt limit 3 is valid", isValidAttemptLimit(3));
check("attempt limit 0 is INVALID", !isValidAttemptLimit(0));
check("attempt limit -1 is INVALID", !isValidAttemptLimit(-1));
check("attempt limit 1.5 is INVALID", !isValidAttemptLimit(1.5));
check(
  "an invalid attempt limit REJECTS the whole payload",
  !validateMcqUnitPayload({ mcqQuestions: [goodQuestion()], passMark: 50, attemptLimit: 0 }).ok,
);

// ---------------------------------------------------------------------------
section("");
section("Unit payload -> stored metadata (the Day 4 player's exact shape):");
// ---------------------------------------------------------------------------
const videoUnit = validateUnitPayload({
  title: "Intro video",
  unitType: "video",
  youtubeRef: "https://www.youtube.com/watch?v=80oaiSnybPc",
});
check(
  "a video unit stores unit_type + video.youtube_id (normalised)",
  videoUnit.ok &&
    videoUnit.metadata.unit_type === "video" &&
    videoUnit.metadata.video?.youtube_id === "80oaiSnybPc" &&
    videoUnit.metadata.video?.provider === "youtube",
);

const readingUnit = validateUnitPayload({
  title: "Intro reading",
  unitType: "reading",
  html: "<h2>Hello</h2><p>Body</p>",
});
check(
  "a reading unit stores unit_type + reading.html",
  readingUnit.ok &&
    readingUnit.metadata.unit_type === "reading" &&
    readingUnit.metadata.reading?.html === "<h2>Hello</h2><p>Body</p>",
);
check(
  "a reading unit stores NO asset references (no private storage paths)",
  readingUnit.ok && (readingUnit.metadata.reading?.assets ?? []).length === 0,
);

const mcqUnit = validateUnitPayload({
  title: "Quiz",
  unitType: "mcq",
  mcqQuestions: [goodQuestion()],
  passMark: 60,
  attemptLimit: 2,
});
check(
  "an mcq unit stores snake_case pass_mark / attempt_limit / correct_option_ids",
  mcqUnit.ok &&
    mcqUnit.metadata.mcq?.pass_mark === 60 &&
    mcqUnit.metadata.mcq?.attempt_limit === 2 &&
    mcqUnit.metadata.mcq?.questions[0].correct_option_ids[0] === "o2",
);

// The payload the builder writes must round-trip through the PLAYER's own parser.
const parsedBack = readMcqContent(mcqUnit.ok ? mcqUnit.metadata : {});
check(
  "the player's readMcqContent parses the builder's payload (no dropped questions)",
  parsedBack !== null && parsedBack.questions.length === 1 && parsedBack.passMark === 60,
);
check(
  "the player's grader sees exactly one correct option",
  parsedBack !== null && parsedBack.questions[0].correctOptionIds.length === 1,
);

section("Answer-key protection:");
const safe = parsedBack ? toLearnerSafeMcq(parsedBack) : null;
const safeJson = JSON.stringify(safe);
check("the learner-safe payload contains no 'correct' key", !/correct/i.test(safeJson));
check("the learner-safe payload contains no answer-key option id leak", !/correctOptionIds/.test(safeJson));
check(
  "the learner-safe payload still carries the questions and options",
  safe !== null && safe.questions.length === 1 && safe.questions[0].options.length === 3,
);
check(
  "an unknown unit type is REJECTED",
  !validateUnitPayload({ title: "x", unitType: "sco" as never }).ok,
);
check("a unit with no title is REJECTED", !validateUnitPayload({ title: "", unitType: "reading", html: "<p>x</p>" }).ok);

// ---------------------------------------------------------------------------
section("");
section("Re-validating what is already STORED (the publish-readiness gate):");
// ---------------------------------------------------------------------------
check(
  "a stored valid mcq re-validates",
  validateStoredUnitMetadata(mcqUnit.ok ? mcqUnit.metadata : {}).ok,
);
check(
  "a stored mcq with a two-answer key FAILS re-validation",
  !validateStoredUnitMetadata({
    unit_type: "mcq",
    mcq: {
      pass_mark: 50,
      attempt_limit: 1,
      questions: [
        {
          id: "q1",
          prompt: "p",
          options: [
            { id: "o1", text: "a" },
            { id: "o2", text: "b" },
          ],
          correct_option_ids: ["o1", "o2"],
        },
      ],
    },
  }).ok,
);
check(
  "a stored video with a junk reference FAILS re-validation",
  // NB: not "not-a-video" — that is exactly 11 chars of [A-Za-z0-9_-] and is therefore a
  // legitimately SHAPED video id. Use something that cannot parse as one.
  !validateStoredUnitMetadata({ unit_type: "video", video: { youtube_id: "https://evil.example/x" } }).ok,
);
check(
  "a stored video whose reference is an iframe FAILS re-validation",
  !validateStoredUnitMetadata({
    unit_type: "video",
    video: { youtube_id: '<iframe src="https://evil.example"></iframe>' },
  }).ok,
);
check(
  "a stored reading with a script FAILS re-validation",
  !validateStoredUnitMetadata({ unit_type: "reading", reading: { html: "<script>x</script>" } }).ok,
);
check("a stored unit with NO type FAILS re-validation", !validateStoredUnitMetadata({}).ok);
check(
  "a stored unit with an unsupported type FAILS re-validation",
  !validateStoredUnitMetadata({ unit_type: "scorm" }).ok,
);

// ---------------------------------------------------------------------------
section("");
section("Certification rule:");
// ---------------------------------------------------------------------------
check("pass_score with 70 is valid", validateCertificationRule({ ruleType: "pass_score", passMark: 70 }).ok);
check("pass_score with 0 is valid", validateCertificationRule({ ruleType: "pass_score", passMark: 0 }).ok);
check("pass_score with 100 is valid", validateCertificationRule({ ruleType: "pass_score", passMark: 100 }).ok);
check(
  "a threshold of 101 is REJECTED",
  !validateCertificationRule({ ruleType: "pass_score", passMark: 101 }).ok,
);
check(
  "a negative threshold is REJECTED",
  !validateCertificationRule({ ruleType: "pass_score", passMark: -5 }).ok,
);
check(
  "a non-numeric threshold is REJECTED",
  !validateCertificationRule({ ruleType: "pass_score", passMark: "high" as never }).ok,
);
check(
  "an unsupported rule type is REJECTED",
  !validateCertificationRule({ ruleType: "completion", passMark: 50 }).ok,
);

const stored = validateCertificationRule({ ruleType: "pass_score", passMark: 70 });
check(
  "the stored rule uses the EXACT field Day 5 reads (certificate.pass_mark)",
  stored.ok && stored.rule.pass_mark === 70 && stored.rule.rule_type === "pass_score",
);

section("Reading the effective rule (same precedence as resolveCredentialPassMark):");
check(
  "metadata.certificate.pass_mark wins",
  readCertificationRule({ certificate: { pass_mark: 80 }, pass_mark: 30 }).passMark === 80,
);
check(
  "metadata.pass_mark is the fallback",
  readCertificationRule({ pass_mark: 30 }).passMark === 30,
);
check("absent rule resolves to the default 50", readCertificationRule({}).passMark === 50);
check("absent rule reports configured=false", readCertificationRule({}).configured === false);
check(
  "a configured rule reports configured=true",
  readCertificationRule({ certificate: { pass_mark: 80 } }).configured === true,
);
check(
  "an out-of-range stored value falls back to the default",
  readCertificationRule({ certificate: { pass_mark: 900 } }).passMark === 50,
);

// ---------------------------------------------------------------------------
section("");
section("MCQ form parsing (stable ids, no client-trusted grading fields):");
// ---------------------------------------------------------------------------
const fd = new FormData();
fd.set("q1_id", "q1");
fd.set("q1_prompt", "Which is a greenhouse gas?");
fd.set("q1_opt1_id", "o1");
fd.set("q1_opt1", "Nitrogen");
fd.set("q1_opt2_id", "o2");
fd.set("q1_opt2", "Carbon dioxide");
fd.set("q1_correct", "o2");
// A malicious client adding grading fields: they must be ignored entirely.
fd.set("score", "100");
fd.set("passed", "true");
fd.set("percentage", "100");
fd.set("correct_option_ids", "o1");

const parsedForm = parseMcqQuestions(fd);
check("one question is parsed", parsedForm.length === 1);
check("the existing question id is preserved (stable ids)", parsedForm[0].id === "q1");
check("the existing option ids are preserved", parsedForm[0].options.map((o) => o.id).join(",") === "o1,o2");
check("exactly one correct id is collected", parsedForm[0].correctOptionIds.length === 1);
check("the correct id is the one chosen by the author", parsedForm[0].correctOptionIds[0] === "o2");
check(
  "client-supplied score/passed/percentage fields are IGNORED by the parser",
  !JSON.stringify(parsedForm).includes("100") && !JSON.stringify(parsedForm).includes("passed"),
);

const blank = new FormData();
blank.set("q1_prompt", "");
check("an empty question slot is skipped, not turned into a junk question", parseMcqQuestions(blank).length === 0);

const newQ = new FormData();
newQ.set("q1_prompt", "New question");
newQ.set("q1_opt1", "A");
newQ.set("q1_opt2", "B");
newQ.set("q1_correct", "o1");
const parsedNew = parseMcqQuestions(newQ);
check(
  "a brand-new question gets deterministic ids (q1 / o1, o2)",
  parsedNew[0].id === "q1" && parsedNew[0].options.map((o) => o.id).join(",") === "o1,o2",
);

// ---------------------------------------------------------------------------
console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} builder check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} builder checks PASSED.`);
