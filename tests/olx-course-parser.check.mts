// Day 8 — OLX course parser + mapper tests (PURE, no DB).
//
// Asserts the supported-subset mapping: structure, ordering, reading sanitisation,
// video, single-select MCQ, unsupported placeholders, and /static + PDF detection.
//
// Run: node --import tsx tests/olx-course-parser.check.mts

import { validateArchiveBytes } from "@/lib/olx/import/archiveSafety";
import { parseOlxToPlan } from "@/lib/olx/import/courseParser";
import { validateUnitPayload } from "@/lib/admin/builder/validators";
import { buildTarGz, minimalOlxSpecs } from "@/tests/helpers/targz.mts";
import type { OlxImportPlan } from "@/lib/olx/import/types";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

function planFor(specs = minimalOlxSpecs()): OlxImportPlan {
  const v = validateArchiveBytes(buildTarGz(specs), "x.tar.gz", "");
  if (!v.ok) throw new Error("fixture failed validation: " + v.code);
  const p = parseOlxToPlan(v.entries);
  if (!p.ok) throw new Error("fixture failed parse: " + p.code);
  return p.plan;
}

console.log("Course metadata + structure mapping:");
{
  const p = planFor();
  check("course id parsed", p.courseId === "MCTEST01");
  check("course org parsed", p.courseOrg === "TESTORG");
  check("course run parsed", p.courseRunUrlName === "2026_T1");
  check("course title parsed", p.courseTitle === "Test Micro Credential");
  check("1 section (chapter)", p.counts.sections === 1);
  check("1 subsection (sequential)", p.counts.subsections === 1);
  check("section title from display_name", p.sections[0].title === "Chapter One");
  check("subsection title from display_name", p.sections[0].subsections[0].title === "Subsection One");
}

console.log("Unit mapping + ordering:");
{
  const p = planFor();
  const units = p.sections[0].subsections[0].units;
  check("4 units total", units.length === 4);
  check("counts: 1 reading", p.counts.readingUnits === 1);
  check("counts: 1 video", p.counts.videoUnits === 1);
  check("counts: 1 mcq", p.counts.mcqUnits === 1);
  check("counts: 1 unsupported", p.counts.unsupportedUnits === 1);
  // v1 order = html, video, discussion; then v2 = problem.
  check("order[0] reading", units[0].kind === "reading");
  check("order[1] video", units[1].kind === "video");
  check("order[2] unsupported (discussion)", units[2].kind === "unsupported");
  check("order[3] mcq", units[3].kind === "mcq");
}

console.log("Reading: sanitised + /static + PDF detection:");
{
  const p = planFor();
  const reading = p.sections[0].subsections[0].units[0];
  check("reading unitType is reading", reading.unitInput.unitType === "reading");
  check("reading payload validates", validateUnitPayload(reading.unitInput).ok);
  check("reading keeps safe heading", /Welcome/.test(reading.unitInput.html ?? ""));
  check("static reference detected", p.staticReferences.includes("/static/handbook.pdf"));
  check("pdf reference detected", p.pdfReferences.includes("/static/handbook.pdf"));
  check("reading warns about unresolved asset", reading.warnings.some((w) => /static/.test(w)));
}

console.log("Video mapping (YouTube):");
{
  const p = planFor();
  const video = p.sections[0].subsections[0].units[1];
  check("video unitType is video", video.unitInput.unitType === "video");
  check("youtube id extracted", video.unitInput.youtubeRef === "80oaiSnybPc");
  check("video payload validates", validateUnitPayload(video.unitInput).ok);
}

console.log("MCQ mapping (single-select) — answer key stays server-side in payload:");
{
  const p = planFor();
  const mcq = p.sections[0].subsections[0].units[3];
  check("mcq unitType is mcq", mcq.unitInput.unitType === "mcq");
  const q = mcq.unitInput.mcqQuestions?.[0];
  check("one question", !!q);
  check("two options", q?.options.length === 2);
  check("prompt from <label>", /anthropogenic/.test(q?.prompt ?? ""));
  check("exactly one correct option", q?.correctOptionIds.length === 1);
  // "Carbon dioxide" is the correct choice (second option -> o2).
  check("correct option is Carbon dioxide (o2)", q?.correctOptionIds[0] === "o2");
  check("mcq payload validates", validateUnitPayload(mcq.unitInput).ok);
}

console.log("XML entities decode exactly once in visible text:");
{
  const specs = minimalOlxSpecs();
  specs[1] = {
    name: specs[1].name,
    data: `<course display_name="A &amp; B"><chapter url_name="ch1"/></course>`,
  };
  specs[2] = {
    name: specs[2].name,
    data: `<chapter display_name="Chapter &amp; One"><sequential url_name="seq1"/></chapter>`,
  };
  specs[3] = {
    name: specs[3].name,
    data: `<sequential display_name="Subsection &lt;One&gt;"><vertical url_name="v1"/><vertical url_name="v2"/></sequential>`,
  };
  const idx = specs.findIndex((s) => s.name.endsWith("/problem/p1.xml"));
  specs[idx] = {
    name: specs[idx].name,
    data: `<problem display_name="Knowledge &quot;check&quot;"><multiplechoiceresponse><label>A &amp; B &lt; C &apos;quoted&apos;</label><choicegroup type="MultipleChoice"><choice correct="false">A &amp;amp; B</choice><choice correct="true">Right &gt; Wrong</choice></choicegroup></multiplechoiceresponse></problem>`,
  };
  const p = planFor(specs);
  const q = p.sections[0].subsections[0].units[3].unitInput.mcqQuestions?.[0];
  check("course title decodes entities", p.courseTitle === "A & B");
  check("chapter title decodes entities", p.sections[0].title === "Chapter & One");
  check("subsection title decodes entities", p.sections[0].subsections[0].title === "Subsection <One>");
  check("problem title decodes attribute entities", p.sections[0].subsections[0].units[3].title === 'Knowledge "check"');
  check("prompt decodes XML entities", q?.prompt === "A & B < C 'quoted'");
  check("option text decodes one pass only", q?.options[0].text === "A &amp; B");
  check("correct option text decodes entities", q?.options[1].text === "Right > Wrong");
  check("entity-decoded MCQ payload validates", validateUnitPayload(p.sections[0].subsections[0].units[3].unitInput).ok);
}

console.log("Unsupported block preserved (never dropped):");
{
  const p = planFor();
  const disc = p.sections[0].subsections[0].units[2];
  check("kind unsupported", disc.kind === "unsupported");
  check("stored as inert reading unit", disc.unitInput.unitType === "reading");
  check("unsupported info carries block type", disc.unsupported?.blockType === "discussion");
  check("unsupported placeholder validates", validateUnitPayload(disc.unitInput).ok);
  check("unsupported html mentions the block type", /discussion/i.test(disc.unitInput.html ?? ""));
}

console.log("Downgrade: unsupported problem type becomes a placeholder:");
{
  const specs = minimalOlxSpecs();
  const idx = specs.findIndex((s) => s.name.endsWith("/problem/p1.xml"));
  // A checkbox (multi-select) problem is NOT supported single-select MCQ.
  specs[idx] = {
    name: specs[idx].name,
    data: `<problem display_name="Checkbox"><choiceresponse><checkboxgroup><choice correct="true">A</choice><choice correct="true">B</choice></checkboxgroup></choiceresponse></problem>`,
  };
  const p = planFor(specs);
  const units = p.sections[0].subsections[0].units;
  const problemUnit = units[units.length - 1];
  check("multi-select problem downgraded to unsupported", problemUnit.kind === "unsupported");
  check("no mcq counted for unsupported problem", p.counts.mcqUnits === 0);
}

console.log("Video without a YouTube reference downgrades to a placeholder:");
{
  const specs = minimalOlxSpecs();
  const idx = specs.findIndex((s) => s.name.endsWith("/video/vid1.xml"));
  specs[idx] = {
    name: specs[idx].name,
    data: `<video display_name="edX only" edx_video_id="abc-123" html5_sources="[]"/>`,
  };
  const p = planFor(specs);
  const video = p.sections[0].subsections[0].units[1];
  check("non-YouTube video downgraded to unsupported", video.kind === "unsupported");
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} olx-course-parser check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} olx-course-parser checks PASSED.`);
