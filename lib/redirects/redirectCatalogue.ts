// Day 9 — legacy URL catalogue, derived from the REAL Day 0 URL audit.
//
// PROVENANCE. Every entry below comes from a live, anonymous HTTP audit of
// https://boostmyskills.eu performed on 2026-06-30 and recorded in:
//   D:\boostmyskillsmain\audit\03_system_audit\public-pages-and-links-codex-audit.md
//   D:\boostmyskillsmain\audit\03_system_audit\public-pages-and-links-audit.md
//   D:\boostmyskillsmain\audit\03_system_audit\current-openedx-system-data-map-codex-audit.md
//   D:\boostmyskillsmain\audit\03_system_audit\certificate-generation-codex-browser-audit.md (section 16)
// and is required by Scope Documents\BoostMySkills_Project_Scope_Document_Final.docx section 9.
//
// NOTHING HERE IS INVENTED. This module is the *evidence*, not the mapping: it records
// which legacy URLs exist. It deliberately does NOT hard-code a target for course or
// programme URLs, because the legacy-course -> Micro-Credential decision does not exist
// yet (blockers B4/B5 in docs/ai-findings/day9_start_review.md). Targets are resolved at
// import time against the database by lib/redirects/redirectImporter.ts, which maps ONLY
// when a real, effectively-visible node matches, and reports everything else as
// unresolved rather than guessing.
//
// SOURCE DATA QUALITY: the audit .md contains double-encoded UTF-8 (e.g. "UniversitÃ©"
// for "Université"). `organisation` values below were repaired by re-interpreting the
// code points as latin1 bytes and decoding them as UTF-8 — deterministic and lossless.
// Course *names* were unaffected, so the title-matching key is untouched by this repair.
//
// PURE: types + data only, no value imports, so the node test runner imports it directly
// as real code (same discipline as lib/redirects/validateRedirectTarget.ts).

/** A public route the legacy site serves and the new platform must keep working. */
export interface LegacyPublicRoute {
  path: string;
  /** Observed live status on 2026-06-30. */
  observed: "200" | "redirect";
  /** True when this application already serves an equivalent page. */
  existsHere: boolean;
  note: string;
}

/** A legacy Open edX course "about" URL. */
export interface LegacyCourseUrl {
  courseKey: string;
  courseName: string;
  organisation: string;
}

/** A legacy (login-protected) programme dashboard URL. */
export interface LegacyProgrammeUrl {
  uuid: string;
  title: string;
  code: string;
}

/** A legal alias — a Scope section 9 convenience, not a preserved legacy URL. */
export interface LegalAlias {
  from: string;
  to: string;
  /** Live status observed for `from` on the legacy site. */
  legacyStatus: "404" | "200";
  evidence: string;
}

/** A legacy auth entry point that must map to the current auth flow. */
export interface LegacyAuthRoute {
  path: string;
  legacyTarget: string;
  /** Whether the legacy route preserved a `next=` parameter. */
  carriesNext: boolean;
}

// ---------------------------------------------------------------------------
// 1. Public routes that must be preserved (Scope section 9)
// ---------------------------------------------------------------------------

/**
 * `existsHere: false` marks a legacy page this application has NOT built yet. Those are
 * reported as GAPS — they are deliberately NOT redirected anywhere, because inventing a
 * target would send a real visitor to the wrong page.
 */
export const LEGACY_PUBLIC_ROUTES: readonly LegacyPublicRoute[] = [
  { path: "/", observed: "200", existsHere: true, note: "Home. Live title: Free EU Sustainability Courses | BoostMySkills." },
  { path: "/courses", observed: "200", existsHere: true, note: "Catalogue. Highest-value SEO route." },
  { path: "/programs", observed: "redirect", existsHere: true, note: "Legacy redirects /programs -> /programs/; this app serves /programs directly." },
  { path: "/tos", observed: "200", existsHere: true, note: "Website Terms and Conditions (Irish law)." },
  { path: "/about", observed: "200", existsHere: false, note: "GAP: live on legacy, not built in this application yet." },
  { path: "/contact", observed: "200", existsHere: false, note: "GAP: live on legacy (form: first/last name, email, message), not built here yet." },
  { path: "/privacy", observed: "200", existsHere: false, note: "GAP: live on legacy, not built here yet." },
  { path: "/cookie_policy", observed: "200", existsHere: false, note: "GAP: live on legacy, not built here yet." },
  { path: "/honor", observed: "200", existsHere: false, note: "GAP + blocker B7: live on legacy (200) but absent from the Scope section 9 preserve list." },
] as const;

// ---------------------------------------------------------------------------
// 2. Legal aliases (Scope section 9: "Create redirects for legal aliases ... where appropriate")
// ---------------------------------------------------------------------------

/**
 * NOTE both aliases below are **404 on the legacy site** — they are NEW conveniences,
 * not preserved legacy URLs. `/terms` was already seeded on Day 2 and is retained.
 * `/terms-and-conditions` is explicitly named by the Codex audit as an alias to confirm.
 * Both point at /tos, a real public page, so neither can expose hidden content.
 */
export const LEGAL_ALIASES: readonly LegalAlias[] = [
  {
    from: "/terms",
    to: "/tos",
    legacyStatus: "404",
    evidence:
      "current-openedx-system-data-map-codex-audit.md: GET /terms -> 404. Seeded on Day 2 (day2_redirects_seed.sql); retained.",
  },
  {
    from: "/terms-and-conditions",
    to: "/tos",
    legacyStatus: "404",
    evidence:
      "public-pages-and-links-codex-audit.md: 404 on legacy; 'confirm whether to redirect to /tos' (blocker B8).",
  },
] as const;

// ---------------------------------------------------------------------------
// 3. Auth routes
// ---------------------------------------------------------------------------

/**
 * Legacy auth entry points. The legacy targets are EXTERNAL (apps.boostmyskills.eu) and
 * are recorded here only as evidence of where they used to go. Day 9 maps them to this
 * application's own internal auth entry point; an external target is never written to
 * the redirects table (validateRedirectTarget rejects it).
 */
export const LEGACY_AUTH_ROUTES: readonly LegacyAuthRoute[] = [
  { path: "/login", legacyTarget: "https://apps.boostmyskills.eu/authn/login", carriesNext: true },
  { path: "/register", legacyTarget: "https://apps.boostmyskills.eu/authn/register", carriesNext: true },
  { path: "/logout", legacyTarget: "/", carriesNext: false },
  { path: "/reset", legacyTarget: "https://apps.boostmyskills.eu/authn/reset", carriesNext: false },
] as const;

// ---------------------------------------------------------------------------
// 4. Certificate verification
// ---------------------------------------------------------------------------

/**
 * The legacy public verification URL shape — CONFIRMED against a real issued certificate
 * that remained public after logout (certificate-generation-codex-browser-audit.md
 * section 16). This application already serves the SAME shape at
 * /certificates/[certificateUuid], so the URL is PRESERVED, not redirected.
 *
 * No certificate row may ever be redirected away, and NO certificate UUID appears
 * anywhere in this repository (the audit masked them all for learner privacy).
 */
export const LEGACY_CERTIFICATE_PATH_PREFIX = "/certificates";

/** Legacy per-course certificate route — protected on the legacy site; must NOT become public. */
export const LEGACY_PROTECTED_CERTIFICATE_PREFIX = "/certificates/course";

// ---------------------------------------------------------------------------
// 5. Legacy course about URLs — 80 real entries
// ---------------------------------------------------------------------------

/** Live pattern: https://boostmyskills.eu/courses/<courseKey>/about (80 checked, 80 public, 0 protected). */
export function legacyCourseAboutPath(courseKey: string): string {
  return `/courses/${courseKey}/about`;
}

/** The one test/dummy course the audit flagged — not preserved without confirmation (blocker B6). */
export const TEST_COURSE_KEY = "course-v1:Tesst+T101+1999_T1";

export const LEGACY_COURSE_URLS: readonly LegacyCourseUrl[] = [
  { courseKey: "course-v1:3OC+MC05_RESSKILL+2026_T2", courseName: "Innovation Management for Energy Transition", organisation: "3OC" },
  { courseKey: "course-v1:3OC+MC05_SHERLOCK+2025_T02", courseName: "Systemic Design For Energy Retrofitting", organisation: "Three O'Clock" },
  { courseKey: "course-v1:Artemat+MC10_RES4CITY+2025_T01", courseName: "Serious Game", organisation: "Artemat" },
  { courseKey: "course-v1:Artemat+MC12_RESSKILL+2026_T2", courseName: "Role Play Game for Environmental Sustainability", organisation: "Artemat" },
  { courseKey: "course-v1:CECOLAB+MC08_SHERLOCK+2025_T2", courseName: "Life Cycle Analysis in Construction", organisation: "Collaborative Laboratory towards Circular Economy" },
  { courseKey: "course-v1:CECOLAB+MC09_SHERLOCK+2025_T2", courseName: "Circular Economy in the Built Environment", organisation: "Collaborative Laboratory towards Circular Economy" },
  { courseKey: "course-v1:COSS+MC01_COSS+2026_T1", courseName: "Carbon Neutrality and ESG", organisation: "Convergence and Open Sharing System (COSS)" },
  { courseKey: "course-v1:CREARA+MC13_SHERLOCK+2025_T2", courseName: "Business Model for Energy Efficiency in Buildings", organisation: "CREARA Consultores SL" },
  { courseKey: "course-v1:DTU+MC27v1+2024_01", courseName: "How Sustainable is your City?", organisation: "Technical University of Denmark" },
  { courseKey: "course-v1:DTU+MC28v1+2024_01", courseName: "Sustainable Development Goals for Cities", organisation: "Technical University of Denmark" },
  { courseKey: "course-v1:DTU+MC29v1+2024_01", courseName: "Introduction to Industrial Organization", organisation: "Technical University of Denmark" },
  { courseKey: "course-v1:DTU+MC30v1+2024_01", courseName: "Urban Renewable Energy: Decision Making Methodologies", organisation: "Technical University of Denmark" },
  { courseKey: "course-v1:DTU+MC31v1+2024_01", courseName: "Energy Justice and Poverty", organisation: "Technical University of Denmark" },
  { courseKey: "course-v1:DTU+MC32v1+2024_01", courseName: "Social Acceptance of Technologies", organisation: "Technical University of Denmark" },
  { courseKey: "course-v1:EELI+VET02_RESSKILL+2026_T2", courseName: "Smart Energy Systems in Building Construction", organisation: "EELI" },
  { courseKey: "course-v1:EELI+VET03_RESSKILL+2026_T2", courseName: "Professional English", organisation: "EELI" },
  { courseKey: "course-v1:EPTA+MC03_SHERLOCK+2025_T02", courseName: "Environmental Social Governance Finance", organisation: "EPTA PRIME S.R.L" },
  { courseKey: "course-v1:EPTA+MC12_SHERLOCK+2025_T2", courseName: "Communication Strategies with Financial Institutions", organisation: "EPTA PRIME S.R.L" },
  { courseKey: "course-v1:FINNOVA+MC08_RESSKILL+2026_T2", courseName: "Project Management for Sustainability", organisation: "FINNOVA" },
  { courseKey: "course-v1:HU+MC39v1+2024_01", courseName: "Biogas Systems for Climate Transition", organisation: "Halmstad University" },
  { courseKey: "course-v1:HU+MC40v1+2024_01", courseName: "Circular Economy for Sustainable Cities", organisation: "Halmstad University" },
  { courseKey: "course-v1:HU+MC41v1+2024_01", courseName: "Management of Innovation Projects", organisation: "Halmstad University" },
  { courseKey: "course-v1:HU+MC42v1+2024_01", courseName: "Small Scale Wind Power", organisation: "Halmstad University" },
  { courseKey: "course-v1:HU+MC43v1+2024_01", courseName: "Gender Mainstreaming and Intersectionality", organisation: "Halmstad University" },
  { courseKey: "course-v1:HU+MC44v1+2024_01", courseName: "Sustainable Business Models", organisation: "Halmstad University" },
  { courseKey: "course-v1:INCOMA+SC01_SHERLOCK+2025_T2", courseName: "Info Course on Energy Efficiency in Buildings", organisation: "International Consulting and Mobility Agency S.R.L." },
  { courseKey: "course-v1:INCOMA_EELI+VET01+2025_T2", courseName: "Energy Efficiency in Buildings for VET Up-Skilling", organisation: "Koundouraki - Rodopoulou O.E." },
  { courseKey: "course-v1:LEI+MC02_SHERLOCK+2025_T2", courseName: "Decision-making towards a Sustainable City", organisation: "Lietuvos Energetikos Institutas" },
  { courseKey: "course-v1:NUIM+MC01v1+2024_01", courseName: "Enacting a Circular Economy", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:NUIM+MC02v1+2024_01", courseName: "Introduction to Sustainable Finance", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:NUIM+MC03v1+2024_01", courseName: "Tools, Strategies and Trends in Sustainable Finance", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:NUIM+MC04v1+2024_01", courseName: "Investing in Sustainability", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:NUIM+MC05v1+2024_01", courseName: "Climate Risk and Climate Investing", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:NUIM+MC06v1+2024_01", courseName: "Data Analytics for the Energy Sector", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:NUIM+MC06_RESSKILL+2026_T2", courseName: "DataSpaces for Energy Communities", organisation: "NUIM" },
  { courseKey: "course-v1:NUIM+MC07_RESSKILL+2026_T2", courseName: "Introduction to Energy Management", organisation: "NUIM" },
  { courseKey: "course-v1:NUIM+MC11_SHERLOCK+2025_T2", courseName: "Green Infrastructure Finance", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:NUIM+MCSCE+2025_T02", courseName: "Sustainability, Circular Economy and ESG Investing", organisation: "National University of Ireland Maynooth" },
  { courseKey: "course-v1:STUBA+MC06_SHERLOCK+2025_T2", courseName: "Energy Auditing of Buildings", organisation: "Slovenska Technicka Univerzita V Bratislave" },
  { courseKey: "course-v1:STUBA+MC14_SHERLOCK+2025_T2", courseName: "Energy Performance Contracting (EPC)", organisation: "Slovenska Technicka Univerzita V Bratislave" },
  { courseKey: "course-v1:Tesst+T101+1999_T1", courseName: "Test", organisation: "Tesst" },
  { courseKey: "course-v1:TUC+MC07_SHERLOCK+2025_T2", courseName: "Incorporation of Natural Materials in Energy Renovation of Buildings", organisation: "Polytechneio Kritis" },
  { courseKey: "course-v1:TUC+MC09_RESSKILL+2026_T2", courseName: "PV Integration in Shading Systems", organisation: "TUC" },
  { courseKey: "course-v1:TUC+VET01_RESSKILL+2026_T2", courseName: "Environmental Certification and Assessment of Communities and Buildings", organisation: "TUC" },
  { courseKey: "course-v1:UCOI+MC11v1+2024_01", courseName: "Energy Utilisation and Storage", organisation: "University of Coimbra" },
  { courseKey: "course-v1:UCOI+MC12v1+2024_01", courseName: "Thermal Simulation of Buildings", organisation: "University of Coimbra" },
  { courseKey: "course-v1:UCOI+MC13v1+2024_01", courseName: "Advanced Modelling of Buildings and Energy Systems", organisation: "University of Coimbra" },
  { courseKey: "course-v1:UCOI+MC14v1+2024_01", courseName: "Energy Strategy and Energy Transition", organisation: "University of Coimbra" },
  { courseKey: "course-v1:UCOI+MC15v1+2024_01", courseName: "Energy Management and Smart Communities", organisation: "University of Coimbra" },
  { courseKey: "course-v1:UCOI+MC16v1+2024_01", courseName: "Energy Policy", organisation: "University of Coimbra" },
  { courseKey: "course-v1:UGA+MC33v1+2024_01", courseName: "Hydrogen Technologies for Urban Areas", organisation: "Université Grenoble Alpes" },
  { courseKey: "course-v1:UGA+MC34v1+2024_01", courseName: "Decision-Making for Energy Projects under Uncertainty", organisation: "Université Grenoble Alpes" },
  { courseKey: "course-v1:UGA+MC35v1+2024_01", courseName: "Strategic Behaviour in Energy Markets: Options and Games", organisation: "Université Grenoble Alpes" },
  { courseKey: "course-v1:UGA+MC36v1+2024_01", courseName: "Energy Policy and Flexible Technologies", organisation: "Université Grenoble Alpes" },
  { courseKey: "course-v1:UGA+MC37v1+2024_01", courseName: "Renewable Energy Investments", organisation: "Université Grenoble Alpes" },
  { courseKey: "course-v1:UNICAMP+MC01_SHERLOCK+2025_T02", courseName: "Basics of Energy Efficiency", organisation: "Università Degli Studi Della Campania Luigi Vanvitelli" },
  { courseKey: "course-v1:UNICAMP+MC03_RESSKILL+2026_T2", courseName: "Solar Systems Integration", organisation: "UNICAMP" },
  { courseKey: "course-v1:UNICAMP+MC04_RESSKILL+2026_T2", courseName: "Thermal Measurements", organisation: "UNICAMP" },
  { courseKey: "course-v1:UNICAMPANIA-UNIPARTHENOPE-SRIE+MC01_STREACS+2026_T2", courseName: "Analysis of Energy Demand and Carbon Emissions", organisation: "UNICAMPANIA-UNIPARTHENOPE-SRIE" },
  { courseKey: "course-v1:UNIGE+MC01_RESSKILL+2026_T2", courseName: "Heat Pumps and District Heating in Urban Areas", organisation: "UNIGE" },
  { courseKey: "course-v1:UNIGE+MC10_SHERLOCK+2025_T2", courseName: "Energy Consumption in Buildings", organisation: "Università di Genova" },
  { courseKey: "course-v1:UNIGE+MC2_RESSKILL+2026_T2", courseName: "Energy Flexibility", organisation: "UNIGE" },
  { courseKey: "course-v1:UNIGE-UNICP+MC02_STREACS+2026_T2", courseName: "Energy Security Assessment and Evaluation", organisation: "UNIGE-UNICP" },
  { courseKey: "course-v1:UNIPAR+MC07v1+2024_01", courseName: "Analysis of Energy Consumption", organisation: "Università degli Studi di Napoli Parthenope" },
  { courseKey: "course-v1:UNIPAR+MC08v1+2024_01", courseName: "Case Studies in Energy Management", organisation: "Università degli Studi di Napoli Parthenope" },
  { courseKey: "course-v1:UNIPAR+MC09v1+2024_01", courseName: "Energy Markets", organisation: "Università degli Studi di Napoli Parthenope" },
  { courseKey: "course-v1:UNIPARTHENOPE+MC15_SHERLOCK+2025_T2", courseName: "Probabilistic Approach for Energy Efficiency Evaluation", organisation: "Università degli Studi di Napoli Parthenope" },
  { courseKey: "course-v1:UNISS+MC22v1+2024_01", courseName: "Fundamentals of Energy Systems", organisation: "Università degli studi di Sassari" },
  { courseKey: "course-v1:UNISS+MC23v1+2024_01", courseName: "Introduction to Renewable Energies", organisation: "Università degli studi di Sassari" },
  { courseKey: "course-v1:UNISS+MC24v1+2024_01", courseName: "Urban Metabolism Strategies", organisation: "Università degli studi di Sassari" },
  { courseKey: "course-v1:UNISS+MC25v1+2024_01", courseName: "Digital Payments and Smart City Platforms", organisation: "Università degli studi di Sassari" },
  { courseKey: "course-v1:UNISS+MC26v2+2024_01", courseName: "Understanding Critical Raw Materials", organisation: "Università degli studi di Sassari" },
  { courseKey: "course-v1:UPV+MC10_RESSKILL+2026_T2", courseName: "Renewable Energy Communities in Cities", organisation: "UPV" },
  { courseKey: "course-v1:UPV+MC11_RESSKILL+2026_T2", courseName: "Decarbonisation of Energy in the Residential Sector", organisation: "UPV" },
  { courseKey: "course-v1:UPV+MC17v1+2024_01", courseName: "Decarbonisation of Thermal Energy", organisation: "Universitat Politècnica de València" },
  { courseKey: "course-v1:UPV+MC18v1+2024_01", courseName: "Efficient Building Techniques", organisation: "Universitat Politècnica de València" },
  { courseKey: "course-v1:UPV+MC19v1+2024_01", courseName: "Energy Communities Implementation in the Urban Environment", organisation: "Universitat Politècnica de València" },
  { courseKey: "course-v1:UPV+MC20v1+2024_01", courseName: "Positive Energy Districts", organisation: "Universitat Politècnica de València" },
  { courseKey: "course-v1:UPV+MC21v1+2024_01", courseName: "Tools for City Decarbonisation", organisation: "Universitat Politècnica de València" },
  { courseKey: "course-v1:VMU+MC04_SHERLOCK+2025_T02", courseName: "Advertising and Public Relations in the Energy Sector", organisation: "Vytauto Didziojo Universitetas" },
] as const;

// ---------------------------------------------------------------------------
// 6. Legacy programme dashboard URLs — 13 real entries
// ---------------------------------------------------------------------------

/**
 * Live pattern: https://boostmyskills.eu/dashboard/programs/<uuid> — ALL 13 are
 * login-PROTECTED (302 -> apps.boostmyskills.eu/authn/login?next=...), and the legacy
 * login target normalises `next` to a TRAILING SLASH. There is no public
 * /programs/<uuid> route on the legacy site — the brief's assumed shape does not exist.
 *
 * Every row is marked "Confirm with employer" by the audit: whether these UUID URLs were
 * shared externally is unanswerable without analytics/Search Console (blocker B5).
 */
export function legacyProgrammeDashboardPath(uuid: string): string {
  return `/dashboard/programs/${uuid}`;
}

export const LEGACY_PROGRAMME_URLS: readonly LegacyProgrammeUrl[] = [
  { uuid: "a29219f6-3563-4715-bd02-29cd5ea48bdf", title: "Sustainable Energy Technologies and Strategies in Urban Environments", code: "MP1 | RES4CITY" },
  { uuid: "3a94b30f-327f-4bc9-ad4a-2211b8328056", title: "Decarbonization Strategies and Social Innovation for Cities and Communities", code: "MP2 | RES4CITY" },
  { uuid: "da46bcc5-008f-49ab-84ba-102f66cbd7b0", title: "Advanced Design of Sustainable Cities", code: "MP3 | RES4CITY" },
  { uuid: "ca9c4d3f-1540-46b1-955f-b57163377987", title: "Business Strategies for a Sustainable Urban Transition", code: "MP4 | RES4CITY" },
  { uuid: "bc929274-01b2-4687-a38c-a9d61bba607f", title: "Sustainability by Design: Developing a Resilient Built Environment", code: "MP5 | RES4CITY" },
  { uuid: "a4611b4e-caa4-4012-8962-b9f4d5629b0d", title: "Innovation in the Urban Energy Sector: Strategies and Management", code: "MP6 | RES4CITY" },
  { uuid: "1b7abbbe-ef14-45f4-9dce-92f92090c297", title: "Sustainable Energy Solutions for Cities: Policy and Implementation Strategies", code: "MP7 | RES4CITY" },
  { uuid: "6aa09c6c-484c-43a0-97fa-1cc0ec58ca07", title: "Sustainable Finance and Energy Transition in Cities", code: "MP8 | RES4CITY" },
  { uuid: "c95ce00f-8204-4f6c-9281-b92097256464", title: "Building Energy Renovation Financing", code: "MP01 | SHERLOCK" },
  { uuid: "581037c4-ff3e-46f2-bb9e-d6305e8e168d", title: "Energy Efficiency in the Building Sector", code: "MP02 | SHERLOCK" },
  { uuid: "4584ae39-5319-4da8-ae5c-be3c43238953", title: "Energy Management and Digitalisation in Urban Districts Curriculum - Technical Design and Optimisation", code: "MP01 | RESSKILL" },
  { uuid: "3d60b074-b6a0-4dee-b923-9d8cf3af49cb", title: "Energy Management and Digitalisation in Urban Districts Curriculum - Energy Management and Innovation", code: "MP02 | RESSKILL" },
  { uuid: "de08ee9f-18af-4e47-9093-75bcf1b7e848", title: "Renewable Energy and Smart Energy Integration in Building Construction", code: "MP03 | RESSKILL" },
] as const;

// ---------------------------------------------------------------------------
// 7. Matching key
// ---------------------------------------------------------------------------

/**
 * The ONLY key used to match a legacy course/programme to a node in this database.
 *
 * Deliberately EXACT (after trimming, lowercasing and collapsing internal whitespace) —
 * no fuzzy/partial matching, because a near-match is a guess and a wrong course redirect
 * sends a real learner to the wrong course.
 *
 * `code` is deliberately NOT a key: the local MP2 fixture is "Urban Mobility Transitions"
 * while audit MP2 is "Decarbonization Strategies and Social Innovation for Cities and
 * Communities" — matching on code alone would produce a WRONG mapping.
 */
export function normaliseTitleKey(value: string): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}
