// PDF unit + certificate-eligibility selection (PURE, no DB).
//
// Two features share this suite because they share one risk: both change what the Day 5
// certificate rule counts. The default-true assertions below are the load-bearing ones —
// if `counts_toward_certificate` ever defaults to false, every credential authored before
// the flag existed would silently stop requiring its quizzes.
//
// Run: node --import tsx tests/unit-pdf-eligibility.check.mts

import { validateUnitPayload, validatePdfUnitPayload, validateStoredUnitMetadata } from "@/lib/admin/builder/validators";
import { readMcqContent, readPdfContent, readUnitType, readVideoContent } from "@/lib/player/unitContent";
import { UNIT_TYPES, isUnitType } from "@/lib/content/validators";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

const FILE_ID = "11111111-2222-3333-4444-555555555555";

// ---------------------------------------------------------------------------
console.log("PDF is a first-class unit type:");
{
  check("pdf is in UNIT_TYPES", (UNIT_TYPES as readonly string[]).includes("pdf"));
  check("isUnitType accepts pdf", isUnitType("pdf"));
  check("readUnitType reads a pdf unit", readUnitType({ unit_type: "pdf" }) === "pdf");
  check("an unknown type is still unknown", readUnitType({ unit_type: "scorm" }) === "unknown");
}

// ---------------------------------------------------------------------------
console.log("");
console.log("PDF validation — a file id, never a URL or a storage key:");
{
  const ok = validatePdfUnitPayload({ pdfFileId: FILE_ID, pdfFilename: "notes.pdf", pdfByteSize: 2048 });
  check("a valid file id is accepted", ok.ok === true);

  check("a missing file is rejected", validatePdfUnitPayload({ pdfFileId: "" }).ok === false);
  // The whole point: an admin must not be able to point a learner at another host, and a
  // storage key must not leak into content metadata.
  check(
    "a URL is rejected (not a file id)",
    validatePdfUnitPayload({ pdfFileId: "https://evil.example/x.pdf" }).ok === false,
  );
  check(
    "a storage key is rejected (not a file id)",
    validatePdfUnitPayload({ pdfFileId: "private/reading_pdf/abc-unit.pdf" }).ok === false,
  );
  check("a traversal string is rejected", validatePdfUnitPayload({ pdfFileId: "../../etc/passwd" }).ok === false);
  check("a non-uuid is rejected", validatePdfUnitPayload({ pdfFileId: "not-a-uuid" }).ok === false);
}

// ---------------------------------------------------------------------------
console.log("");
console.log("PDF unit payload -> metadata:");
{
  const built = validateUnitPayload({
    title: "Course handbook",
    unitType: "pdf",
    pdfFileId: FILE_ID,
    pdfFilename: "handbook.pdf",
    pdfByteSize: 4096,
  });
  check("a pdf unit builds metadata", built.ok === true);
  if (built.ok) {
    check("metadata carries unit_type=pdf", built.metadata.unit_type === "pdf");
    check("metadata carries the file id", built.metadata.pdf?.file_id === FILE_ID);
    check("metadata carries the display filename", built.metadata.pdf?.filename === "handbook.pdf");
    check("metadata carries NO url and NO storage key", !JSON.stringify(built.metadata).includes("private/"));
  }

  const noFile = validateUnitPayload({ title: "Handbook", unitType: "pdf" });
  check("a pdf unit with no file is rejected", noFile.ok === false);

  check(
    "readPdfContent round-trips the reference",
    readPdfContent({ pdf: { file_id: FILE_ID, filename: "h.pdf", byte_size: 10 } })?.fileId === FILE_ID,
  );
  check("readPdfContent rejects a pdf with no file id", readPdfContent({ pdf: { filename: "x" } }) === null);

  check(
    "a stored pdf unit re-validates",
    validateStoredUnitMetadata({ unit_type: "pdf", pdf: { file_id: FILE_ID } }).ok === true,
  );
  check(
    "a stored pdf unit with a junk file id fails re-validation",
    validateStoredUnitMetadata({ unit_type: "pdf", pdf: { file_id: "x" } }).ok === false,
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Video / PDF description (optional, plain text):");
{
  const video = {
    title: "Intro",
    unitType: "video" as const,
    youtubeRef: "dQw4w9WgXcQ",
  };

  const withDesc = validateUnitPayload({ ...video, description: "  What this covers.  " });
  check("a video description is stored, trimmed", withDesc.ok && withDesc.metadata.video?.description === "What this covers.");

  const noDesc = validateUnitPayload(video);
  check("an unauthored description is null, not ''", noDesc.ok && noDesc.metadata.video?.description === null);

  const blank = validateUnitPayload({ ...video, description: "   " });
  check("a whitespace-only description is null", blank.ok && blank.metadata.video?.description === null);

  const pdfWith = validateUnitPayload({
    title: "Handbook",
    unitType: "pdf",
    pdfFileId: FILE_ID,
    description: "Read this before the quiz.",
  });
  check("a pdf description is stored", pdfWith.ok && pdfWith.metadata.pdf?.description === "Read this before the quiz.");

  const tooLong = validateUnitPayload({ ...video, description: "x".repeat(2001) });
  check("an over-long description is rejected", tooLong.ok === false);
  check("a 2000-char description is accepted", validateUnitPayload({ ...video, description: "x".repeat(2000) }).ok === true);

  // The description is PLAIN TEXT: it is stored verbatim and the player renders it as a
  // text node, so React escapes it. Nothing here should be interpreted as markup.
  const markup = validateUnitPayload({ ...video, description: "<script>alert(1)</script>" });
  check(
    "markup in a description is stored verbatim (escaped at render, never HTML)",
    markup.ok && markup.metadata.video?.description === "<script>alert(1)</script>",
  );

  check(
    "readVideoContent round-trips the description",
    readVideoContent({ video: { youtube_id: "dQw4w9WgXcQ", description: "note" } })?.description === "note",
  );
  check(
    "a video with no description reads null",
    readVideoContent({ video: { youtube_id: "dQw4w9WgXcQ" } })?.description === null,
  );
  check(
    "readPdfContent round-trips the description",
    readPdfContent({ pdf: { file_id: FILE_ID, description: "note" } })?.description === "note",
  );
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Certificate eligibility selection — DEFAULT TRUE is load-bearing:");
{
  const mcqInput = {
    title: "Quiz",
    unitType: "mcq" as const,
    mcqQuestions: [
      {
        id: "q1",
        prompt: "Pick B",
        options: [
          { id: "o1", text: "A" },
          { id: "o2", text: "B" },
        ],
        correctOptionIds: ["o2"],
      },
    ],
  };

  // Content authored BEFORE this flag existed has no `counts_toward_certificate` key at
  // all. It must still count, or every existing credential's eligibility changes silently.
  check(
    "metadata written with no flag reads as counting",
    readMcqContent({ mcq: { questions: [{ id: "q1", prompt: "p", options: [{ id: "o1", text: "A" }], correct_option_ids: ["o1"] }] } })
      ?.countsTowardCertificate === true,
  );

  const unspecified = validateUnitPayload(mcqInput);
  check(
    "an author who says nothing gets counts_toward_certificate = true",
    unspecified.ok && unspecified.metadata.mcq?.counts_toward_certificate === true,
  );

  const on = validateUnitPayload({ ...mcqInput, countsTowardCertificate: true });
  check("ticked -> true", on.ok && on.metadata.mcq?.counts_toward_certificate === true);

  const off = validateUnitPayload({ ...mcqInput, countsTowardCertificate: false });
  check("unticked -> false", off.ok && off.metadata.mcq?.counts_toward_certificate === false);

  check(
    "an explicit false reads back as practice-only",
    readMcqContent({
      mcq: {
        counts_toward_certificate: false,
        questions: [{ id: "q1", prompt: "p", options: [{ id: "o1", text: "A" }], correct_option_ids: ["o1"] }],
      },
    })?.countsTowardCertificate === false,
  );

  // Only an explicit `false` opts out — a stray/garbage value must not silently drop a
  // quiz out of the certificate requirement.
  for (const junk of [null, 0, "", "false", "no", undefined]) {
    check(
      `a non-false value (${JSON.stringify(junk)}) still counts`,
      readMcqContent({
        mcq: {
          counts_toward_certificate: junk,
          questions: [{ id: "q1", prompt: "p", options: [{ id: "o1", text: "A" }], correct_option_ids: ["o1"] }],
        },
      })?.countsTowardCertificate === true,
    );
  }

  // Turning a quiz off must not weaken how it is graded when a learner does take it.
  check(
    "a practice-only quiz still validates its answer key",
    validateUnitPayload({
      ...mcqInput,
      countsTowardCertificate: false,
      mcqQuestions: [{ id: "q1", prompt: "p", options: [{ id: "o1", text: "A" }, { id: "o2", text: "B" }], correctOptionIds: [] }],
    }).ok === false,
  );
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} unit-pdf-eligibility check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} unit-pdf-eligibility checks PASSED.`);
