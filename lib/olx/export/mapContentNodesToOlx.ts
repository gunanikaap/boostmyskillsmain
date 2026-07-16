// Day 9 — map a Micro Credential's content tree to an OLX file set. PURE (no DB, no I/O).
//
// SHAPE. Deliberately the exact split-OLX subset the Day 8 importer reads, so an export can
// be re-imported by this platform's own importer (Phase 5 verification):
//
//   course/course.xml              <course org course url_name />
//   course/course/<run>.xml        <course display_name><chapter url_name/>...</course>
//   course/chapter/<s>.xml         <chapter display_name><sequential url_name/></chapter>
//   course/sequential/<ss>.xml     <sequential display_name><vertical url_name/></sequential>
//   course/vertical/<u>.xml        <vertical display_name><html|video|problem url_name/></vertical>
//   course/html/<u>.xml + .html    reading
//   course/video/<u>.xml           video (youtube_id_1_0)
//   course/problem/<u>.xml         single-select MCQ
//
// MAPPING: Credential -> course, Section -> chapter, Subsection -> sequential,
// Unit -> ONE vertical containing ONE block. One-vertical-per-unit is what makes the
// round-trip 1:1 — the importer maps each BLOCK in a vertical to a unit, so a vertical
// holding two blocks would come back as two units.
//
// WHAT IS NEVER EXPORTED: learners, enrolments, progress, attempts, grades, certificates,
// emails, any user data, secrets, storage credentials, or internal uuids. The archive is
// built from content_nodes titles + typed payloads only, and every identifier in it is a
// SLUG or a source-derived course key — never a database id.
//
// IDENTITY PRESERVATION: a credential imported from OLX carries its original course
// id/org/run in metadata.source (written by Day 8). Re-exporting reuses them, so an
// import -> export round trip keeps the course's real Open edX identity instead of
// inventing a new one.

import { readMcqContent, readReadingContent, readUnitType, readVideoContent } from "@/lib/player/unitContent";
import { sanitizeReadingHtml } from "@/lib/player/sanitizeHtml";
import { element, selfClosing, textElement, toUrlName, xmlDocument, escapeXmlText, stripInvalidXmlChars } from "./olxXml";
import type { ExportCounts, ExportWarning, OlxExportPlan, OlxFile } from "./types";

export interface ExportableUnit {
  slug: string;
  title: string;
  metadata: unknown;
}
export interface ExportableSubsection {
  slug: string;
  title: string;
  units: ExportableUnit[];
}
export interface ExportableSection {
  slug: string;
  title: string;
  subsections: ExportableSubsection[];
}
export interface ExportableCredential {
  slug: string;
  title: string;
  code: string | null;
  organisation: string | null;
  projectCode: string | null;
  /** content_nodes.metadata — read for metadata.source only. */
  metadata: unknown;
  sections: ExportableSection[];
}

const DEFAULT_ORG = "BOOSTMYSKILLS";
const DEFAULT_RUN = "export";

function asObject(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function asString(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

/** An OLX identity token: the parts of a course key may not contain `+`, `:` or spaces. */
function keyToken(value: string, fallback: string): string {
  const cleaned = String(value ?? "").replace(/[^A-Za-z0-9_.-]/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 60) : fallback;
}

/**
 * Resolve the course identity. A credential imported from OLX keeps the identity Day 8
 * recorded; anything else derives a stable one from its own slug/code/organisation.
 */
export function resolveCourseIdentity(credential: ExportableCredential): {
  org: string;
  number: string;
  run: string;
  key: string;
} {
  const source = asObject(asObject(credential.metadata)?.source);
  const fromImport = asString(source?.system) === "open_edx_olx";

  const org = keyToken(
    (fromImport ? asString(source?.course_org) : null) ??
      credential.organisation ??
      credential.projectCode ??
      DEFAULT_ORG,
    DEFAULT_ORG,
  );
  const number = keyToken(
    (fromImport ? asString(source?.course_id) : null) ?? credential.code ?? credential.slug,
    "COURSE",
  );
  const run = keyToken((fromImport ? asString(source?.course_run) : null) ?? DEFAULT_RUN, DEFAULT_RUN);

  return { org, number, run, key: `course-v1:${org}+${number}+${run}` };
}

// ---------------------------------------------------------------------------
// Unit rendering
// ---------------------------------------------------------------------------

interface RenderedUnit {
  /** The tag the vertical references: html | video | problem. */
  tag: "html" | "video" | "problem";
  urlName: string;
  files: OlxFile[];
  kind: "reading" | "video" | "mcq" | "placeholder";
  warning: ExportWarning | null;
}

/** An inert, honest placeholder for anything that cannot be exported faithfully. */
function placeholder(
  urlName: string,
  unit: ExportableUnit,
  kind: ExportWarning["kind"],
  message: string,
): RenderedUnit {
  const body =
    `<p><strong>Content not exported:</strong> ${escapeXmlText(stripInvalidXmlChars(unit.title))}</p>` +
    `<p><em>${escapeXmlText(message)}</em></p>` +
    `<p>This block was preserved as a placeholder by the BoostMySkills OLX export.</p>`;
  return {
    tag: "html",
    urlName,
    kind: "placeholder",
    warning: { unitSlug: unit.slug, unitTitle: unit.title, kind, message },
    files: [
      {
        path: `course/html/${urlName}.xml`,
        content: xmlDocument(selfClosing("html", { url_name: urlName, display_name: unit.title, filename: urlName })),
      },
      { path: `course/html/${urlName}.html`, content: body },
    ],
  };
}

function renderUnit(unit: ExportableUnit, urlName: string): RenderedUnit {
  const type = readUnitType(unit.metadata);

  // --- Reading -----------------------------------------------------------
  if (type === "reading") {
    const reading = readReadingContent(unit.metadata);
    // Re-sanitise on the way OUT as well as on the way in: an export is a distribution
    // boundary, and content authored before a sanitiser change must not escape through it.
    const html = reading ? sanitizeReadingHtml(reading.html) : "";
    if (html.trim() === "") {
      return placeholder(urlName, unit, "empty_reading", "The reading had no exportable content.");
    }
    return {
      tag: "html",
      urlName,
      kind: "reading",
      warning: null,
      files: [
        {
          path: `course/html/${urlName}.xml`,
          content: xmlDocument(selfClosing("html", { url_name: urlName, display_name: unit.title, filename: urlName })),
        },
        // A .html body is raw markup by definition; it is sanitiser output, not raw input.
        { path: `course/html/${urlName}.html`, content: html },
      ],
    };
  }

  // --- Video -------------------------------------------------------------
  if (type === "video") {
    const video = readVideoContent(unit.metadata);
    const ref = video?.youtubeRef?.trim() ?? "";
    if (ref === "") {
      return placeholder(urlName, unit, "video_missing_ref", "The video had no YouTube reference.");
    }
    return {
      tag: "video",
      urlName,
      kind: "video",
      warning: null,
      files: [
        {
          path: `course/video/${urlName}.xml`,
          content: xmlDocument(
            selfClosing("video", {
              url_name: urlName,
              display_name: unit.title,
              youtube_id_1_0: ref,
            }),
          ),
        },
      ],
    };
  }

  // --- MCQ ---------------------------------------------------------------
  if (type === "mcq") {
    const mcq = readMcqContent(unit.metadata);
    const question = mcq?.questions[0];
    if (!mcq || !question) {
      return placeholder(urlName, unit, "invalid_payload", "The MCQ had no exportable question.");
    }
    if (question.correctOptionIds.length !== 1) {
      return placeholder(
        urlName,
        unit,
        "mcq_no_correct_answer",
        "The MCQ question does not have exactly one correct option (single-select only).",
      );
    }
    const correct = question.correctOptionIds[0];
    const choices = question.options
      .map((o) => textElement("choice", { correct: o.id === correct ? "true" : "false" }, o.text))
      .join("");
    const body = element(
      "problem",
      { url_name: urlName, display_name: unit.title },
      element(
        "multiplechoiceresponse",
        {},
        textElement("label", {}, question.prompt) + element("choicegroup", { type: "MultipleChoice" }, choices),
      ),
    );

    // Only the FIRST question survives: an OLX <problem> holding several
    // multiplechoiceresponse blocks would be re-imported by the Day 8 parser as ONE
    // question with every choice merged together — silently wrong. Truncating with a loud
    // warning is honest; merging would not be.
    const warning: ExportWarning | null =
      mcq.questions.length > 1
        ? {
            unitSlug: unit.slug,
            unitTitle: unit.title,
            kind: "mcq_multi_question_truncated",
            message: `Only the first of ${mcq.questions.length} questions was exported; OLX single-select problems carry one question.`,
          }
        : null;

    return {
      tag: "problem",
      urlName,
      kind: "mcq",
      warning,
      files: [{ path: `course/problem/${urlName}.xml`, content: xmlDocument(body) }],
    };
  }

  // --- Unknown -----------------------------------------------------------
  return placeholder(
    urlName,
    unit,
    "unknown_unit_type",
    `Unit type "${type}" is not supported by this export.`,
  );
}

// ---------------------------------------------------------------------------
// Course walk
// ---------------------------------------------------------------------------

/**
 * Build the whole OLX file set for one credential.
 *
 * Deterministic: url_names derive from slugs (with an index-based fallback and an
 * index-based de-duplicator), never from a uuid, a clock or a random value.
 */
export function mapCredentialToOlx(credential: ExportableCredential): OlxExportPlan {
  const identity = resolveCourseIdentity(credential);
  const files: OlxFile[] = [];
  const warnings: ExportWarning[] = [];
  const counts: ExportCounts = {
    sections: 0,
    subsections: 0,
    units: 0,
    readingUnits: 0,
    videoUnits: 0,
    mcqUnits: 0,
    placeholderUnits: 0,
    warnings: 0,
    files: 0,
  };

  // url_names must be unique per OLX directory. Slugs are unique per node_type, but a
  // fallback or the 80-char cap could still collide, so de-duplicate explicitly.
  const used = new Set<string>();
  const unique = (base: string): string => {
    let name = base;
    let n = 2;
    while (used.has(name)) name = `${base}_${n++}`;
    used.add(name);
    return name;
  };

  const chapterRefs: string[] = [];

  credential.sections.forEach((section, si) => {
    counts.sections += 1;
    const chapterName = unique(toUrlName(section.slug, `chapter_${si + 1}`));
    chapterRefs.push(chapterName);
    const sequentialRefs: string[] = [];

    section.subsections.forEach((subsection, ssi) => {
      counts.subsections += 1;
      const seqName = unique(toUrlName(subsection.slug, `sequential_${si + 1}_${ssi + 1}`));
      sequentialRefs.push(seqName);
      const verticalRefs: string[] = [];

      subsection.units.forEach((unit, ui) => {
        counts.units += 1;
        const base = toUrlName(unit.slug, `unit_${si + 1}_${ssi + 1}_${ui + 1}`);
        const blockName = unique(base);
        const rendered = renderUnit(unit, blockName);

        // ONE vertical per unit, holding exactly ONE block -> a 1:1 round trip.
        const verticalName = unique(`${base}_v`);
        verticalRefs.push(verticalName);
        files.push({
          path: `course/vertical/${verticalName}.xml`,
          content: xmlDocument(
            element(
              "vertical",
              { url_name: verticalName, display_name: unit.title },
              selfClosing(rendered.tag, { url_name: rendered.urlName }),
            ),
          ),
        });
        files.push(...rendered.files);

        if (rendered.kind === "reading") counts.readingUnits += 1;
        else if (rendered.kind === "video") counts.videoUnits += 1;
        else if (rendered.kind === "mcq") counts.mcqUnits += 1;
        else counts.placeholderUnits += 1;
        if (rendered.warning) warnings.push(rendered.warning);
      });

      files.push({
        path: `course/sequential/${seqName}.xml`,
        content: xmlDocument(
          element(
            "sequential",
            { url_name: seqName, display_name: subsection.title },
            verticalRefs.map((v) => selfClosing("vertical", { url_name: v })).join(""),
          ),
        ),
      });
    });

    files.push({
      path: `course/chapter/${chapterName}.xml`,
      content: xmlDocument(
        element(
          "chapter",
          { url_name: chapterName, display_name: section.title },
          sequentialRefs.map((s) => selfClosing("sequential", { url_name: s })).join(""),
        ),
      ),
    });
  });

  // Root pointer + course structure.
  files.push({
    path: "course/course.xml",
    content: xmlDocument(
      selfClosing("course", { org: identity.org, course: identity.number, url_name: identity.run }),
    ),
  });
  files.push({
    path: `course/course/${identity.run}.xml`,
    content: xmlDocument(
      element(
        "course",
        { display_name: credential.title, org: identity.org, course: identity.number },
        chapterRefs.map((c) => selfClosing("chapter", { url_name: c })).join(""),
      ),
    ),
  });

  counts.warnings = warnings.length;
  counts.files = files.length;

  return {
    courseKey: identity.key,
    courseOrg: identity.org,
    courseNumber: identity.number,
    courseRun: identity.run,
    courseTitle: credential.title,
    files,
    counts,
    warnings,
  };
}
