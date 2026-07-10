"use client";

// MCQ answer form (client). Renders questions + options and submits SELECTED
// option ids to the server action. It NEVER receives or references correct
// answers — the props type is McqContentSafe (no answer key) — and it never
// computes a score. The score/pass-fail shown to the learner comes solely from
// the server response surfaced on the page.

import { useState } from "react";
import type { McqContentSafe } from "@/lib/player/types";
import { submitMcqAction } from "@/app/learn/[credentialSlug]/actions";

export function McqForm({
  mcq,
  credentialSlug,
  unitId,
  disabled,
}: {
  mcq: McqContentSafe;
  credentialSlug: string;
  unitId: string;
  disabled: boolean;
}) {
  const [selections, setSelections] = useState<Record<string, string>>({});
  const allAnswered = mcq.questions.every((q) => selections[q.id]);

  return (
    <form action={submitMcqAction} className="mcq-form">
      <input type="hidden" name="credentialSlug" value={credentialSlug} />
      <input type="hidden" name="unitId" value={unitId} />

      <ol className="mcq-question-list">
        {mcq.questions.map((q, i) => (
          <li key={q.id} className="mcq-question">
            <p className="mcq-prompt">
              <span className="mcq-qnum">Q{i + 1}.</span> {q.prompt}
            </p>
            <ul className="mcq-options">
              {q.options.map((opt) => (
                <li key={opt.id}>
                  <label className="mcq-option">
                    <input
                      type="radio"
                      name={`answer:${q.id}`}
                      value={opt.id}
                      checked={selections[q.id] === opt.id}
                      disabled={disabled}
                      onChange={() =>
                        setSelections((s) => ({ ...s, [q.id]: opt.id }))
                      }
                    />
                    <span>{opt.text}</span>
                  </label>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <button
        type="submit"
        className="course_not_enrolle_btn mcq-submit"
        disabled={disabled || !allAnswered}
      >
        Submit answers
      </button>
      {!disabled && !allAnswered ? (
        <p className="mcq-hint">Answer every question to submit.</p>
      ) : null}
    </form>
  );
}
