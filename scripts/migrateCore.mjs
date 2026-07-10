// scripts/migrateCore.mjs
// Shared migration core so the runner and its tests use ONE transaction-ownership
// strategy: the RUNNER owns the transaction. Each migration's DDL/DML and its
// `schema_migrations` insert run in the same runner-owned BEGIN/COMMIT, so a
// failure rolls back both the schema change and the tracking row together.
//
// Historical migrations (e.g. 001, 002) wrap their body in an outer
// BEGIN/COMMIT. Rather than editing those files, we strip ONLY a single leading
// standalone BEGIN/START TRANSACTION and a single trailing standalone COMMIT
// before executing, preserving all inner SQL. Dollar-quoted bodies (e.g. the
// plpgsql `$$ BEGIN ... END; $$` trigger function in 001) are parsed correctly,
// so their inner BEGIN/END are never mistaken for transaction control. Any other
// top-level transaction-control statement is rejected loudly.

/**
 * Split SQL into top-level statement chunks (each chunk keeps its own leading
 * comments/whitespace and trailing `;`). Respects line comments, block comments,
 * single-quoted strings, and dollar-quoted strings so `;` inside them never
 * splits a statement.
 */
export function splitStatements(sql) {
  const stmts = [];
  let i = 0;
  const n = sql.length;
  let start = 0;
  while (i < n) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") {
      i += 2;
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      i += 2;
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (c === "'") {
      i++;
      while (i < n) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (c === "$") {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        i += tag.length;
        const idx = sql.indexOf(tag, i);
        i = idx === -1 ? n : idx + tag.length;
        continue;
      }
    }
    if (c === ";") {
      i++;
      stmts.push(sql.slice(start, i));
      start = i;
      continue;
    }
    i++;
  }
  if (start < n && sql.slice(start).trim() !== "") stmts.push(sql.slice(start));
  return stmts;
}

/** Comment-stripped, whitespace-collapsed, upper-cased view of a chunk (classification only). */
function codeOf(chunk) {
  return chunk
    .replace(/--[^\n]*\n?/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/;/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

const IS_BEGIN = /^(BEGIN|BEGIN TRANSACTION|BEGIN WORK|START TRANSACTION)$/;
const IS_COMMIT = /^(COMMIT|COMMIT WORK|COMMIT TRANSACTION)$/;
const IS_TX_CONTROL =
  /^(BEGIN|START TRANSACTION|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ABORT)\b/;

/**
 * Remove a single outer BEGIN/COMMIT wrapper (if present) and reject any other
 * top-level transaction-control statement. Returns the normalized SQL plus flags.
 */
export function stripOuterTransaction(sql) {
  const stmts = splitStatements(sql);
  const meaningful = stmts
    .map((raw, idx) => ({ idx, code: codeOf(raw) }))
    .filter((x) => x.code !== "");
  if (meaningful.length === 0) {
    return { sql, strippedBegin: false, strippedCommit: false };
  }

  const remove = new Set();
  let strippedBegin = false;
  let strippedCommit = false;

  const first = meaningful[0];
  if (IS_BEGIN.test(first.code)) {
    remove.add(first.idx);
    strippedBegin = true;
  }
  const last = meaningful[meaningful.length - 1];
  if (IS_COMMIT.test(last.code)) {
    remove.add(last.idx);
    strippedCommit = true;
  }

  for (const m of meaningful) {
    if (remove.has(m.idx)) continue;
    if (IS_TX_CONTROL.test(m.code)) {
      throw new Error(
        `Unsupported transaction-control statement in migration ("${m.code.slice(0, 40)}"). ` +
          `The runner owns the transaction; only one leading BEGIN and one trailing COMMIT are allowed.`,
      );
    }
  }

  const out = stmts.filter((_, idx) => !remove.has(idx)).join("");
  return { sql: out, strippedBegin, strippedCommit };
}

/**
 * Apply one migration atomically on the given checked-out client: the runner
 * owns a single BEGIN/COMMIT covering the (normalized) migration body AND the
 * `schema_migrations` insert. On any error both roll back together.
 */
export async function applyMigration(client, filename, rawSql) {
  const { sql } = stripOuterTransaction(rawSql);
  await client.query("BEGIN");
  try {
    await client.query(sql);
    await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [filename]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
