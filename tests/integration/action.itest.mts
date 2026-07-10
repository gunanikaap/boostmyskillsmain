// Production-module integration test: the server-action LOGIC boundary
// (lib/enrollments/enrolActions.ts). Invokes the REAL action logic with the real
// enrolment services; only the authenticated-user resolver and revalidate hook
// are injected (both are trusted server dependencies). Proves identity is
// server-derived, a malicious FormData userId is ignored, anonymous is denied,
// targets are validated, errors map safely, and the route is revalidated.
//
// Run: node --env-file=.env.local --import tsx tests/integration/action.itest.mts

import {
  performCredentialEnrolment,
  performProgrammeEnrolment,
  defaultCredentialDeps,
  defaultProgrammeDeps,
} from "@/lib/enrollments/enrolActions";
import type { CurrentUser } from "@/lib/auth/types";
import { check, section, summarize, createFixture, countEnrollments, closePool } from "./harness.mts";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

async function main(): Promise<void> {
  const fx = await createFixture();
  const learner: CurrentUser = {
    id: fx.learnerId,
    email: `it-learner-${fx.tag}@boostmyskills.test`,
    displayName: `IT Learner ${fx.tag}`,
    role: "learner",
    isActive: true,
    provider: "local",
  };
  try {
    section("Anonymous is denied at the action boundary:");
    let enrolCalled = false;
    const anon = await performCredentialEnrolment(form({ slug: fx.credentialSlug }), {
      ...defaultCredentialDeps,
      getUser: async () => null,
      enrol: async () => {
        enrolCalled = true;
        return { ok: true };
      },
      revalidate: () => {},
    });
    check("anonymous redirected to /local-auth", anon.redirectTo === "/local-auth");
    check("enrolment service NOT called for anonymous", enrolCalled === false);

    section("Identity is server-derived; malicious FormData userId is ignored:");
    const revalidated: string[] = [];
    let enrolledUserId: string | null = null;
    const result = await performCredentialEnrolment(
      // Malicious userId for another learner is present in the form.
      form({ slug: fx.credentialSlug, userId: fx.otherLearnerId }),
      {
        ...defaultCredentialDeps,
        getUser: async () => learner,
        enrol: async (userId, targetId) => {
          enrolledUserId = userId;
          return defaultCredentialDeps.enrol(userId, targetId);
        },
        revalidate: (p) => revalidated.push(p),
      },
    );
    check("service invoked with the AUTHENTICATED user id", enrolledUserId === fx.learnerId);
    check("malicious form userId was NOT used", enrolledUserId !== fx.otherLearnerId);
    check("real enrolment row created for authenticated learner", (await countEnrollments(fx.learnerId, fx.credentialId)) === 1);
    check("no row created for the malicious userId", (await countEnrollments(fx.otherLearnerId, fx.credentialId)) === 0);
    check("redirect signals success", result.redirectTo.endsWith("?enrol=success"));
    check("route revalidated after success (/account/learning)", revalidated.includes("/account/learning"));
    check("course route revalidated after success", revalidated.some((p) => p.startsWith("/courses/")));

    section("Invalid target slug is validated and mapped to safe feedback:");
    const badTarget = await performCredentialEnrolment(form({ slug: "does-not-exist-xyz" }), {
      ...defaultCredentialDeps,
      getUser: async () => learner,
      revalidate: () => {},
    });
    check("unknown target -> ?enrol=error (no crash)", badTarget.redirectTo.endsWith("?enrol=error"));

    section("Domain/DB errors map to safe feedback, not a thrown crash:");
    const errMapped = await performCredentialEnrolment(form({ slug: fx.credentialSlug }), {
      ...defaultCredentialDeps,
      getUser: async () => learner,
      resolveTarget: async () => ({ id: fx.credentialId }),
      enrol: async () => {
        throw new Error("simulated DB failure");
      },
      revalidate: () => {},
    });
    check("thrown service error -> ?enrol=error", errMapped.redirectTo.endsWith("?enrol=error"));

    section("Programme registration action boundary (real fan-out):");
    const progRevalidated: string[] = [];
    const prog = await performProgrammeEnrolment(form({ slug: fx.programmeSlug, userId: fx.otherLearnerId }), {
      ...defaultProgrammeDeps,
      getUser: async () => learner,
      revalidate: (p) => progRevalidated.push(p),
    });
    check("programme registration success redirect", prog.redirectTo.endsWith("?enrol=success"));
    check("programme enrolment row for authenticated learner", (await countEnrollments(fx.learnerId, fx.programmeId)) === 1);
    check("fan-out credential row for authenticated learner", (await countEnrollments(fx.learnerId, fx.credentialId)) === 1);
    check("no programme row for malicious userId", (await countEnrollments(fx.otherLearnerId, fx.programmeId)) === 0);
    check("programme route revalidated", progRevalidated.some((p) => p.startsWith("/programs/")));

    section("Anonymous denied for programme action too:");
    const progAnon = await performProgrammeEnrolment(form({ slug: fx.programmeSlug }), {
      ...defaultProgrammeDeps,
      getUser: async () => null,
      revalidate: () => {},
    });
    check("anonymous programme redirected to /local-auth", progAnon.redirectTo === "/local-auth");
  } finally {
    await fx.cleanup();
    await closePool();
  }
  summarize("action-boundary integration");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
