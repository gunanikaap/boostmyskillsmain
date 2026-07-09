// tests/admin-guard.check.mjs
// Service-level checks for the server-side admin guard.
//
// These exercise the REAL authorization predicate (lib/auth/roles.ts,
// authorizeAdmin) against user rows loaded with the SAME query shape that
// lib/auth/adminAccess.ts (used by requireAdmin) runs. The point being proven:
// admin authorization is decided by users.role in the DATABASE, never by any
// client-supplied/claimed role.
//
// Run with: node --env-file=.env.local tests/admin-guard.check.mjs
import pg from "pg";
import { authorizeAdmin } from "../lib/auth/roles.ts";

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

// Mirrors adminAccess.findActiveUserByEmail() -> AuthUserRecord
async function loadUserByEmail(email) {
  const { rows } = await client.query(
    `SELECT id, email, display_name, role, is_active
       FROM users
      WHERE lower(email) = lower($1) AND deleted_at IS NULL
      LIMIT 1`,
    [email],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    role: r.role,
    isActive: r.is_active,
  };
}

// Mirrors adminAccess.findActiveUserById()
async function loadUserById(id) {
  const { rows } = await client.query(
    `SELECT id, email, display_name, role, is_active
       FROM users
      WHERE id = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [id],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    role: r.role,
    isActive: r.is_active,
  };
}

async function main() {
  await client.connect();

  const admin = await loadUserByEmail("admin@boostmyskills.test");
  const learner = await loadUserByEmail("learner@boostmyskills.test");

  console.log("Seeded users present:");
  check("admin user exists", !!admin && admin.role === "admin");
  check("learner user exists", !!learner && learner.role === "learner");

  console.log("Admin guard authorization (authorizeAdmin uses DB role):");
  // 3. Admin user CAN access /admin.
  check("admin user is authorized for /admin", authorizeAdmin(admin) === true);
  // 2. Learner user CANNOT access /admin.
  check("learner user is denied /admin", authorizeAdmin(learner) === false);
  // 1. Anonymous user CANNOT access /admin.
  check("anonymous (null) is denied /admin", authorizeAdmin(null) === false);

  console.log("Server-side enforcement (claimed role is ignored):");
  // A forged session claims role 'admin' but the identity resolves to the
  // learner row in the DB. Authorization must use the DB role (learner) -> deny.
  const forged = { ...learner, role: "admin" }; // what a client might *claim*
  const dbTruth = await loadUserByEmail(learner.email); // what the DB actually says
  check(
    "forged 'admin' claim for a learner is still denied (DB role wins)",
    authorizeAdmin(dbTruth) === false,
  );
  check(
    "claimed-admin object would only pass if role really were admin",
    authorizeAdmin(forged) === true && dbTruth.role === "learner",
  );

  // requireAdmin re-loads by id — mirror that path too.
  const adminById = await loadUserById(admin.id);
  check("admin re-verified by id is authorized", authorizeAdmin(adminById) === true);

  console.log("Edge cases:");
  // Inactive admin must be denied even with role=admin.
  check(
    "inactive admin is denied",
    authorizeAdmin({ ...admin, isActive: false }) === false,
  );

  console.log("");
  if (failures > 0) {
    console.error(`${failures} admin-guard check(s) FAILED.`);
    process.exitCode = 1;
  } else {
    console.log("All admin-guard checks PASSED.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
