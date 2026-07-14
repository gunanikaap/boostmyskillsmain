// Platform settings — the first consumer of the Day 1 `settings` table.
//
// The table has existed since 001_core_schema.sql and the Day 1 seed already inserts a
// `maintenance_mode` row; nothing read or wrote it before Day 7. No migration is needed.
//
//   settings (key text PRIMARY KEY, value jsonb NOT NULL DEFAULT '{}', description text,
//             is_secret boolean NOT NULL DEFAULT false, updated_at timestamptz)
//
// `is_secret` rows are never returned by a public read path — settings are configuration,
// not a credential store, and nothing in Day 7 writes a secret here.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";

/** Read one setting's jsonb value, or null when the key is absent. */
export async function getSetting<T = unknown>(
  key: string,
  db: Queryable = { query },
): Promise<T | null> {
  const rows = await db.query<{ value: T }>(
    `SELECT value FROM settings WHERE key = $1 LIMIT 1`,
    [key],
  );
  return rows[0]?.value ?? null;
}

/**
 * Upsert one setting. Keyed on the primary key, so it is safe to call repeatedly and
 * safe to run concurrently. `description` is only written when the row is created, so an
 * update never clobbers the seed's human-readable label.
 */
export async function setSetting(
  key: string,
  value: unknown,
  description: string | null = null,
  db: Queryable = { query },
): Promise<void> {
  await db.query(
    `INSERT INTO settings (key, value, description)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value,
           description = COALESCE(settings.description, EXCLUDED.description)`,
    [key, JSON.stringify(value), description],
  );
}
