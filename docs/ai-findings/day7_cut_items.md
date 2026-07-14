# Day 7 — Cut Items

## Analytics / CSV export — INTENTIONALLY DEFERRED

The optional Day 7 analytics/CSV feature (US-A-19 through US-A-22) was **not implemented**, by design.

### Why

The Day 7 brief and the 10-day plan both classify analytics as optional and explicitly cuttable:

> "Minimal analytics ONLY if time remains — otherwise moved to Day 9 tail / cut line … Analytics depth
> is cuttable before builder completeness (Codex should-fix #1)."
> — `docs/IMPLEMENTATION_PLAN_10_DAYS.md`, Day 7

> "US-A-19–22 **cuttable/minimal**."
> — `docs/SCOPE_TO_STORIES_TRACEABILITY.md`

The brief's instruction is unambiguous: implement analytics **only after every mandatory Day 7 feature and
regression check is complete**, and otherwise document it as cut. The priority order was therefore:

1. Native builder (Section → Subsection → Unit), typed unit editors, reorder — **done**.
2. Structure-aware publish readiness, wired into the existing publish gate — **done**.
3. Certification-rule configuration — **done**.
4. Admin-controlled maintenance mode with safe admin bypass — **done**.
5. Full Day 1–6 regression + Day 7 tests + runtime demo — **done, all green**.

Every mandatory feature and regression check passed (see `day7_completion_note.md`). The remaining budget was
better spent on hardening and verifying the mandatory scope — the adversarial security review of the builder,
the answer-key and deletion-safety tests, and the live maintenance demo — than on a cuttable reporting screen
that the plan already earmarks for Day 9's tail.

### What a future minimal implementation would be (scoped, for Day 9)

Kept deliberately small, matching the plan's "one query + one CSV" guidance:

- an admin-only `/admin/analytics` route (the dashboard card placeholder already exists);
- a single enrolment-count query per Project/Credential;
- Credential-level learner progress rows (from the existing `progress_records`);
- pass/certificate status where directly available (from `assessment_attempts` / `certificates`);
- one CSV download.

No new tables, no charts, no advanced filters — all of which are explicitly out of scope.

### Nothing was half-built

There is no dead analytics code, no stub route, and no unused query in the Day 7 changeset. The
`/admin/analytics` card on the dashboard remains a "Reports … (later)" placeholder exactly as Day 6 left it.
