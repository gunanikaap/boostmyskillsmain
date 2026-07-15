// Course-player navigation data — the enrolment-gated Section > Subsection > Unit
// tree for one credential, plus per-unit progress state and the overall
// credential progress rollup.
//
// Every node returned is effectively visible (published + visible + ancestors
// likewise) via the shared VISIBLE_CTE authority, so inaccessible units never
// appear in the nav payload. Access requires an ACTIVE enrolment in the
// credential (programme fan-out enrolments count). Scoped to the server-derived
// `userId`.

import { query } from "@/lib/db/pool";
import { VISIBLE_CTE } from "@/lib/content/visibility";
import { getAmbiguousNodeIds } from "@/lib/content/hierarchyIntegrity";
import { isUserEnrolledInCredential } from "@/lib/enrollments/getEnrollments";
import { getCredentialProgress } from "@/lib/progress/progress";
import { readUnitType } from "./unitContent";
import type { PlayerUnitType } from "./types";
import type { ProgressStatus } from "@/lib/progress/types";
import type { ProgressSummary } from "@/lib/progress/types";

export interface PlayerUnitNav {
  id: string;
  title: string;
  unitType: PlayerUnitType;
  status: ProgressStatus;
}
export interface PlayerSubsectionNav {
  id: string;
  title: string;
  units: PlayerUnitNav[];
}
export interface PlayerSectionNav {
  id: string;
  title: string;
  subsections: PlayerSubsectionNav[];
}
export interface CredentialPlayer {
  credential: {
    id: string;
    slug: string;
    title: string;
    code: string | null;
    projectCode: string | null;
  };
  sections: PlayerSectionNav[];
  progress: ProgressSummary;
  /** Flat, ordered list of unit ids for prev/next navigation. */
  orderedUnitIds: string[];
}

interface ChildRow {
  id: string;
  title: string;
  metadata: unknown;
}

/**
 * Effectively-visible children of `parentId` of `childType`, ordered by link position, with
 * AMBIGUOUS (multiply-parented) children removed.
 *
 * The kind-filtered top-down walk already ignores wrong-kind rogue edges (a direct
 * `Credential -> Unit` never appears when we ask for sections under the credential). The one
 * malformed case that CAN surface here is a node that is on a valid top-down path but ALSO has a
 * second structural parent — e.g. a Unit shared by two Subsections, or a Unit with two complete
 * Credential paths. Such a node is not uniquely owned, so it must not be presented as part of
 * this credential's tree (D7-RR2-001). Dropping it also prunes its subtree, since the walk never
 * descends into an excluded parent.
 */
async function visibleChildren(parentId: string, childType: string): Promise<ChildRow[]> {
  const rows = await query<ChildRow>(
    `${VISIBLE_CTE}
     SELECT child.id, child.title, child.metadata
       FROM content_links cl
       JOIN content_nodes child ON child.id = cl.child_id
       JOIN effective_visibility ev ON ev.node_id = child.id
      WHERE cl.parent_id = $1
        AND cl.relation = 'contains'
        AND child.node_type = $2
      ORDER BY cl.position, child.title`,
    [parentId, childType],
  );
  if (rows.length === 0) return rows;
  const ambiguous = await getAmbiguousNodeIds(rows.map((r) => r.id));
  return ambiguous.size === 0 ? rows : rows.filter((r) => !ambiguous.has(r.id));
}

/**
 * Build the full player tree for `credentialSlug` if the credential is
 * effectively visible AND the learner is enrolled. Returns null when the
 * credential is not accessible or the learner is not enrolled (the route turns
 * that into a redirect / 404 — inaccessible content never renders).
 */
export async function getCredentialPlayer(
  userId: string,
  credentialSlug: string,
): Promise<CredentialPlayer | null> {
  const credRows = await query<{
    id: string;
    slug: string;
    title: string;
    code: string | null;
    project_code: string | null;
  }>(
    `${VISIBLE_CTE}
     SELECT cn.id, cn.slug, cn.title, cn.code, cn.project_code
       FROM content_nodes cn
       JOIN effective_visibility ev ON ev.node_id = cn.id
      WHERE cn.node_type = 'credential' AND cn.slug = $1
      LIMIT 1`,
    [credentialSlug],
  );
  const cred = credRows[0];
  if (!cred) return null; // draft / hidden / ancestor-hidden -> not accessible

  if (!(await isUserEnrolledInCredential(userId, cred.id))) return null; // enrolment gate

  // Progress statuses for this learner across all their units (one read).
  const progressRows = await query<{ node_id: string; status: string }>(
    `SELECT node_id, status FROM progress_records WHERE user_id = $1`,
    [userId],
  );
  const statusByUnit = new Map<string, ProgressStatus>();
  for (const r of progressRows) {
    if (r.status === "in_progress" || r.status === "completed") {
      statusByUnit.set(r.node_id, r.status);
    }
  }

  const sectionsRaw = await visibleChildren(cred.id, "section");
  const sections: PlayerSectionNav[] = [];
  const orderedUnitIds: string[] = [];

  for (const section of sectionsRaw) {
    const subsRaw = await visibleChildren(section.id, "subsection");
    const subsections: PlayerSubsectionNav[] = [];
    for (const sub of subsRaw) {
      const unitsRaw = await visibleChildren(sub.id, "unit");
      const units: PlayerUnitNav[] = unitsRaw.map((u) => {
        orderedUnitIds.push(u.id);
        return {
          id: u.id,
          title: u.title,
          unitType: readUnitType(u.metadata),
          status: statusByUnit.get(u.id) ?? "not_started",
        };
      });
      subsections.push({ id: sub.id, title: sub.title, units });
    }
    sections.push({ id: section.id, title: section.title, subsections });
  }

  const progress = await getCredentialProgress(userId, cred.id);

  return {
    credential: {
      id: cred.id,
      slug: cred.slug,
      title: cred.title,
      code: cred.code,
      projectCode: cred.project_code,
    },
    sections,
    progress,
    orderedUnitIds,
  };
}
