// Enrolment read helpers. Every function is scoped to a single server-derived
// `userId` — there is no path here to read another learner's enrolments.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { VISIBLE_CTE } from "@/lib/content/visibility";

export interface EnrolledNode {
  enrollmentId: string;
  nodeId: string;
  slug: string;
  title: string;
  code: string | null;
  organisation: string | null;
  status: string;
  enrolledAt: string;
}

/** True when the learner has an ACTIVE enrolment in the given credential. */
export async function isUserEnrolledInCredential(
  userId: string,
  credentialId: string,
  db: Queryable = { query },
): Promise<boolean> {
  const rows = await db.query<{ ok: boolean }>(
    `SELECT true AS ok FROM enrollments
      WHERE user_id = $1 AND node_id = $2 AND status = 'active' LIMIT 1`,
    [userId, credentialId],
  );
  return rows.length > 0;
}

/**
 * The learner's active enrolments in nodes of a given type, with display fields.
 *
 * Effective-visibility aware: an enrolment is returned ONLY when its target node
 * — and its whole `contains` ancestry — is currently published + visible + not
 * deleted (via the shared `effective_visibility` authority). If content is later
 * drafted, hidden, soft-deleted, or ancestor-hidden, the historical enrolment row
 * is preserved in the database but is NOT disclosed on `/account/learning`. The
 * exclusion happens in SQL, not in the React page.
 */
export async function listUserEnrollments(
  userId: string,
  nodeType: "credential" | "programme",
  db: Queryable = { query },
): Promise<EnrolledNode[]> {
  return db.query<EnrolledNode>(
    `${VISIBLE_CTE}
     SELECT e.id           AS "enrollmentId",
            e.node_id      AS "nodeId",
            cn.slug        AS slug,
            cn.title       AS title,
            cn.code        AS code,
            cn.organisation AS organisation,
            e.status       AS status,
            e.enrolled_at  AS "enrolledAt"
       FROM enrollments e
       JOIN content_nodes cn ON cn.id = e.node_id
       JOIN effective_visibility ev ON ev.node_id = e.node_id
      WHERE e.user_id = $1 AND e.status = 'active' AND cn.node_type = $2
      ORDER BY e.enrolled_at DESC, cn.title`,
    [userId, nodeType],
  );
}
