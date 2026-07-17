// Admin OLX export — server-action boundary.
//
// The service itself is covered by olx-export + olx-export-integration. What is tested here
// is the thing that decides WHERE AN ADMIN LANDS and, more importantly, that the actor id
// handed to the service is the server-verified one — never anything read from the form.
//
// NO QUERY IS MADE: requireAdmin and runExport are both injected, so nothing here touches a
// database. It still runs with --env-file because the module under test imports
// requireAdmin -> adminAccess -> db/pool, and the pool is constructed at module load and
// throws without DATABASE_URL. That is a property of the house action pattern (the same is
// true of adminActions/importActions), not of this test.
//
// Run: node --env-file=.env.local --import tsx tests/olx-export-actions.check.mts

import { performOlxExport, type OlxExportActionDeps } from "@/lib/olx/export/exportActions";
import type { AdminResult } from "@/lib/admin/content/types";
import type { RunExportResult } from "@/lib/olx/export/types";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

const ADMIN_ID = "11111111-1111-1111-1111-111111111111";
const CRED_ID = "22222222-2222-2222-2222-222222222222";
const JOB_ID = "33333333-3333-3333-3333-333333333333";

function summary(over: Partial<RunExportResult["summary"]> = {}): RunExportResult["summary"] {
  return {
    credentialId: CRED_ID,
    credentialSlug: "a-course",
    credentialTitle: "A Course",
    credentialCode: "MC01",
    publicationStatus: "published",
    visibility: "visible",
    courseKey: "course-v1:BMS+MC01+2024",
    archiveFileId: "44444444-4444-4444-4444-444444444444",
    archiveFilename: "olx-export-a-course.tar.gz",
    archiveBytes: 2048,
    archiveSha256: "abc",
    counts: null,
    warnings: [],
    selfCheck: null,
    failureReason: null,
    ...over,
  };
}

/** Records what the service was actually called with. */
function deps(
  result: AdminResult<RunExportResult>,
  seen: { actorId?: string | null; idOrSlug?: string; revalidated: string[] },
): OlxExportActionDeps {
  return {
    requireAdmin: async () =>
      ({ id: ADMIN_ID, email: "a@b.test", displayName: "Ada", role: "admin" }) as never,
    runExport: async (actorId, idOrSlug) => {
      seen.actorId = actorId;
      seen.idOrSlug = idOrSlug;
      return result;
    },
    revalidate: (p) => seen.revalidated.push(p),
  };
}

function form(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

const ok: AdminResult<RunExportResult> = {
  ok: true,
  value: { jobId: JOB_ID, status: "succeeded", summary: summary() },
};

// ---------------------------------------------------------------------------
console.log("A successful export lands on its job:");
{
  const seen = { revalidated: [] as string[] };
  const r = await performOlxExport(form({ credentialId: CRED_ID }), deps(ok, seen));
  check("redirects to the job page", r.redirectTo === `/admin/exports/${JOB_ID}`);
  check("the credential id reaches the service", seen.idOrSlug === CRED_ID);
  check("the list is revalidated", seen.revalidated.includes("/admin/exports"));
  check("the job page is revalidated", seen.revalidated.includes(`/admin/exports/${JOB_ID}`));
}

// ---------------------------------------------------------------------------
console.log("");
console.log("The actor is the SERVER-verified admin, never the form:");
{
  const seen = { revalidated: [] as string[] };
  // A caller stuffing an actor/role into the form must not influence authorization.
  await performOlxExport(
    form({ credentialId: CRED_ID, actorId: "99999999-9999-9999-9999-999999999999", role: "admin" }),
    deps(ok, seen),
  );
  check("actor comes from requireAdmin(), not the form", seen.actorId === ADMIN_ID);
  check("a form-supplied actorId is ignored entirely", seen.actorId !== "99999999-9999-9999-9999-999999999999");
}

// ---------------------------------------------------------------------------
console.log("");
console.log("A FAILED export is still a job the admin can read (not a form error):");
{
  const failed: AdminResult<RunExportResult> = {
    ok: true,
    value: {
      jobId: JOB_ID,
      status: "failed",
      summary: summary({ failureReason: "Self-check failed.", archiveFileId: null }),
    },
  };
  const seen = { revalidated: [] as string[] };
  const r = await performOlxExport(form({ credentialId: CRED_ID }), deps(failed, seen));
  check("a failed export lands on the job page, not back on the form", r.redirectTo === `/admin/exports/${JOB_ID}`);
}

// ---------------------------------------------------------------------------
console.log("");
console.log("Refusals go back to the form with a code:");
{
  const seen = { revalidated: [] as string[] };
  const r = await performOlxExport(form({}), deps(ok, seen));
  check("no selection -> invalid_input", r.redirectTo === "/admin/exports/new?err=invalid_input");
  check("the service is never called without a selection", seen.idOrSlug === undefined);
  check("nothing is revalidated on a refusal", seen.revalidated.length === 0);

  const blank = { revalidated: [] as string[] };
  const rb = await performOlxExport(form({ credentialId: "   " }), deps(ok, blank));
  check("a whitespace-only selection is rejected", rb.redirectTo === "/admin/exports/new?err=invalid_input");
  check("a whitespace-only selection never reaches the service", blank.idOrSlug === undefined);

  const nf = { revalidated: [] as string[] };
  const rn = await performOlxExport(
    form({ credentialId: CRED_ID }),
    deps({ ok: false, code: "not_found" }, nf),
  );
  check("not_found -> back to the form", rn.redirectTo === "/admin/exports/new?err=not_found");

  const fb = { revalidated: [] as string[] };
  const rf = await performOlxExport(
    form({ credentialId: CRED_ID }),
    deps({ ok: false, code: "forbidden" }, fb),
  );
  check("forbidden -> back to the form", rf.redirectTo === "/admin/exports/new?err=forbidden");
  check("a refused export revalidates nothing", fb.revalidated.length === 0);
}

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} olx-export-actions check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} olx-export-actions checks PASSED.`);
