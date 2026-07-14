// "BoostMySkills Sustainability Catalogue — Version 1".
//
// The manifest is the single source of truth for the pack. Both the seed
// (scripts/seed-sample-content.mts) and the verifier (scripts/verify-sample-content.mts)
// read THIS, so the database can never drift from what was reviewed here — and a
// pure-data test suite (tests/sample-content.check.mts) can check the whole pack
// without a database.

import { SAMPLE_PACK_ID, SAMPLE_PACK_VERSION, type SamplePack } from "./types";
import { PROJECTS } from "./projects";
import { PROGRAMMES } from "./programmes";

import { MC01 } from "./credentials/mc01-sustainability-foundations";
import { MC02 } from "./credentials/mc02-climate-literacy";
import { MC03 } from "./credentials/mc03-circular-economy";
import { MC04 } from "./credentials/mc04-sustainable-procurement";
import { MC05 } from "./credentials/mc05-energy-efficiency";
import { MC06 } from "./credentials/mc06-waste-water-resources";
import { MC07 } from "./credentials/mc07-esg-data-reporting";
import { MC08 } from "./credentials/mc08-green-digital-practices";
import { MC09 } from "./credentials/mc09-sustainable-project-management";
import { MC10 } from "./credentials/mc10-behaviour-change";

export const CREDENTIALS = [
  MC01,
  MC02,
  MC03,
  MC04,
  MC05,
  MC06,
  MC07,
  MC08,
  MC09,
  MC10,
];

export const SAMPLE_PACK: SamplePack = {
  packId: SAMPLE_PACK_ID,
  packVersion: SAMPLE_PACK_VERSION,
  projects: PROJECTS,
  credentials: CREDENTIALS,
  programmes: PROGRAMMES,
};

// Re-exported EXPLICITLY rather than via `export *`: under tsx/ESM a star-export
// does not reliably carry runtime constants through the barrel, and the values
// below (not just the types) are imported by the seed, the verifier and the tests.
export {
  SAMPLE_PACK_ID,
  SAMPLE_PACK_VERSION,
  SAMPLE_PACK_MARKER,
  SAMPLE_PASS_MARK,
  SAMPLE_ATTEMPT_LIMIT,
  ORGANISATION,
  AUTHOR,
  PROJECT_CODE,
} from "./types";
export type {
  SamplePack,
  ProjectDef,
  CredentialDef,
  ProgrammeDef,
  SectionDef,
  SubsectionDef,
  UnitDef,
  ReadingUnitDef,
  McqUnitDef,
  McqQuestionDef,
} from "./types";
export { PROJECTS } from "./projects";
export { PROGRAMMES } from "./programmes";
