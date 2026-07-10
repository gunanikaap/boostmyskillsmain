// tests/olx-parser.check.mts
// Regression for D4-CODEX-002: malformed OLX XML must fail safely and must NOT
// be classified as a valid MCQ/Reading/Video block. Imports the REAL parser
// (@/lib/olx/parser) — run under tsx for the `@/` alias, no DB, in-memory only.
//
// Run: node --import tsx tests/olx-parser.check.mts
import { parseOlx, validateXmlWellFormed } from "@/lib/olx/parser";
import type { OlxTarEntry } from "@/lib/olx/types";

let failures = 0;
function check(name: string, cond: boolean): void {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

const enc = new TextEncoder();
function entry(path: string, xml: string): OlxTarEntry {
  return { path, bytes: enc.encode(xml) };
}
function problem(xml: string) {
  return parseOlx("malformed", [entry("SAMPLE/course/problem/bad.xml", xml)]);
}

console.log("Malformed problem XML fails and is NOT counted as MCQ:");
const truncated = problem('<problem><multiplechoiceresponse><choice correct="true">A');
check("truncated problem -> ok:false", truncated.ok === false);
check("truncated problem -> 0 problems counted", truncated.counts.problems === 0);
check("truncated problem -> 0 MCQ counted", truncated.counts.mcqProblems === 0);
check("truncated problem -> malformed recorded", truncated.counts.malformed === 1);
check("truncated problem -> error message present", typeof truncated.error === "string" && truncated.error!.length > 0);

const mismatched = problem('<problem><multiplechoiceresponse></problem></multiplechoiceresponse>');
check("mismatched tags -> ok:false", mismatched.ok === false && mismatched.counts.mcqProblems === 0);

const noRoot = problem('<problem><multiplechoiceresponse><choicegroup><choice correct="true">A</choice></choicegroup></multiplechoiceresponse>');
check("missing closing root tag -> ok:false", noRoot.ok === false && noRoot.counts.problems === 0);

const brokenNest = problem('<problem><multiplechoiceresponse><choicegroup><choice correct="true">A</choicegroup></choice></multiplechoiceresponse></problem>');
check("broken nested choice markup -> ok:false", brokenNest.ok === false && brokenNest.counts.mcqProblems === 0);

console.log("Malformed XML that still 'looks like' an MCQ is not classified as one:");
const decoy = problem('<problem display_name="Multiple Choice"><multiplechoiceresponse><choice correct="true">answer key here');
check("MCQ-looking malformed XML -> ok:false", decoy.ok === false);
check("MCQ-looking malformed XML -> mcqProblems 0", decoy.counts.mcqProblems === 0);

console.log("Malformed course.xml fails the sample:");
const badCourse = parseOlx("malformed", [entry("SAMPLE/course/course.xml", '<course org="X" course="Y"')]);
check("malformed course.xml -> ok:false", badCourse.ok === false && badCourse.counts.malformed === 1);

console.log("XXE hardening: DTD/ENTITY documents are rejected:");
const xxe = validateXmlWellFormed('<!DOCTYPE foo [<!ENTITY x SYSTEM "file:///etc/passwd">]><problem>&x;</problem>');
check("DTD/ENTITY rejected by validator", xxe.ok === false);
const xxeSample = problem('<!DOCTYPE p [<!ENTITY e "x">]><problem><multiplechoiceresponse><choice correct="true">A</choice></multiplechoiceresponse></problem>');
check("DTD problem -> ok:false, not counted", xxeSample.ok === false && xxeSample.counts.mcqProblems === 0);

console.log("Well-formed content still parses correctly:");
const valid = parseOlx("ok", [
  entry("SAMPLE/course/course.xml", '<course org="ORG" course="C1"/>'),
  entry("SAMPLE/course/problem/good.xml", '<problem display_name="Q"><multiplechoiceresponse><label>Q?</label><choicegroup type="MultipleChoice"><choice correct="false">A</choice><choice correct="true">B</choice></choicegroup></multiplechoiceresponse></problem>'),
]);
check("valid problem -> ok:true", valid.ok === true);
check("valid problem -> 1 MCQ counted", valid.counts.mcqProblems === 1);
check("valid problem -> 0 malformed", valid.counts.malformed === 0);
check("course id parsed", valid.courseId === "C1");

console.log("Well-formed UNSUPPORTED content is preserved (not treated as malformed):");
const unsupported = parseOlx("ok", [
  entry("SAMPLE/course/vertical/v1.xml", '<vertical display_name="V"><discussion url_name="d1"/></vertical>'),
]);
check("unsupported discussion -> ok:true", unsupported.ok === true);
check("unsupported discussion preserved", unsupported.counts.unsupported >= 1 && unsupported.unsupported.some((u) => u.type === "discussion"));
check("unsupported discussion -> 0 malformed", unsupported.counts.malformed === 0);

console.log("");
if (failures > 0) {
  console.error(`${failures} olx-parser check(s) FAILED.`);
  process.exit(1);
}
console.log("All olx-parser checks PASSED.");
