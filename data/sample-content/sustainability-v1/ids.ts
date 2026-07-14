// Deterministic ids for the sample pack.
//
// The repo's seed convention is fixed, readable UUIDs with a type-prefixed first
// group (a0=project, b0=programme, c0=credential, d0=section, e0=subsection,
// f0=unit — see db/seeds/day1_seed.sql and day3_units_seed.sql). This pack keeps
// that convention and adds a `5` in the second nibble to carve out a private,
// collision-free block: a5/b5/c5/d5/e5/f5. Existing seeds only ever use `0`.
//
// Determinism is what makes the seed idempotent: the same credential always gets
// the same uuid, so `ON CONFLICT (id) DO NOTHING` makes a second run a no-op
// rather than a duplicate. lib/admin/content/validators.ts:isUuid is shape-only
// (8-4-4-4-12 hex), precisely so readable seed ids like these remain valid.

const pad = (n: number, width: number): string => String(n).padStart(width, "0");

/** a5000000-0000-0000-0000-0000000000NN */
export const projectId = (n: number): string =>
  `a5000000-0000-0000-0000-${pad(n, 12)}`;

/** b5000000-0000-0000-0000-0000000000NN */
export const programmeId = (n: number): string =>
  `b5000000-0000-0000-0000-${pad(n, 12)}`;

/** c5000000-0000-0000-0000-0000000000NN */
export const credentialId = (n: number): string =>
  `c5000000-0000-0000-0000-${pad(n, 12)}`;

/** d5000000-…-00000000CCSS  (credential CC, section SS) */
export const sectionId = (cred: number, section: number): string =>
  `d5000000-0000-0000-0000-${"0".repeat(8)}${pad(cred, 2)}${pad(section, 2)}`;

/** e5000000-…-00000000CCSS  (subsection numbered with its parent section) */
export const subsectionId = (cred: number, section: number): string =>
  `e5000000-0000-0000-0000-${"0".repeat(8)}${pad(cred, 2)}${pad(section, 2)}`;

/** f5000000-…-000000CCSSUU  (credential CC, section SS, unit UU within that section) */
export const unitId = (cred: number, section: number, unit: number): string =>
  `f5000000-0000-0000-0000-${"0".repeat(6)}${pad(cred, 2)}${pad(section, 2)}${pad(unit, 2)}`;
