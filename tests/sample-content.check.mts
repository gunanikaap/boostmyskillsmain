// tests/sample-content.check.mts
//
// PURE manifest checks for the sustainability sample pack — no database, no network.
// These enforce the pack's *content contract* so a bad edit fails in CI rather than
// in front of a learner. The DB-backed half lives in
// tests/integration/sample-content.itest.mts and scripts/verify-sample-content.mts.
//
// Run: npm run test:sample-content

import { SAMPLE_PACK, SAMPLE_PACK_ID } from "@/data/sample-content/sustainability-v1";
import { sanitizeReadingHtml } from "@/lib/player/sanitizeHtml";
import { credentialId, programmeId, projectId, sectionId, subsectionId, unitId } from "@/data/sample-content/sustainability-v1/ids";
import type { McqUnitDef, ReadingUnitDef, UnitDef } from "@/data/sample-content/sustainability-v1/types";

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

const { projects, credentials, programmes } = SAMPLE_PACK;
const allUnits: UnitDef[] = credentials.flatMap((c) =>
  c.sections.flatMap((s) => s.subsections.flatMap((sub) => sub.units)),
);
const readings = allUnits.filter((u): u is ReadingUnitDef => u.kind === "reading");
const mcqs = allUnits.filter((u): u is McqUnitDef => u.kind === "mcq");
const uniq = <T,>(xs: T[]) => new Set(xs).size === xs.length;

section("Manifest shape");
check("1. exactly 10 Micro Credentials", credentials.length === 10, `got ${credentials.length}`);
check("2. exactly 4 Micro Programmes", programmes.length === 4, `got ${programmes.length}`);
check("2b. exactly 2 supporting Projects", projects.length === 2);

section("Identity");
check("3. Credential codes are unique", uniq(credentials.map((c) => c.code)));
check("3b. Programme codes are unique", uniq(programmes.map((p) => p.code)));
check("4. all slugs across the pack are unique", uniq([
  ...projects.map((p) => p.slug),
  ...programmes.map((p) => p.slug),
  ...credentials.flatMap((c) => [
    c.slug,
    ...c.sections.flatMap((s) => [s.slug, ...s.subsections.flatMap((sub) => [sub.slug, ...sub.units.map((u) => u.slug)])]),
  ]),
]));
// Every slug must survive lib/admin/content/validators.ts:isValidSlug.
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
check("4b. every slug is a valid slug (lowercase, hyphenated, <=120 chars)", [
  ...projects.map((p) => p.slug),
  ...programmes.map((p) => p.slug),
  ...credentials.flatMap((c) => [c.slug, ...c.sections.flatMap((s) => [s.slug, ...s.subsections.flatMap((sub) => [sub.slug, ...sub.units.map((u) => u.slug)])])]),
].every((s) => SLUG_RE.test(s) && s.length <= 120));

// 5. Ids are unique AND canonical: each must equal what the deterministic generator
//    produces for its position, so a hand-edited id can never drift.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allIds: string[] = [];
let canonical = true;
projects.forEach((p, i) => { allIds.push(p.id); if (p.id !== projectId(i + 1)) canonical = false; });
programmes.forEach((p, i) => { allIds.push(p.id); if (p.id !== programmeId(i + 1)) canonical = false; });
credentials.forEach((c, ci) => {
  const n = ci + 1;
  allIds.push(c.id);
  if (c.id !== credentialId(n)) canonical = false;
  c.sections.forEach((s, si) => {
    allIds.push(sectionId(n, si + 1), subsectionId(n, si + 1));
    s.subsections.forEach((sub) => sub.units.forEach((_u, ui) => allIds.push(unitId(n, si + 1, ui + 1))));
  });
});
check("5. all ids are unique", uniq(allIds));
check("5b. all ids are well-formed uuids", allIds.every((i) => UUID_RE.test(i)));
check("5c. all ids are canonical (match the deterministic generator)", canonical);

section("Programme definitions");
const codes = new Set(credentials.map((c) => c.code));
check("6. Programmes reference only known sample Credentials",
  programmes.every((p) => p.credentialCodes.every((c) => codes.has(c))));
check("6b. no Programme links the same Credential twice", programmes.every((p) => uniq(p.credentialCodes)));
// 7. Order is deterministic: it is the literal array, and the seed writes
//    position = index + 1. Assert the arrays are exactly as specified.
check("7. Programme link order matches the specification", (() => {
  const want: Record<string, string[]> = {
    "BMS-GWE-201": ["BMS-SUS-101", "BMS-CLI-101", "BMS-ENE-101", "BMS-RWR-101"],
    "BMS-CBO-201": ["BMS-SUS-101", "BMS-CIR-101", "BMS-SCM-101", "BMS-RWR-101"],
    "BMS-EST-201": ["BMS-CLI-101", "BMS-ESG-101", "BMS-SPM-101", "BMS-BCG-101"],
    "BMS-DSA-201": ["BMS-SUS-101", "BMS-ENE-101", "BMS-GDT-101", "BMS-SPM-101", "BMS-BCG-101"],
  };
  return programmes.every((p) => p.credentialCodes.join(",") === want[p.code]?.join(","));
})());
check("7b. every Programme has exactly 4 outcomes", programmes.every((p) => p.outcomes.length === 4));

section("Credential definitions");
check("8. every Credential has exactly 4 learning outcomes", credentials.every((c) => c.learningOutcomes.length === 4));
check("8b. every Credential names a known parent Project",
  credentials.every((c) => projects.some((p) => p.slug === c.projectSlug)));
check("8c. every Credential declares duration, audience, prerequisites, tags",
  credentials.every((c) => c.durationMinutes >= 60 && c.durationMinutes <= 90 && !!c.targetAudience && !!c.prerequisites && c.tags.length > 0));
check("9. every Credential has 3 sections, each with >=1 subsection", credentials.every(
  (c) => c.sections.length === 3 && c.sections.every((s) => s.subsections.length >= 1)));
check("9b. every Credential has exactly 6 units", credentials.every(
  (c) => c.sections.flatMap((s) => s.subsections.flatMap((sub) => sub.units)).length === 6));
check("10. every Credential has exactly one MCQ assessment, as its last unit", credentials.every((c) => {
  const us = c.sections.flatMap((s) => s.subsections.flatMap((sub) => sub.units));
  return us.filter((u) => u.kind === "mcq").length === 1 && us[us.length - 1].kind === "mcq";
}));

section("Assessment quality");
check("10b. 10 MCQ units, 50 questions total", mcqs.length === 10 && mcqs.reduce((n, m) => n + m.questions.length, 0) === 50);
check("11. every question has exactly 4 options",
  mcqs.every((m) => m.questions.every((q) => q.options.length === 4)));
check("12. every question has exactly one correct answer, and it is a real option",
  mcqs.every((m) => m.questions.every((q) => q.options.some((o) => o.id === q.correctOptionId))));
check("13. no duplicate option ids within a question", mcqs.every((m) => m.questions.every((q) => uniq(q.options.map((o) => o.id)))));
check("13b. no duplicate question ids within a unit", mcqs.every((m) => uniq(m.questions.map((q) => q.id))));
check("13c. every question has a teaching explanation", mcqs.every((m) => m.questions.every((q) => q.explanation.trim().length > 20)));
// Guard against an answer key that is guessable from SHAPE rather than knowledge.
// LLM-authored MCQs drift badly here: the correct option gets written carefully and
// ends up much longer than the throwaway distractors, so "always pick the longest"
// scores well without reading the question.
//
// The target is that length carries NO signal. That means a BAND, not a floor —
// "the correct answer is never the longest" is just as exploitable, inverted. With
// 50 questions and 4 options, chance puts the correct option longest ~12.5 times.
const allQs = mcqs.flatMap((m) => m.questions);
const strictlyLongest = allQs.filter((q) => {
  const correct = q.options.find((o) => o.id === q.correctOptionId)!;
  const maxOther = Math.max(...q.options.filter((o) => o.id !== q.correctOptionId).map((o) => o.text.length));
  return correct.text.length > maxOther;
}).length;
check("13d. option length carries no signal (correct is longest ~by chance, 6..19 of 50)",
  strictlyLongest >= 6 && strictlyLongest <= 19, `${strictlyLongest}/50 strictly longest (chance ~12)`);

// And no single question may give the game away with one outsized option.
const lopsided = allQs.filter((q) => {
  const lens = q.options.map((o) => o.text.length);
  return Math.max(...lens) > 2.2 * Math.min(...lens);
});
check("13e. no question has one outsized option (max <= 2.2x min)", lopsided.length === 0,
  lopsided.length ? `${lopsided.length} lopsided, first prompt: "${lopsided[0].prompt.slice(0, 50)}…"` : "");

section("Answer-key privacy in learner-visible fields");
// 14. NOTHING a learner can read before submitting may contain the key. The learner
//     sees: reading html, unit/section titles, prompts, option text, overview, outcomes.
const learnerVisible = [
  ...readings.map((r) => `${r.title} ${r.readingTitle} ${r.html}`),
  ...mcqs.flatMap((m) => m.questions.flatMap((q) => [q.prompt, ...q.options.map((o) => o.text)])),
  ...credentials.flatMap((c) => [c.overview, c.targetAudience, c.prerequisites, ...c.learningOutcomes, ...c.sections.map((s) => s.title)]),
];
check("14. no learner-visible field contains an answer key or hint",
  !learnerVisible.some((t) => /correct[_\s-]?option|correct answer|answer key|correctOptionId/i.test(t)));

section("Reading HTML safety");
check("15. no reading body contains a <script> tag", !readings.some((r) => /<\s*script/i.test(r.html)));
check("16. no reading body contains an inline event attribute", !readings.some((r) => /\son[a-z]+\s*=/i.test(r.html)));
check("16b. no reading body contains style/class/id attributes or a <div>",
  !readings.some((r) => /\s(style|class|id)\s*=|<\s*div/i.test(r.html)));
check("17. no reading body contains an iframe, embed, object or img", !readings.some((r) => /<\s*(iframe|embed|object|img)/i.test(r.html)));
// 17b. This pack deliberately ships ZERO external URL dependencies — nothing to
//      verify, nothing to rot, and nothing for a test to depend on at runtime.
//      Matched narrowly: a data URI is `data:<type>/…`, so the bare word "data:"
//      in prose ("the activity data: …") is not a finding.
check("17b. no reading body contains any external URL or data:/javascript: URI",
  !readings.some((r) => /https?:\/\/|data:[a-z-]+\/|javascript:/i.test(r.html)));
// The strongest check: the sanitiser is the renderer, so authored HTML must survive
// it byte-for-byte. If it does not, the author used something that gets stripped.
const mangled = readings.filter((r) => sanitizeReadingHtml(r.html) !== r.html);
check("17c. every reading body survives the real sanitiser unchanged", mangled.length === 0,
  mangled.length ? `${mangled.length} mangled, first: ${mangled[0].slug}` : "");

section("Content substance");
const words = (html: string) => html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
const thin = readings.filter((r) => words(r.html) < 250);
check("substance: every reading unit has >= 250 words", thin.length === 0,
  thin.length ? `thin: ${thin.map((t) => `${t.slug}(${words(t.html)})`).join(", ")}` : "");
check("substance: every reading unit ends with Key takeaways", readings.every((r) => /Key takeaways/i.test(r.html)));
check("substance: every Credential has at least one 'Try it' activity",
  credentials.every((c) => c.sections.flatMap((s) => s.subsections.flatMap((sub) => sub.units))
    .some((u) => u.kind === "reading" && /Try it/i.test(u.html))));
check("substance: every Credential has a workplace scenario unit",
  credentials.every((c) => c.sections.flatMap((s) => s.subsections.flatMap((sub) => sub.units))
    .some((u) => u.kind === "reading" && /Workplace scenario/i.test(u.title))));

section("Pack marker");
check("pack id and version are stable", SAMPLE_PACK_ID === "boostmyskills-sustainability-v1" && SAMPLE_PACK.packVersion === 1);

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} sample-content manifest check(s) FAILED.`);
  process.exitCode = 1;
} else {
  console.log(`All ${total} sample-content manifest checks PASSED.`);
}
