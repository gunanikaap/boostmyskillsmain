// Framework-agnostic database access for authorization decisions.
//
// This is the ONLY place admin authorization reads the user's role, and it
// reads it straight from `users.role`. `requireAdmin()` re-verifies through
// here on every request, so a forged/altered session can never grant admin.

import { query } from "../db/pool";
import { authorizeAdmin, type AuthUserRecord } from "./roles";

interface UserRow {
  id: string;
  email: string;
  display_name: string | null;
  role: string;
  is_active: boolean;
}

function toRecord(row: UserRow): AuthUserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active,
  };
}

export async function findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
  const rows = await query<UserRow>(
    `SELECT id, email, display_name, role, is_active
       FROM users
      WHERE lower(email) = lower($1) AND deleted_at IS NULL
      LIMIT 1`,
    [email],
  );
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function findActiveUserById(id: string): Promise<AuthUserRecord | null> {
  const rows = await query<UserRow>(
    `SELECT id, email, display_name, role, is_active
       FROM users
      WHERE id = $1 AND deleted_at IS NULL
      LIMIT 1`,
    [id],
  );
  return rows[0] ? toRecord(rows[0]) : null;
}

export { authorizeAdmin };
