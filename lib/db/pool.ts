import { Pool } from "pg";

// A single shared pg Pool for the whole app. In dev, Next.js hot-reloads modules,
// so we cache the pool on globalThis to avoid opening a new pool per reload.
declare global {
  var __bmsPgPool: Pool | undefined;
}

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env.local and start the database (npm run db:up).",
    );
  }
  return new Pool({ connectionString, max: 10 });
}

export const pool: Pool = global.__bmsPgPool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  global.__bmsPgPool = pool;
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const res = await pool.query(text, params as never[]);
  return res.rows as T[];
}
