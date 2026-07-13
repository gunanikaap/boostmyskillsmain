# Day 5 Codex Re-review

## Verdict

**GO**

No new P0-P3 findings were found. Both prior findings are resolved by the single remediation commit currently at `HEAD`.

## Prior Findings

### D5-CX-001: Cross-credential attempt leakage

**Status: RESOLVED**

`lib/certificates/eligibility.ts:122-142` now scopes best attempts by all required dimensions:

- `user_id = $1`
- `credential_id = $2`
- `node_id = ANY($3::uuid[])`
- `percentage IS NOT NULL`

The caller at `lib/certificates/eligibility.ts:199` passes the target `credentialId` into `getBestAttemptsPerUnit(...)`. There is no unit-only fallback, so null or foreign `credential_id` rows do not satisfy eligibility.

The regression coverage in `tests/integration/certificates.itest.mts:119-190` and `tests/integration/certificates.itest.mts:761-867` exercises the actual player submission path, same learner/same shared unit/different credential, null credential attempts, another learner’s attempt, and the correct B-scoped success case.

### D5-CX-002: Diff-check/documentation mismatch

**Status: RESOLVED**

The completion note now records the original `git diff --check` claim as wrong and documents the corrected post-remediation result. Both diff-check commands now pass:

- `git diff --check afdbf5b34c9a3be12f974eb6980ceec33f5b33f9..HEAD`
- `git diff --check 8d22db265e28cd5d7a3381d78e6206ddd60593c5..HEAD`

The first Codex review is archived in `docs/ai-findings/day5_codex_review.md` with the original findings preserved and a clearly separated remediation-status addendum.

## Repository Identity

- Git root: `D:/boostmyskillsmain/Application`
- Branch: `day5-certificates-verification`
- Reviewed base tag: `refs/tags/day4-player-mcq-olx-smoke-reviewed`
- Peeled base SHA: `8d22db265e28cd5d7a3381d78e6206ddd60593c5`
- Original Day 5 commit: `afdbf5b34c9a3be12f974eb6980ceec33f5b33f9`
- Current remediation `HEAD`: `13f655ec78ec54f551e09f6b3ded50301f4bda7a`
- `HEAD^`: `afdbf5b34c9a3be12f974eb6980ceec33f5b33f9`
- Commit message: `Fix Day 5 certificate eligibility scoping`
- Commits after original Day 5 commit: `1`
- Day 5 tag present: no
- Final working tree: clean

## Remediation Scope

The remediation commit changes exactly four files:

- `docs/ai-findings/day5_codex_review.md`
- `docs/ai-findings/day5_completion_note.md`
- `lib/certificates/eligibility.ts`
- `tests/integration/certificates.itest.mts`

Remediation-only diffstat:

```text
4 files changed, 592 insertions(+), 12 deletions(-)
```

No remediation changes were made to migrations, package files, app routes, certificate rendering routes, or `lib/player/mcq.ts`.

## Validation

Commands run and reviewed:

- `git status --short` -> exit 0, clean
- `git rev-parse HEAD` -> `13f655ec78ec54f551e09f6b3ded50301f4bda7a`
- `git branch --show-current` -> `day5-certificates-verification`
- `git diff --name-status afdbf5b34c9a3be12f974eb6980ceec33f5b33f9..HEAD` -> expected four files only
- `git diff --check afdbf5b34c9a3be12f974eb6980ceec33f5b33f9..HEAD` -> exit 0
- `git diff --check 8d22db265e28cd5d7a3381d78e6206ddd60593c5..HEAD` -> exit 0
- `npm.cmd run itest:certificates` -> exit 0, `All 174 certificate checks PASSED.`
- `npm.cmd run typecheck` -> exit 0
- `npm.cmd run lint` -> exit 0
- `npm.cmd run verify:all` -> first sandboxed run failed on local EPERM creating `.local-storage\__test__`
- elevated `npm.cmd run verify:all` -> exit 0, including `All 174 certificate checks PASSED.`, `All 20 player checks PASSED.`, `All 23 mcq checks PASSED.`, and `All 17 storage/static smoke checks PASSED.`
- `npm.cmd run build` -> exit 0, Next.js production build completed successfully
- final `git status --short` -> exit 0, clean

## Residual Notes

The re-review focused on the remediation and the Day 5 acceptance surface. Existing limitations remain non-blocking for this verdict: no new route-level browser probe was added during re-review, programme certificates remain out of scope, and the PDF behavior remains the previously accepted Option C surface.

FINAL CODEX RE-REVIEW VERDICT: GO
