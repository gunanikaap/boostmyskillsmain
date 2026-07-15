// Day 7 — structure-aware publish readiness.
//
// This EXTENDS the Day 6 publication boundary; it does not create a parallel publish
// system. The Day 6 catalogue checks (title, slug, code, organisation, summary) stay
// exactly where they are, in the pure `checkPublishReadiness`. Day 7 adds the facts that
// can only be known by walking the tree, and `lib/admin/content/publishing.ts` feeds both
// into the SAME `readinessFor()` that `publishNode()` already gates on.
//
// So there is one gate, and it is the one the Publish button already goes through:
// publishing an incomplete credential fails atomically (the UPDATE never runs) with a
// structured list of what to fix.

import { query } from "@/lib/db/pool";
import type { Queryable } from "@/lib/db/tx";
import { requireAdminActor } from "@/lib/admin/content/guard";
import { getNodeById, getParentProject } from "@/lib/admin/content/nodes";
import { checkPublishReadiness } from "@/lib/admin/content/validators";
import type { AdminResult } from "@/lib/admin/content/types";
import type { PublishReadinessReport, StructureNodeType, StructureReadinessError } from "./types";
import { readCertificationRule, validateCertificationRule, validateStoredUnitMetadata } from "./validators";

/**
 * "Active" = the state in which a node actually reaches learners once its ancestors do:
 * published, visible and not soft-deleted. Archived and deleted nodes are intentionally
 * out of the course, so they are neither required to be complete nor allowed to block a
 * publish — an admin must be able to archive a half-finished section and still ship.
 */
const ACTIVE = `cn.publication_status = 'published' AND cn.visibility = 'visible' AND cn.deleted_at IS NULL`;

interface TreeRow {
  id: string;
  node_type: StructureNodeType;
  title: string;
  parent_id: string;
  metadata: unknown;
}

/** Active children of a parent, in learner order. */
async function activeChildren(
  parentId: string,
  childType: StructureNodeType,
  db: Queryable,
): Promise<TreeRow[]> {
  return db.query<TreeRow>(
    `SELECT cn.id, cn.node_type, cn.title, cl.parent_id, cn.metadata
       FROM content_links cl
       JOIN content_nodes cn ON cn.id = cl.child_id
      WHERE cl.parent_id = $1 AND cl.relation = 'contains'
        AND cn.node_type = $2::node_type AND ${ACTIVE}
      ORDER BY cl.position, cn.title`,
    [parentId, childType],
  );
}

/**
 * The structural half of publish readiness for a credential.
 *
 * Pure DB reads — no authorization here, because the only callers are `publishNode()`
 * (which has already authorized the actor) and `getPublishReadinessReport()` (which
 * authorizes first). Exported so `publishing.ts` can call it inside the publish path.
 */
export async function collectStructureReadiness(
  credentialId: string,
  db: Queryable = { query },
): Promise<StructureReadinessError[]> {
  const errors: StructureReadinessError[] = [];
  const activeNodeIds: string[] = [];

  const sections = await activeChildren(credentialId, "section", db);
  if (sections.length === 0) {
    errors.push({
      nodeId: credentialId,
      nodeType: "credential",
      title: "Structure",
      message: "Add at least one Section before publishing.",
    });
    return errors; // nothing below to check
  }

  for (const section of sections) {
    activeNodeIds.push(section.id);
    const subsections = await activeChildren(section.id, "subsection", db);
    if (subsections.length === 0) {
      errors.push({
        nodeId: section.id,
        nodeType: "section",
        title: section.title,
        message: `Section "${section.title}" has no Subsections. Add one, or archive the Section.`,
      });
      continue;
    }

    for (const subsection of subsections) {
      activeNodeIds.push(subsection.id);
      const units = await activeChildren(subsection.id, "unit", db);
      if (units.length === 0) {
        errors.push({
          nodeId: subsection.id,
          nodeType: "subsection",
          title: subsection.title,
          message: `Subsection "${subsection.title}" has no Units. Add one, or archive the Subsection.`,
        });
        continue;
      }

      for (const unit of units) {
        activeNodeIds.push(unit.id);
        // Re-validate the payload as it stands in the DATABASE, not as it was posted.
        // A unit written by an older code path, a seed, or a direct SQL edit still cannot
        // ride into a published credential on the strength of having once been valid.
        const payload = validateStoredUnitMetadata(unit.metadata);
        if (!payload.ok) {
          errors.push({
            nodeId: unit.id,
            nodeType: "unit",
            title: unit.title,
            message: `Unit "${unit.title}": ${payload.error}`,
          });
        }
      }
    }
  }

  // Structural integrity (D7-RX-001 / brief §11): publishing must not proceed through an
  // ambiguous graph. Any active node in this credential's tree that carries more than one
  // structural (`contains`) parent is multiply-parented — the exact authored path is a strict
  // one-parent-per-level chain — so it blocks publication. One query for the whole tree.
  const ambiguous = await nodesWithMultipleStructuralParents(activeNodeIds, db);
  for (const id of ambiguous) {
    errors.push({
      nodeId: id,
      nodeType: "unit", // kind is not needed for the message; the id points the admin at it
      title: "Structure",
      message:
        "A Section, Subsection or Unit in this course has more than one parent (an ambiguous structure). Fix it before publishing.",
    });
  }

  return errors;
}

/** Active-tree node ids that have more than one distinct `contains` parent. */
async function nodesWithMultipleStructuralParents(
  nodeIds: string[],
  db: Queryable,
): Promise<string[]> {
  if (nodeIds.length === 0) return [];
  const rows = await db.query<{ child_id: string }>(
    `SELECT cl.child_id
       FROM content_links cl
      WHERE cl.child_id = ANY($1::uuid[]) AND cl.relation = 'contains'
      GROUP BY cl.child_id
     HAVING count(DISTINCT cl.parent_id) > 1`,
    [nodeIds],
  );
  return rows.map((r) => r.child_id);
}

/**
 * The certification rule must be resolvable. An ABSENT rule is fine — Day 5 falls back to
 * a deterministic default of 50 — but a rule that is PRESENT and malformed is not, because
 * `resolveCredentialPassMark` would silently ignore it and quietly apply a threshold the
 * admin never chose.
 */
export function checkCertificationRuleReadiness(
  credentialId: string,
  metadata: unknown,
): StructureReadinessError[] {
  const meta = (metadata && typeof metadata === "object" ? metadata : {}) as Record<string, unknown>;
  const certificate = meta.certificate;
  if (certificate === undefined || certificate === null) return []; // default applies

  const rule = readCertificationRule(metadata);
  const stored = (certificate ?? {}) as Record<string, unknown>;
  const validation = validateCertificationRule({
    ruleType: typeof stored.rule_type === "string" ? stored.rule_type : "pass_score",
    passMark: rule.passMark,
  });

  // `configured: false` means the stored certificate object carried no usable pass_mark —
  // i.e. it is present but junk, which is exactly the case that must not silently default.
  if (!validation.ok || !rule.configured) {
    return [
      {
        nodeId: credentialId,
        nodeType: "credential",
        title: "Certification rule",
        message:
          "The certification rule is invalid. Set a pass threshold between 0 and 100, or clear it to use the default of 50.",
      },
    ];
  }
  return [];
}

/**
 * The full report: catalogue blockers + structure blockers + certification blockers.
 * Structured so tests can assert on it and the builder UI can render it.
 */
export async function getPublishReadinessReport(
  actorId: string | null,
  credentialId: string,
  db: Queryable = { query },
): Promise<AdminResult<PublishReadinessReport>> {
  const actor = await requireAdminActor(actorId, db);
  if (!actor.ok) return actor;

  const credential = await getNodeById("credential", credentialId, db);
  if (!credential) return { ok: false, code: "not_found" };

  const project = await getParentProject(credential.id, db);

  const catalogue = checkPublishReadiness({
    node_type: "credential",
    title: credential.title,
    slug: credential.slug,
    code: credential.code,
    organisation: credential.organisation,
    summary: credential.summary,
  });
  const errors = { ...catalogue.errors };

  // The Day 6 credential form requires an author and a project; a credential created
  // before that (or by a seed) could still be missing them, so publish re-checks.
  if (typeof credential.metadata.author !== "string" || credential.metadata.author.trim().length === 0) {
    errors.author = "An author is required before publishing.";
  }
  if (!project) {
    errors.projectId = "This Micro Credential must belong to a Project before publishing.";
  }

  const structureErrors = [
    ...(await collectStructureReadiness(credential.id, db)),
    ...checkCertificationRuleReadiness(credential.id, credential.metadata),
  ];

  return {
    ok: true,
    value: {
      ok: Object.keys(errors).length === 0 && structureErrors.length === 0,
      errors,
      structureErrors,
    },
  };
}

/**
 * Throwing-free assertion used by tests and callers that only need the verdict.
 * Returns the report; `ok === false` means publish must be refused.
 */
export async function assertCredentialPublishReady(
  actorId: string | null,
  credentialId: string,
  db: Queryable = { query },
): Promise<AdminResult<PublishReadinessReport>> {
  const report = await getPublishReadinessReport(actorId, credentialId, db);
  if (!report.ok) return report;
  if (!report.value.ok) {
    return {
      ok: false,
      code: "not_publishable",
      fieldErrors: {
        ...report.value.errors,
        ...Object.fromEntries(
          report.value.structureErrors.map((e, i) => [`structure_${i}`, e.message]),
        ),
      },
    };
  }
  return report;
}
