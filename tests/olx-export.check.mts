// Day 9 — OLX export unit tests (PURE, no DB).
//
// Covers the three pure layers: the strict tar writer, the XML builder/escaper, and the
// content -> OLX mapper. The decisive test is the last one: an export built here is fed to
// the REAL Day 8 archive-safety gate and the REAL Day 8 parser, so the export cannot drift
// away from the importer without failing.
//
// Run: node --import tsx tests/olx-export.check.mts

import { buildTar, buildTarGz, assertSafeArchivePath, TarWriteError } from "@/lib/olx/export/tarArchive";
import { escapeXmlAttr, escapeXmlText, stripInvalidXmlChars, toUrlName, selfClosing, textElement } from "@/lib/olx/export/olxXml";
import { mapCredentialToOlx, resolveCourseIdentity, type ExportableCredential } from "@/lib/olx/export/mapContentNodesToOlx";
import { validateArchiveBytes } from "@/lib/olx/import/archiveSafety";
import { parseOlxToPlan } from "@/lib/olx/import/courseParser";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}
function throwsWith(name: string, fn: () => unknown, code?: TarWriteError["code"]): void {
  let ok = false;
  try {
    fn();
  } catch (err) {
    ok = err instanceof TarWriteError && (code === undefined || err.code === code);
  }
  check(name, ok);
}

const enc = (s: string) => new TextEncoder().encode(s);

// ---------------------------------------------------------------------------
console.log("Tar writer — unsafe paths are IMPOSSIBLE to emit:");
{
  const unsafe: Array<[string, string]> = [
    ["absolute path", "/etc/passwd"],
    ["parent traversal", "course/../../etc/passwd"],
    ["bare traversal", "../evil"],
    ["current-dir segment", "course/./x.xml"],
    ["backslash", "course\\evil.xml"],
    ["drive letter", "C:/evil.xml"],
    ["NTFS ADS colon", "course/x.xml:stream"],
    ["empty segment", "course//x.xml"],
    ["trailing dot segment", "course/x."],
    ["leading space segment", "course/ x.xml"],
    // A genuinely TRAILING space — "course/x .xml" has an INTERNAL space, which is legal
    // in tar and is not rejected (over-restricting would reject valid upstream names).
    ["trailing space segment", "course/x.xml "],
    ["windows reserved CON", "course/CON.xml"],
    ["windows reserved NUL", "course/nul"],
    ["windows reserved COM1", "course/com1.txt"],
    ["empty path", ""],
  ];
  for (const [label, path] of unsafe) {
    throwsWith(`rejects ${label}`, () => assertSafeArchivePath(path));
  }
  // Control characters, built by codepoint (never as a literal in source).
  throwsWith("rejects NUL byte", () => assertSafeArchivePath(`course/x${String.fromCharCode(0)}.xml`));
  throwsWith("rejects newline", () => assertSafeArchivePath(`course/x${String.fromCharCode(10)}.xml`));
  throwsWith("rejects DEL", () => assertSafeArchivePath(`course/x${String.fromCharCode(127)}.xml`));

  check("accepts a normal path", (() => { assertSafeArchivePath("course/html/intro.xml"); return true; })());

  throwsWith("buildTar rejects an unsafe entry", () => buildTar([{ path: "../evil", data: enc("x") }]), "unsafe_path");
  throwsWith(
    "buildTar rejects duplicate paths",
    () => buildTar([{ path: "a/x.xml", data: enc("1") }, { path: "a/x.xml", data: enc("2") }]),
    "duplicate_path",
  );
  throwsWith(
    "buildTar rejects a case-only duplicate",
    () => buildTar([{ path: "a/x.xml", data: enc("1") }, { path: "a/X.XML", data: enc("2") }]),
    "duplicate_path",
  );
  throwsWith("buildTar rejects an over-long segment", () => buildTar([{ path: `a/${"x".repeat(120)}.xml`, data: enc("1") }]));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Tar writer — structure, determinism, and no link entries:");
{
  const files = [{ path: "course/course.xml", data: enc("<course />") }];
  const tar = buildTar(files);
  check("tar length is a multiple of 512", tar.byteLength % 512 === 0);
  check("ends with two zero blocks", tar.slice(-1024).every((b) => b === 0));
  check("header carries the ustar magic", new TextDecoder().decode(tar.slice(257, 262)) === "ustar");

  // typeflag lives at 156. The first entry is the implied "course/" directory ('5'),
  // and the file entry must be a regular file ('0'). Nothing else may appear.
  const typeflags: string[] = [];
  for (let off = 0; off + 512 <= tar.byteLength; off += 512) {
    const name = new TextDecoder().decode(tar.slice(off, off + 100)).replace(/\0+$/, "");
    if (name === "") continue;
    typeflags.push(String.fromCharCode(tar[off + 156]));
    const size = parseInt(new TextDecoder().decode(tar.slice(off + 124, off + 135)).replace(/\0+$/, "").trim() || "0", 8);
    off += Math.ceil(size / 512) * 512;
  }
  check("only directory and regular-file entries exist", typeflags.every((t) => t === "0" || t === "5"));
  check("no symlink/hardlink/device entry", !typeflags.some((t) => ["1", "2", "3", "4", "6"].includes(t)));

  const a = buildTarGz(files);
  const b = buildTarGz(files);
  check("gzip output is byte-identical across runs (deterministic)", Buffer.from(a).equals(Buffer.from(b)));

  const reordered = buildTarGz([
    { path: "course/b.xml", data: enc("b") },
    { path: "course/a.xml", data: enc("a") },
  ]);
  const sorted = buildTarGz([
    { path: "course/a.xml", data: enc("a") },
    { path: "course/b.xml", data: enc("b") },
  ]);
  check("input order does not change the output (entries are sorted)", Buffer.from(reordered).equals(Buffer.from(sorted)));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("XML escaping — untrusted content cannot break out:");
{
  check("escapes &", escapeXmlText("a & b") === "a &amp; b");
  check("escapes < and >", escapeXmlText("<script>") === "&lt;script&gt;");
  check("attr escapes double quotes", escapeXmlAttr('a"b') === "a&quot;b");
  check("attr escapes single quotes", escapeXmlAttr("a'b") === "a&apos;b");
  check("attr escapes newline", escapeXmlAttr("a\nb") === "a&#10;b");
  check("attr escapes tab", escapeXmlAttr("a\tb") === "a&#9;b");

  const injected = selfClosing("video", { display_name: '" onload="alert(1)', youtube_id_1_0: "abc" });
  check("attribute injection is neutralised", !injected.includes('" onload="') && injected.includes("&quot;"));

  const tagInjection = textElement("label", {}, "</label><script>alert(1)</script>");
  check("text injection is neutralised", !tagInjection.includes("<script>") && tagInjection.includes("&lt;script&gt;"));

  check("illegal XML control chars are stripped", stripInvalidXmlChars(`a${String.fromCharCode(0)}b`) === "ab");
  check("legal whitespace survives stripping", stripInvalidXmlChars("a\tb\nc") === "a\tb\nc");
  check("an unsafe attribute NAME throws", (() => {
    try { selfClosing("x", { "a b": "1" }); return false; } catch { return true; }
  })());

  check("url_name is reduced to a safe token", toUrlName("Intro: Wärme & Käse!", "fb") === "intro_w_rme_k_se");
  check("url_name falls back when nothing usable survives", toUrlName("日本語", "fallback_1") === "fallback_1");
  check("url_name never contains a path separator", !toUrlName("a/../b", "fb").includes("/"));
  check("url_name is capped", toUrlName("x".repeat(200), "fb").length <= 80);
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Course identity:");
{
  const plain: ExportableCredential = {
    slug: "my-course", title: "My Course", code: "MC01", organisation: "Test Uni",
    projectCode: "RES4CITY", metadata: {}, sections: [],
  };
  const id = resolveCourseIdentity(plain);
  check("identity strips unsafe chars from org", id.org === "TestUni");
  check("identity uses the credential code as the course number", id.number === "MC01");
  check("identity produces a well-formed course key", /^course-v1:[^+]+\+[^+]+\+[^+]+$/.test(id.key));

  // A credential imported by Day 8 must re-export under its ORIGINAL identity.
  const imported: ExportableCredential = {
    ...plain,
    metadata: { source: { system: "open_edx_olx", course_id: "MC36v1", course_org: "UGA", course_run: "2024_01" } },
  };
  const importedId = resolveCourseIdentity(imported);
  check("an imported credential keeps its original course key", importedId.key === "course-v1:UGA+MC36v1+2024_01");

  const noMeta: ExportableCredential = { ...plain, code: null, organisation: null, projectCode: null, metadata: null };
  check("identity falls back safely with no metadata", /^course-v1:BOOSTMYSKILLS\+my-course\+export$/.test(resolveCourseIdentity(noMeta).key));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Mapping + ROUND TRIP through the REAL Day 8 gate and parser:");
{
  const credential: ExportableCredential = {
    slug: "round-trip", title: "Round Trip Course", code: "MC99", organisation: "BMS",
    projectCode: "RES4CITY", metadata: {},
    sections: [
      {
        slug: "sec-one", title: "Section One",
        subsections: [
          {
            slug: "sub-one", title: "Subsection One",
            units: [
              { slug: "u-read", title: "Reading Unit", metadata: { unit_type: "reading", reading: { html: "<p>Hello <strong>world</strong></p>" } } },
              { slug: "u-video", title: "Video Unit", metadata: { unit_type: "video", video: { youtube_id: "dQw4w9WgXcQ" } } },
              {
                slug: "u-mcq", title: "MCQ Unit",
                metadata: {
                  unit_type: "mcq",
                  mcq: {
                    pass_mark: 50, attempt_limit: 3,
                    questions: [{ id: "q1", prompt: "Pick B & <C>", options: [{ id: "o1", text: "A" }, { id: "o2", text: "B & <C>" }], correct_option_ids: ["o2"] }],
                  },
                },
              },
              { slug: "u-unknown", title: "Unknown Unit", metadata: { unit_type: "discussion" } },
            ],
          },
        ],
      },
    ],
  };

  const plan = mapCredentialToOlx(credential);
  check("counts sections/subsections/units", plan.counts.sections === 1 && plan.counts.subsections === 1 && plan.counts.units === 4);
  check("classifies unit types", plan.counts.readingUnits === 1 && plan.counts.videoUnits === 1 && plan.counts.mcqUnits === 1);
  check("an unknown unit type becomes a placeholder + warning", plan.counts.placeholderUnits === 1 && plan.warnings.some((w) => w.kind === "unknown_unit_type"));
  check("a warning identifies the unit by SLUG, not by uuid", plan.warnings.every((w) => w.unitSlug.length > 0 && !/[0-9a-f]{8}-[0-9a-f]{4}/.test(w.unitSlug)));

  const paths = plan.files.map((f) => f.path);
  check("emits course/course.xml", paths.includes("course/course.xml"));
  check("emits the course structure file", paths.some((p) => /^course\/course\/.+\.xml$/.test(p)));
  check("emits a chapter", paths.some((p) => p.startsWith("course/chapter/")));
  check("emits a sequential", paths.some((p) => p.startsWith("course/sequential/")));
  check("emits one vertical per unit", paths.filter((p) => p.startsWith("course/vertical/")).length === 4);
  check("every path is archive-safe", (() => { paths.forEach(assertSafeArchivePath); return true; })());
  check("no path contains a database uuid", !paths.some((p) => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(p)));

  // THE decisive check: our own Day 8 importer must accept what we produced.
  const bytes = buildTarGz(plan.files.map((f) => ({ path: f.path, data: enc(f.content) })));
  const validated = validateArchiveBytes(bytes, "export.tar.gz", "application/gzip");
  check("the Day 8 archive-safety gate ACCEPTS the export", validated.ok === true);

  if (validated.ok) {
    const parsed = parseOlxToPlan(validated.entries);
    check("the Day 8 parser ACCEPTS the export", parsed.ok === true);
    if (parsed.ok) {
      const p = parsed.plan;
      check("round trip preserves the course key parts", p.courseOrg === "BMS" && p.courseId === "MC99");
      check("round trip preserves the course title", p.courseTitle === "Round Trip Course");
      check("round trip preserves section count", p.counts.sections === 1);
      check("round trip preserves subsection count", p.counts.subsections === 1);
      check("round trip preserves unit count", p.counts.units === 4);
      check("round trip preserves section title", p.sections[0].title === "Section One");
      check("round trip preserves subsection title", p.sections[0].subsections[0].title === "Subsection One");

      const units = p.sections[0].subsections[0].units;
      check("round trip preserves unit ORDER", JSON.stringify(units.map((u) => u.title)) === JSON.stringify(["Reading Unit", "Video Unit", "MCQ Unit", "Unknown Unit"]));
      check("round trip preserves the reading unit", units[0].kind === "reading");
      check("round trip preserves reading payload", String(units[0].unitInput.html).includes("Hello"));
      check("round trip preserves the video unit", units[1].kind === "video");
      check("round trip preserves the youtube id", units[1].unitInput.youtubeRef === "dQw4w9WgXcQ");
      check("round trip preserves the MCQ unit", units[2].kind === "mcq");

      const q = units[2].unitInput.mcqQuestions?.[0];
      check("round trip preserves both options", q?.options.length === 2);
      check("round trip preserves the correct answer", q?.correctOptionIds.length === 1);

      // Prior-day compatibility fix: the Day 8 parser now decodes one XML-entity pass for
      // user-visible text while still rejecting DTD/ENTITY declarations at the XML gate.
      check(
        "XML entities are decoded by the Day 8 parser (prompt)",
        q?.prompt === "Pick B & <C>",
      );
      check(
        "XML entities are decoded by the Day 8 parser (option text)",
        q?.options[1].text === "B & <C>",
      );
      check(
        "the correct answer still points at the right option after entity decoding",
        (() => {
          const correctId = q?.correctOptionIds[0];
          const correctText = q?.options.find((o) => o.id === correctId)?.text;
          // The ANSWER KEY survives correctly — only the display text is entity-escaped.
          return correctText === "B & <C>" && q?.options[0].text === "A";
        })(),
      );
      check(
        "plain text (no entities) round-trips exactly",
        (() => {
          // Same shape, but with content that needs no escaping — proves the defect is
          // entity-specific and not a general prompt/option corruption.
          const plain = mapCredentialToOlx({
            slug: "p", title: "P", code: "MC93", organisation: "BMS", projectCode: null, metadata: {},
            sections: [{ slug: "s", title: "S", subsections: [{ slug: "ss", title: "SS", units: [{
              slug: "u", title: "U",
              metadata: { unit_type: "mcq", mcq: { pass_mark: 50, attempt_limit: 3, questions: [
                { id: "q1", prompt: "Pick the second one", options: [{ id: "o1", text: "First" }, { id: "o2", text: "Second" }], correct_option_ids: ["o2"] },
              ] } },
            }] }] }],
          });
          const vv = validateArchiveBytes(buildTarGz(plain.files.map((f) => ({ path: f.path, data: enc(f.content) }))), "p.tar.gz", "application/gzip");
          if (!vv.ok) return false;
          const pp = parseOlxToPlan(vv.entries);
          if (!pp.ok) return false;
          const pq = pp.plan.sections[0].subsections[0].units[0].unitInput.mcqQuestions?.[0];
          return (
            pq?.prompt === "Pick the second one" &&
            pq?.options[1].text === "Second" &&
            pq?.options.find((o) => o.id === pq?.correctOptionIds[0])?.text === "Second"
          );
        })(),
      );
      check("the exported placeholder returns as a preserved unit", units[3].kind === "reading" || units[3].kind === "unsupported");
    }
  }
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Multi-question MCQ is truncated LOUDLY, never merged:");
{
  const credential: ExportableCredential = {
    slug: "multi", title: "Multi", code: "MC98", organisation: "BMS", projectCode: null, metadata: {},
    sections: [{
      slug: "s", title: "S",
      subsections: [{
        slug: "ss", title: "SS",
        units: [{
          slug: "u-multi", title: "Multi MCQ",
          metadata: {
            unit_type: "mcq",
            mcq: {
              pass_mark: 50, attempt_limit: 3,
              questions: [
                { id: "q1", prompt: "Q1", options: [{ id: "o1", text: "A" }, { id: "o2", text: "B" }], correct_option_ids: ["o1"] },
                { id: "q2", prompt: "Q2", options: [{ id: "o1", text: "C" }, { id: "o2", text: "D" }], correct_option_ids: ["o2"] },
              ],
            },
          },
        }],
      }],
    }],
  };
  const plan = mapCredentialToOlx(credential);
  check("truncation raises a warning", plan.warnings.some((w) => w.kind === "mcq_multi_question_truncated"));
  check("the warning names the real question count", plan.warnings.some((w) => w.message.includes("first of 2")));

  // Prove the merge hazard is actually avoided: the exported problem must carry only Q1's
  // two choices, not all four (which is what a merged export would round-trip into).
  const problem = plan.files.find((f) => f.path.startsWith("course/problem/"))!;
  check("only the first question's choices are exported", (problem.content.match(/<choice /g) ?? []).length === 2);
  check("the second question's options are absent", !problem.content.includes(">C<") && !problem.content.includes(">D<"));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("An MCQ with no single correct answer degrades to a placeholder:");
{
  const mk = (correct: string[]): ExportableCredential => ({
    slug: "x", title: "X", code: "MC97", organisation: "BMS", projectCode: null, metadata: {},
    sections: [{ slug: "s", title: "S", subsections: [{ slug: "ss", title: "SS", units: [{
      slug: "u", title: "U",
      metadata: { unit_type: "mcq", mcq: { pass_mark: 50, attempt_limit: 3, questions: [{ id: "q1", prompt: "P", options: [{ id: "o1", text: "A" }, { id: "o2", text: "B" }], correct_option_ids: correct }] } },
    }] }] }],
  });
  check("no correct answer -> placeholder", mapCredentialToOlx(mk([])).counts.placeholderUnits === 1);
  check("multi-select -> placeholder (single-select only)", mapCredentialToOlx(mk(["o1", "o2"])).counts.placeholderUnits === 1);
  check("no-correct-answer raises the right warning", mapCredentialToOlx(mk([])).warnings.some((w) => w.kind === "mcq_no_correct_answer"));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Reading HTML is re-sanitised on the way OUT:");
{
  const credential: ExportableCredential = {
    slug: "s", title: "S", code: "MC96", organisation: "BMS", projectCode: null, metadata: {},
    sections: [{ slug: "s", title: "S", subsections: [{ slug: "ss", title: "SS", units: [{
      slug: "u-evil", title: "Evil Reading",
      // Pretend this was stored before a sanitiser change: an export must not distribute it.
      metadata: { unit_type: "reading", reading: { html: '<p>ok</p><script>alert(1)</script><img src=x onerror="alert(1)">' } },
    }] }] }],
  };
  const plan = mapCredentialToOlx(credential);
  const body = plan.files.find((f) => f.path.endsWith(".html"))!.content;
  check("script tag never reaches the archive", !body.includes("<script"));
  check("inline event handler never reaches the archive", !/onerror\s*=/i.test(body));
  check("legitimate content survives", body.includes("ok"));

  const empty = mapCredentialToOlx({
    ...credential,
    sections: [{ slug: "s", title: "S", subsections: [{ slug: "ss", title: "SS", units: [{
      slug: "u-empty", title: "Empty", metadata: { unit_type: "reading", reading: { html: "   " } },
    }] }] }],
  });
  check("an empty reading becomes a placeholder + warning", empty.counts.placeholderUnits === 1 && empty.warnings.some((w) => w.kind === "empty_reading"));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Determinism of the whole mapping:");
{
  const credential: ExportableCredential = {
    slug: "d", title: "D", code: "MC95", organisation: "BMS", projectCode: null, metadata: {},
    sections: [{ slug: "s", title: "S", subsections: [{ slug: "ss", title: "SS", units: [
      { slug: "u1", title: "U1", metadata: { unit_type: "reading", reading: { html: "<p>a</p>" } } },
    ] }] }],
  };
  const a = mapCredentialToOlx(credential);
  const b = mapCredentialToOlx(credential);
  check("two mappings are identical", JSON.stringify(a) === JSON.stringify(b));
  check("two archives are byte-identical", Buffer.from(buildTarGz(a.files.map((f) => ({ path: f.path, data: enc(f.content) })))).equals(Buffer.from(buildTarGz(b.files.map((f) => ({ path: f.path, data: enc(f.content) }))))));
  check("no timestamp appears in any file", !a.files.some((f) => /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(f.content)));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Duplicate/awkward slugs cannot collide in the archive:");
{
  const credential: ExportableCredential = {
    slug: "c", title: "C", code: "MC94", organisation: "BMS", projectCode: null, metadata: {},
    sections: [{ slug: "s", title: "S", subsections: [{ slug: "ss", title: "SS", units: [
      // Both normalise to the same url_name token.
      { slug: "unit-a", title: "A", metadata: { unit_type: "reading", reading: { html: "<p>1</p>" } } },
      { slug: "unit_a", title: "B", metadata: { unit_type: "reading", reading: { html: "<p>2</p>" } } },
    ] }] }],
  };
  const plan = mapCredentialToOlx(credential);
  const paths = plan.files.map((f) => f.path);
  check("colliding slugs produce unique paths", new Set(paths).size === paths.length);
  check("the archive builds despite the collision", buildTarGz(plan.files.map((f) => ({ path: f.path, data: enc(f.content) }))).byteLength > 0);
  const validated = validateArchiveBytes(
    buildTarGz(plan.files.map((f) => ({ path: f.path, data: enc(f.content) }))),
    "x.tar.gz",
    "application/gzip",
  );
  check("the de-duplicated archive still passes the import gate", validated.ok === true);
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} olx-export check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} olx-export checks PASSED.`);
