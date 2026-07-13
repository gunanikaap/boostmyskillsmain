# Day 5 — The Micro Credential Certificate Rule

This is the **exact rule implemented** by `lib/certificates/eligibility.ts`. It was
written before the service, and the service is a direct transcription of it.

Scope: **Micro Credential certificates only.** No programme-level certificate engine,
no rule engine, no admin rule editor.

---

## 1. The rule

A learner is eligible for a Micro Credential certificate **only when all eight hold**:

| # | Condition | How it is checked |
|---|---|---|
| 1 | The learner has a **valid (active) enrolment** in that Micro Credential | `isUserEnrolledInCredential(userId, credentialId, tx)` — the existing Day 3 service (`status = 'active'`) |
| 2 | The Micro Credential is **published** | covered by 3 ↓ |
| 3 | The credential **and every required ancestor** are learner-visible | `isNodeEffectivelyVisible(credentialId, tx)` — the existing `VISIBLE_CTE` authority (published + visible + not soft-deleted, for the node *and* its whole `contains` ancestry) |
| 4 | **Authoritative server-side assessment data exists** for the credential | the credential has ≥ 1 required MCQ unit, **and every one of them has ≥ 1 graded `assessment_attempts` row** for this learner |
| 5 | The **authoritative score ≥ the pass mark** | `credentialPercentage >= passMark` (§3, §4) |
| 6 | Default pass mark is **50 %** when none is configured | `DEFAULT_PASS_MARK` (already exported by `lib/player/types.ts`) |
| 7 | Day 4's **one-attempt default is unchanged** | Day 5 adds no attempt logic at all; `DEFAULT_ATTEMPT_LIMIT = 1` and the `pg_advisory_xact_lock` + `UNIQUE(user_id, node_id, attempt_number)` path in `lib/player/mcq.ts` are untouched |
| 8 | **No active certificate already exists** for this (learner, credential) | `SELECT … WHERE user_id = $1 AND node_id = $2 AND status = 'issued'`, backed by the DB-level partial unique index (§6) |

Failing any condition yields a typed, non-throwing reason:
`not_enrolled` · `not_visible` · `no_assessment_data` · `below_pass_mark` ·
`not_a_credential` · plus the non-failure outcome `already_issued`.

---

## 2. Which units count — "required MCQ units"

> The **required MCQ units** of a credential are the units that are
> (a) `contains`-descendants of the credential,
> (b) **effectively visible** (`getEligibleUnitIdsUnder`, the existing service — so a
>     hidden/draft/ancestor-hidden unit is *never* required), and
> (c) have `metadata.unit_type = 'mcq'` with **at least one parsable question**
>     (`readMcqContent(...).questions.length > 0` — the existing Day 4 parser).

Reading and video units are **not** part of the certificate score. Day 4 has no graded
result for them, so including them would require inventing one. This is stated as a
known limitation rather than hidden.

If a credential has **zero** required MCQ units, the learner is **ineligible**
(`no_assessment_data`) — a certificate is never issued for a credential that has nothing
authoritative to assess. This is deliberate: it fails **closed**.

---

## 3. How the credential-level score is obtained from existing records

Day 5 **never re-grades anything.** It reads only the rows Day 4 already wrote to
`assessment_attempts` (`percentage`, `passed`, `pass_mark`, `credential_id`, `node_id`,
`attempt_number`) — all of which `lib/player/grade.ts` computed **server-side** from the
server-held answer key.

Deterministic derivation:

1. **Best attempt per required MCQ unit** — for each required unit, take that learner's
   attempt with the **highest `percentage`**; ties are broken by the **highest
   `attempt_number`**. (With Day 4's one-attempt default there is exactly one attempt, so
   this reduces to "the attempt". The rule is still defined for the multi-attempt case so
   it stays deterministic if the attempt limit is ever raised.)
   Implemented with `DISTINCT ON (node_id) … ORDER BY node_id, percentage DESC, attempt_number DESC`.
2. **Every required MCQ unit must have such an attempt.** If any required unit has none →
   `no_assessment_data` (condition 4).
3. **`credentialPercentage` = the arithmetic mean of those best percentages**, rounded to
   2 decimal places (`Math.round(mean * 100) / 100`).
   With the MVP's single-MCQ credentials this is simply that unit's server-graded
   percentage.
4. Compare against the pass mark (§4). Eligible when `credentialPercentage >= passMark`.

### Why a mean, and why not *also* require each unit to be individually `passed`

The brief forbids creating **"a second competing scoring model"**. Day 4 already owns
one decision — *per-unit* pass/fail against that unit's own `pass_mark`, which drives
*unit progress*. If Day 5 **also** demanded `passed = true` on every unit **and**
compared an aggregate to a credential pass mark, the two could contradict each other
(e.g. unit pass mark 70, credential pass mark 50, learner scores 60 → "unit failed" but
"credential passed"). That is exactly the competing-model failure the brief rules out.

Day 5 therefore makes **one** decision, at the credential level: *mean of the
server-graded best percentages vs. the credential pass mark.* Day 4's per-unit pass/fail
continues to govern per-unit progress and is left completely untouched. With the MVP
content shape (one MCQ unit per credential, credential pass mark defaulting to the same
50 %), the two coincide.

This trade-off is deliberate, documented, and covered by tests (multi-MCQ averaging is
asserted explicitly).

---

## 4. The pass mark

Resolved **server-side**, in this precedence order, from the **credential's**
`content_nodes.metadata`:

1. `metadata.certificate.pass_mark`
2. `metadata.pass_mark`
3. **`DEFAULT_PASS_MARK` = 50** — reused from `lib/player/types.ts`, not redefined.

A configured value is honoured only when it is a finite number in **0…100**; it is
rounded with `Math.round`. Anything else (missing, non-numeric, out of range) falls back
to 50. This mirrors exactly how `readMcqContent` already validates a unit's `pass_mark`,
so there is one validation idiom in the codebase, not two.

---

## 5. What is never trusted

The eligibility evaluator takes **`(userId, credentialId)`** and nothing else. It has no
parameter through which a client could pass a score, percentage, `passed`, `result`,
`completion`, `eligible`, or an answer key — such a value has nowhere to enter.

* `userId` is always **server-derived** (`getCurrentUser()` / the Day 4 action's user), never read from a form, query string or path.
* The score comes **only** from `assessment_attempts` rows written by Day 4's server-side grader.
* Issuance happens **only** on the server (a service called from a server action / server component). No client component can issue.

Test #8 in the suite proves this end-to-end: an MCQ submission carrying
`score`/`passed`/`percentage`/`correct_option_ids` fields is graded on the answer key
alone, and a wrong answer with `"passed": "true"` attached issues **no** certificate.

---

## 6. Idempotency and concurrency

* **Application level:** condition 8 short-circuits to `already_issued` and returns the
  existing row.
* **Database level (the real guarantee):**
  ```sql
  CREATE UNIQUE INDEX certificates_one_active_per_user_node_uidx
    ON certificates (user_id, node_id)
    WHERE status = 'issued';
  ```
  A **constraint**, not an application check — two concurrent transactions cannot both
  create an active certificate for the same (learner, credential).
* The insert is `… ON CONFLICT (user_id, node_id) WHERE status = 'issued' DO NOTHING
  RETURNING *`. If the race is lost, `RETURNING` is empty; the issuer then re-`SELECT`s
  and **returns the already-issued certificate** rather than raising. Callers therefore
  always get a certificate, never a duplicate and never an error.
* A **revoked** certificate does not occupy the partial index, so a credential can be
  legitimately re-issued after revocation.

---

## 7. The rule is snapshotted at issuance

Every issued row stores `rule_snapshot` (jsonb) recording the rule **as applied**:

```json
{
  "rule_version": "day5.v1",
  "pass_mark": 50,
  "pass_mark_source": "default",
  "credential_percentage": 100,
  "required_mcq_unit_count": 1,
  "unit_percentages": [{ "unit_id": "…", "percentage": 100, "attempt_number": 1 }],
  "evaluated_at": "2026-…"
}
```

so a certificate can always be explained (and a PDF regenerated) later, even if the
credential's pass mark or content changes afterwards. `template_snapshot` similarly
freezes the presentation fields. `rule_snapshot` is **server-only** — it is *not* part of
the public view model.
