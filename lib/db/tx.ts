// Transaction helper. Runs a callback inside a single BEGIN/COMMIT on one
// pooled client, rolling back on any thrown error. Used by the Day 3 programme
// fan-out so the programme enrolment and its credential enrolments either all
// commit or none do.
//
// This is additive — it does not change the Day 1 `pool` / `query` exports.

import type { PoolClient } from "pg";
import { pool } from "./pool";

export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

/** Wrap a pooled client so callers use the same `query(text, params) -> rows` shape as `pool.ts`. */
function wrap(client: PoolClient): Queryable {
  return {
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> {
      const res = await client.query(text, params as never[]);
      return res.rows as T[];
    },
  };
}

export async function withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(wrap(client));
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback failure; surface the original error below
    }
    throw err;
  } finally {
    client.release();
  }
}
