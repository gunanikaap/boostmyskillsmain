// Service-layer admin authorization — defence in depth behind requireAdmin().
//
// requireAdmin() guards the ROUTE boundary (it redirects anonymous/learner users
// to /forbidden before any admin markup renders). This guard re-checks the same
// fact at the SERVICE boundary and returns a `forbidden` result instead of
// redirecting, so:
//
//   * a service can never be called with a non-admin actor, even from a code path
//     that forgot the route guard;
//   * the check is testable without a Next request scope.
//
// SECURITY: the actor id is only ever used to LOOK UP the row. Authorization is
// decided by users.role in the database (via the pure `authorizeAdmin`), never by
// anything a client sent. A role, status or "isAdmin" flag in FormData is ignored.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { authorizeAdmin, type AuthUserRecord } from "@/lib/auth/roles";
import type { AdminActor, AdminResult } from "./types";

interface UserRow {
  id: string;
  email: string;
  display_name: string | null;
  role: string;
  is_active: boolean;
}

/**
 * Resolve and authorize the acting user straight from the database.
 * Returns `forbidden` for anonymous (null id), unknown, soft-deleted, inactive
 * and learner users alike — the caller cannot distinguish them, by design.
 */
export async function requireAdminActor(
  actorId: string | null | undefined,
  db: Queryable = { query },
): Promise<AdminResult<AdminActor>> {
  if (typeof actorId !== "string" || actorId.length === 0) {
    return { ok: false, code: "forbidden" }; // anonymous
  }

  let rows: UserRow[];
  try {
    // Mirrors lib/auth/adminAccess.findActiveUserById (the query requireAdmin uses).
    rows = await db.query<UserRow>(
      `SELECT id, email, display_name, role, is_active
         FROM users
        WHERE id = $1 AND deleted_at IS NULL
        LIMIT 1`,
      [actorId],
    );
  } catch {
    // A malformed id (not a uuid) must not leak a database error to the caller.
    return { ok: false, code: "forbidden" };
  }

  const row = rows[0];
  if (!row) return { ok: false, code: "forbidden" };

  const record: AuthUserRecord = {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active,
  };
  if (!authorizeAdmin(record)) return { ok: false, code: "forbidden" }; // learner / inactive

  return { ok: true, value: { id: row.id, email: row.email } };
}
