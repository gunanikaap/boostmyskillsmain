// Learner "My learning" summary — the data behind /account/learning. Combines
// the learner's own active enrolments with their computed progress rollups.
// Scoped entirely to the server-derived `userId`.

import { listUserEnrollments, type EnrolledNode } from "@/lib/enrollments/getEnrollments";
import { getCredentialProgress, getProgrammeProgress } from "./progress";
import type { ProgressSummary } from "./types";

export interface LearningItem extends EnrolledNode {
  progress: ProgressSummary;
}

export interface LearningSummary {
  credentials: LearningItem[];
  programmes: LearningItem[];
}

export async function listUserLearningProgress(userId: string): Promise<LearningSummary> {
  const [credEnrollments, progEnrollments] = await Promise.all([
    listUserEnrollments(userId, "credential"),
    listUserEnrollments(userId, "programme"),
  ]);

  const credentials: LearningItem[] = await Promise.all(
    credEnrollments.map(async (e) => ({
      ...e,
      progress: await getCredentialProgress(userId, e.nodeId),
    })),
  );

  const programmes: LearningItem[] = await Promise.all(
    progEnrollments.map(async (e) => ({
      ...e,
      progress: await getProgrammeProgress(userId, e.nodeId),
    })),
  );

  return { credentials, programmes };
}
