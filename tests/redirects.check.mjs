// tests/redirects.check.mjs
// Service-level checks for the redirect resolver skeleton.
//
// Imports the REAL pure resolver core (lib/redirects/validateRedirectTarget.ts:
// validateRedirectTarget / normalizeSourcePath / toResolvedRedirect) and drives
// it against both fabricated rows (safety cases) and the actual `redirects`
// table (round-trip). resolveRedirect() itself is just this pure core plus the
// SELECT mirrored below.
//
// Run with: node --env-file=.env.local tests/redirects.check.mjs
import pg from "pg";
import {
  validateRedirectTarget,
  normalizeSourcePath,
  toResolvedRedirect,
} from "../lib/redirects/validateRedirectTarget.ts";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("ERROR: DATABASE_URL is not set");
  process.exit(1);
}

const client = new pg.Client({ connectionString: databaseUrl });

let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

// Mirrors resolveRedirect(): SELECT active row for old_path, then pure resolve.
async function resolveRedirect(sourcePath) {
  const src = normalizeSourcePath(sourcePath);
  const { rows } = await client.query(
    `SELECT old_path, new_path, redirect_type, is_active
       FROM redirects
      WHERE old_path = $1 AND is_active = true
      LIMIT 1`,
    [src],
  );
  return toResolvedRedirect(rows[0] ?? null, sourcePath);
}

async function main() {
  await client.connect();

  // Self-contained: ensure the demo redirect rows exist (idempotent upsert),
  // so this test does not depend on `npm run seed:redirects` having run.
  await client.query(
    `INSERT INTO redirects (old_path, new_path, redirect_type, is_active) VALUES
       ('/terms', '/tos', 301, true),
       ('/course/advanced-design-of-sustainable-cities',
        '/courses/advanced-design-of-sustainable-cities', 301, true)
     ON CONFLICT (old_path) DO UPDATE
       SET new_path = EXCLUDED.new_path,
           redirect_type = EXCLUDED.redirect_type,
           is_active = EXCLUDED.is_active`,
  );

  console.log("Resolution (DB round-trip):");
  const terms = await resolveRedirect("/terms");
  check("/terms resolves to /tos", !!terms && terms.target === "/tos");
  check("/terms redirect status is 301", !!terms && terms.status === 301);

  const legacyCourse = await resolveRedirect("/course/advanced-design-of-sustainable-cities");
  check(
    "legacy course path resolves to new credential slug",
    !!legacyCourse &&
      legacyCourse.target === "/courses/advanced-design-of-sustainable-cities",
  );

  // Normalization: trailing slash / missing leading slash resolve the same.
  const termsSlash = await resolveRedirect("/terms/");
  check("/terms/ (trailing slash) still resolves to /tos", !!termsSlash && termsSlash.target === "/tos");

  console.log("Unknown paths (no redirect):");
  const unknown = await resolveRedirect("/definitely-not-a-real-path");
  check("unknown path returns null (no redirect)", unknown === null);

  console.log("Safe internal targets are accepted (incl. query/fragment):");
  const safeTargets = [
    "/tos",
    "/courses",
    "/courses/example-course",
    "/courses/some-slug",
    "/programs",
    "/programs?tab=active",
    "/some/path?query=value",
    "/some/path#section",
    "/tos#main",
  ];
  for (const t of safeTargets) {
    check(`validateRedirectTarget accepts ${JSON.stringify(t)}`, validateRedirectTarget(t).ok === true);
  }

  console.log("Unsafe / open-redirect / header-injection targets are rejected:");
  const unsafeTargets = [
    // raw open redirects & schemes
    "//evil.example",
    "///evil.example",
    "http://evil.example",
    "http://evil.example/x",
    "https://evil.example",
    "javascript:alert(1)",
    "data:text/html,test",
    "data:text/html;base64,AAAA",
    "mailto:test@example.com",
    "ftp://evil.example",
    // backslash tricks (literal)
    "\\evil.example",
    "/\\evil.example",
    "/path\\to\\evil",
    "\\\\evil.example",
    // whitespace / control / empty
    "",
    "   ",
    "  /tos  ",
    "/tab\there",
    "/new\nline",
    // encoded open redirects (single-encoded)
    "/%2F%2Fevil.example",
    "/%2f%2fevil.example",
    "/%5C%5Cevil.example",
    "/%5c%5cevil.example",
    // encoded CRLF / header injection
    "/%0d%0aLocation:%20https://evil.example",
    "/%0ASet-Cookie:%20x=y",
    // encoded tab / space / NUL
    "/%09admin",
    "/path%20with%20spaces",
    "/%00",
    // double-encoded open redirect
    "/%252F%252Fevil.example",
    // malformed percent-encoding
    "/%",
    "/%zz",
  ];
  for (const t of unsafeTargets) {
    check(`validateRedirectTarget rejects ${JSON.stringify(t)}`, validateRedirectTarget(t).ok === false);
  }

  // Defense in depth: even if a row somehow held an unsafe target, resolve -> null.
  check(
    "toResolvedRedirect refuses an external target row",
    toResolvedRedirect(
      { old_path: "/x", new_path: "https://evil.example", redirect_type: 301, is_active: true },
      "/x",
    ) === null,
  );
  check(
    "toResolvedRedirect refuses a protocol-relative target row",
    toResolvedRedirect(
      { old_path: "/x", new_path: "//evil.example", redirect_type: 301, is_active: true },
      "/x",
    ) === null,
  );
  check(
    "toResolvedRedirect refuses an encoded open-redirect target row",
    toResolvedRedirect(
      { old_path: "/x", new_path: "/%2F%2Fevil.example", redirect_type: 301, is_active: true },
      "/x",
    ) === null,
  );
  check(
    "toResolvedRedirect refuses an encoded CRLF target row",
    toResolvedRedirect(
      { old_path: "/x", new_path: "/%0d%0aSet-Cookie:%20x=y", redirect_type: 301, is_active: true },
      "/x",
    ) === null,
  );

  console.log("Only 301/302 are honored (307/308 not served yet):");
  check(
    "redirect_type 307 is not honored",
    toResolvedRedirect(
      { old_path: "/x", new_path: "/y", redirect_type: 307, is_active: true },
      "/x",
    ) === null,
  );
  check(
    "inactive row is not honored",
    toResolvedRedirect(
      { old_path: "/x", new_path: "/y", redirect_type: 301, is_active: false },
      "/x",
    ) === null,
  );

  console.log("");
  if (failures > 0) {
    console.error(`${failures} redirect check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log("All redirect checks PASSED.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
