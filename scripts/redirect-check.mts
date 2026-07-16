// Day 9 — redirect verification CLI. READ-ONLY.
//
//   npm run redirects:check
//
// Resolves every row currently in the `redirects` table through the REAL Day 2 resolver
// (lib/redirects/resolveRedirect.ts) — the same code path the application serves — and
// fails (exit 1) if any row is unsafe, unresolvable, loops, or chains.
//
// This is the "did the import actually produce serveable redirects?" gate. It never
// writes.

import { pool } from "@/lib/db/pool";
import { listRedirects } from "@/lib/redirects/redirectRepository";
import { resolveRedirect } from "@/lib/redirects/resolveRedirect";
import { normalizeSourcePath } from "@/lib/redirects/validateRedirectTarget";

interface Problem {
  source: string;
  problem: string;
}

async function main() {
  const rows = await listRedirects();
  const problems: Problem[] = [];
  const sources = new Set(rows.map((r) => normalizeSourcePath(r.old_path)));

  console.log(`Checking ${rows.length} redirect row(s) through the live Day 2 resolver...`);
  console.log("");

  for (const row of rows) {
    const source = normalizeSourcePath(row.old_path);

    // 1. It must actually resolve through the real resolver.
    const resolved = await resolveRedirect(source);
    if (!resolved) {
      problems.push({
        source,
        problem: row.is_active
          ? `does not resolve (unsafe target or status ${row.redirect_type} not served)`
          : "inactive",
      });
      continue;
    }

    // 2. No loop.
    if (normalizeSourcePath(resolved.target) === source) {
      problems.push({ source, problem: "loops back to itself" });
      continue;
    }

    // 3. No chain — the target must not itself be a redirect source.
    const targetPath = normalizeSourcePath(resolved.target.split(/[?#]/)[0]);
    if (sources.has(targetPath)) {
      problems.push({
        source,
        problem: `chains: target ${targetPath} is itself a redirect source (use the final target)`,
      });
      continue;
    }

    console.log(`  OK  ${resolved.status}  ${source}  ->  ${resolved.target}`);
  }

  console.log("");
  if (problems.length > 0) {
    console.log(`FAILED — ${problems.length} problem(s):`);
    for (const p of problems) console.log(`  ${p.source} — ${p.problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`All ${rows.length} redirect row(s) resolve safely. No loops, no chains.`);
}

main()
  .catch((err) => {
    console.error(`REDIRECT CHECK FAILED: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
