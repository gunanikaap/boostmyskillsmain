// Minimal trusted authenticated-profile persistence (Day 3, US-L-06 data half).
//
// This persists the TRUSTED identity produced by the Day 2 auth adapter
// (`CurrentUser`) into the EXISTING `users` record. It is the small, safe
// persistence primitive the plan calls `saveProfile` — NOT a profile-editing UI
// (which the Day 3 brief explicitly excludes and which is deferred; see
// docs/ai-findings/day3_claude_remediation_after_codex.md).
//
// SECURITY INVARIANTS:
//  - The input is the SERVER-DERIVED `CurrentUser`; no id/role/name is ever read
//    from client FormData here.
//  - The `role` column is NEVER written — no role escalation, and an existing
//    admin is never downgraded.
//  - Existing non-empty values are never overwritten with empty/null (COALESCE).
//  - Idempotent: repeated calls with the same identity are a no-op.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import type { CurrentUser } from "@/lib/auth/types";

export interface SyncedProfile {
  id: string;
  email: string;
  displayName: string | null;
  role: string;
}

export async function syncAuthenticatedUserProfile(
  user: Pick<CurrentUser, "id" | "displayName">,
  db: Queryable = { query },
): Promise<SyncedProfile | null> {
  const displayName = (user.displayName ?? "").trim();
  const rows = await db.query<SyncedProfile>(
    `UPDATE users
        SET display_name = COALESCE(NULLIF($2, ''), display_name)
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id, email, display_name AS "displayName", role`,
    [user.id, displayName],
  );
  return rows[0] ?? null;
}
