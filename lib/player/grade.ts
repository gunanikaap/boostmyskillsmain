// Server-side MCQ grading — PURE logic (no relative value imports beyond types),
// imported directly by the node test runner. This is the authoritative scorer:
// the browser NEVER computes the score, and this function only ever reads the
// server-held answer key (McqContent.correctOptionIds).

import type { GradeResult, McqContent } from "./types";

/**
 * Grade a normalised answer map ({ questionId: selectedOptionId }) against the
 * authoritative payload. Single-select model: a question is correct when the
 * selected option is exactly the question's (single) correct option. Percentage
 * and pass/fail are computed here, on the server, from the answer key.
 */
export function gradeMcqAttemptOnServer(
  mcq: McqContent,
  normalisedAnswers: Record<string, string>,
  attemptNumber: number,
): GradeResult {
  const maxScore = mcq.questions.length;
  const perQuestion = mcq.questions.map((q) => {
    const selected = normalisedAnswers[q.id];
    const correct =
      typeof selected === "string" &&
      q.correctOptionIds.length > 0 &&
      // set-equality for a single selection: the picked option is the correct one
      // and there is exactly one correct option (single-answer MCQ).
      q.correctOptionIds.length === 1 &&
      q.correctOptionIds[0] === selected;
    return { questionId: q.id, correct };
  });

  const score = perQuestion.filter((p) => p.correct).length;
  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  const passed = maxScore > 0 && percentage >= mcq.passMark;

  return {
    score,
    maxScore,
    percentage,
    passMark: mcq.passMark,
    passed,
    attemptNumber,
    perQuestion,
  };
}
