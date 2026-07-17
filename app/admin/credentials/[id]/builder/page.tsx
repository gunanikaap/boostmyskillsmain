// Day 7 — the native Micro Credential structure builder.
//
// Credential -> Section -> Subsection -> Unit, on one page. Plain forms + server actions,
// Up/Down reorder, per-type unit editors, a live publish-readiness report and the
// certification-rule editor.
//
// force-dynamic: the builder must always reflect the database, never a cached tree — an
// admin who reorders must see the new order, and the readiness report must be current.

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { listCredentialStructure } from "@/lib/admin/builder/structure";
import { getPublishReadinessReport } from "@/lib/admin/builder/publishReadiness";
import {
  countIssuedCertificates,
  getCredentialCertificationRule,
} from "@/lib/admin/builder/certificationRule";
import { getNodeById } from "@/lib/admin/content/nodes";
import {
  readMcqContent,
  readPdfContent,
  readReadingContent,
  readVideoContent,
} from "@/lib/player/unitContent";
import { AdminAlert, AdminBreadcrumb, StatusBadge } from "@/components/admin/AdminUi";
import {
  AddUnitForms,
  MoveControls,
  RemoveControls,
  TitleForm,
  UnitForm,
} from "@/components/admin/builder/BuilderForms";
import {
  archiveStructureNodeAction,
  createStructureNodeAction,
  deleteStructureNodeAction,
  moveStructureNodeAction,
  updateCertificationRuleAction,
  updateStructureNodeAction,
} from "./actions";
import { query } from "@/lib/db/pool";

export const dynamic = "force-dynamic";

/**
 * The unit's server-side payload, for pre-filling the edit form.
 *
 * This is the ADMIN view, so it deliberately includes the MCQ answer key — an author must
 * be able to see and change which option is correct. It is safe precisely because this
 * page is behind requireAdmin(): the learner-facing path (getUnitForLearner) is the one
 * that runs toLearnerSafeMcq(), and it is untouched.
 */
async function loadUnitPayloads(unitIds: string[]) {
  if (unitIds.length === 0) return new Map<string, unknown>();
  const rows = await query<{ id: string; metadata: unknown }>(
    `SELECT id, metadata FROM content_nodes WHERE id = ANY($1::uuid[])`,
    [unitIds],
  );
  return new Map(rows.map((r) => [r.id, r.metadata]));
}

export default async function BuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string; detail?: string }>;
}) {
  const admin = await requireAdmin();
  const { id } = await params;
  const { ok, err, detail } = await searchParams;

  const structure = await listCredentialStructure(admin.id, id);
  if (!structure.ok) notFound();
  const tree = structure.value;

  const credential = await getNodeById("credential", id);
  if (!credential) notFound();

  const readiness = await getPublishReadinessReport(admin.id, id);
  const report = readiness.ok ? readiness.value : null;

  const ruleResult = await getCredentialCertificationRule(admin.id, id);
  const rule = ruleResult.ok ? ruleResult.value : null;
  const issuedCount = await countIssuedCertificates(id);

  const unitIds = tree.sections.flatMap((s) =>
    s.subsections.flatMap((sub) => sub.units.map((u) => u.id)),
  );
  const payloads = await loadUnitPayloads(unitIds);

  return (
    <div className="admin-page">
      <AdminBreadcrumb
        items={[
          { href: "/admin", label: "Admin" },
          { href: "/admin/credentials", label: "Micro Credentials" },
          { href: `/admin/credentials/${id}`, label: tree.credentialTitle },
          { label: "Builder" },
        ]}
      />

      <header className="admin-header">
        <h1>Builder — {tree.credentialTitle}</h1>
        <p className="admin-meta">
          {tree.code && <strong>{tree.code}</strong>}{" "}
          <StatusBadge status={tree.publication_status} visibility={tree.visibility} />{" "}
          {tree.projectTitle ? (
            <>
              Project: <Link href={`/admin/projects/${tree.projectId}`}>{tree.projectTitle}</Link>
            </>
          ) : (
            <em>No Project linked</em>
          )}
        </p>
        <p className="admin-actions-inline">
          <Link href={`/admin/credentials/${id}`}>← Back to Micro Credential</Link>
          {tree.publication_status === "published" && tree.visibility === "visible" && (
            <>
              {" · "}
              <Link href={`/courses/${tree.credentialSlug}`}>View catalogue page</Link>
            </>
          )}
        </p>
      </header>

      <AdminAlert ok={ok} err={err} detail={detail} />

      {/* ---------------------------------------------------------------- */}
      {/* Publish readiness                                                  */}
      {/* ---------------------------------------------------------------- */}
      <section className="admin-panel">
        <h2>Publish readiness</h2>
        {report?.ok ? (
          <p className="admin-alert admin-alert-ok">
            This Micro Credential is complete and can be published.
          </p>
        ) : (
          <div className="admin-alert admin-alert-warn">
            <p>Not ready to publish yet:</p>
            <ul>
              {Object.entries(report?.errors ?? {}).map(([field, message]) => (
                <li key={field}>{message}</li>
              ))}
              {(report?.structureErrors ?? []).map((e) => (
                <li key={`${e.nodeType}-${e.nodeId}-${e.message}`}>{e.message}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="admin-hint">
          Publishing is blocked server-side until every item above is resolved — the Publish button
          on the Micro Credential page runs this same check.
        </p>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Structure                                                         */}
      {/* ---------------------------------------------------------------- */}
      <section className="admin-panel">
        <h2>Structure</h2>

        {tree.sections.length === 0 && (
          <p className="admin-empty">No Sections yet. Add the first one below.</p>
        )}

        <ol className="builder-tree">
          {tree.sections.map((section, si) => {
            const unitCount = section.subsections.reduce((n, sub) => n + sub.units.length, 0);
            return (
            <li key={section.id} className="builder-section">
              <div className="builder-row">
                <span className="builder-kind">Section {si + 1}</span>
                <strong>{section.title}</strong>
                <StatusBadge status={section.publication_status} visibility={section.visibility} />
                <MoveControls
                  nodeType="section"
                  id={section.id}
                  credentialId={id}
                  credentialSlug={tree.credentialSlug}
                  isFirst={si === 0}
                  isLast={si === tree.sections.length - 1}
                  action={moveStructureNodeAction}
                />
                <RemoveControls
                  nodeType="section"
                  id={section.id}
                  credentialId={id}
                  credentialSlug={tree.credentialSlug}
                  canDelete={section.subsections.every((sub) =>
                    sub.units.every((u) => !u.hasLearnerHistory),
                  )}
                  archiveAction={archiveStructureNodeAction}
                  deleteAction={deleteStructureNodeAction}
                />
              </div>

              <details className="builder-edit">
                <summary>Rename Section</summary>
                <TitleForm
                  nodeType="section"
                  mode="update"
                  id={section.id}
                  defaultTitle={section.title}
                  credentialId={id}
                  credentialSlug={tree.credentialSlug}
                  action={updateStructureNodeAction}
                  label="Section title"
                />
              </details>

              {/* Open by default — an author who wants the whole tree loses nothing. It exists
                  so that a credential with a few filled-in sections can be navigated at all:
                  fully expanded, each one runs to several screens. */}
              <details className="builder-collapse" open>
                <summary>
                  {section.subsections.length} subsection
                  {section.subsections.length === 1 ? "" : "s"} · {unitCount} unit
                  {unitCount === 1 ? "" : "s"}
                </summary>

              <ol className="builder-subsections">
                {section.subsections.map((sub, ui) => (
                  <li key={sub.id} className="builder-subsection">
                    <div className="builder-row">
                      <span className="builder-kind">Subsection {si + 1}.{ui + 1}</span>
                      <strong>{sub.title}</strong>
                      <StatusBadge status={sub.publication_status} visibility={sub.visibility} />
                      <MoveControls
                        nodeType="subsection"
                        id={sub.id}
                        credentialId={id}
                        credentialSlug={tree.credentialSlug}
                        isFirst={ui === 0}
                        isLast={ui === section.subsections.length - 1}
                        action={moveStructureNodeAction}
                      />
                      <RemoveControls
                        nodeType="subsection"
                        id={sub.id}
                        credentialId={id}
                        credentialSlug={tree.credentialSlug}
                        canDelete={sub.units.every((u) => !u.hasLearnerHistory)}
                        archiveAction={archiveStructureNodeAction}
                        deleteAction={deleteStructureNodeAction}
                      />
                    </div>

                    <details className="builder-edit">
                      <summary>Rename Subsection</summary>
                      <TitleForm
                        nodeType="subsection"
                        mode="update"
                        id={sub.id}
                        defaultTitle={sub.title}
                        credentialId={id}
                        credentialSlug={tree.credentialSlug}
                        action={updateStructureNodeAction}
                        label="Subsection title"
                      />
                    </details>

                    <ol className="builder-units">
                      {sub.units.map((unit, vi) => {
                        const metadata = payloads.get(unit.id);
                        return (
                          <li key={unit.id} className="builder-unit">
                            <div className="builder-row">
                              <span className={`builder-unit-type builder-unit-${unit.unitType}`}>
                                {unit.unitType}
                              </span>
                              <strong>{unit.title}</strong>
                              <StatusBadge
                                status={unit.publication_status}
                                visibility={unit.visibility}
                              />
                              {!unit.payloadOk && (
                                <span className="builder-invalid" title={unit.payloadError ?? ""}>
                                  ⚠ invalid content
                                </span>
                              )}
                              {unit.hasLearnerHistory && (
                                <span className="builder-locked" title="Learners have worked on this">
                                  learner activity
                                </span>
                              )}
                              <MoveControls
                                nodeType="unit"
                                id={unit.id}
                                credentialId={id}
                                credentialSlug={tree.credentialSlug}
                                isFirst={vi === 0}
                                isLast={vi === sub.units.length - 1}
                                action={moveStructureNodeAction}
                              />
                              <RemoveControls
                                nodeType="unit"
                                id={unit.id}
                                credentialId={id}
                                credentialSlug={tree.credentialSlug}
                                canDelete={!unit.hasLearnerHistory}
                                archiveAction={archiveStructureNodeAction}
                                deleteAction={deleteStructureNodeAction}
                              />
                            </div>

                            {!unit.payloadOk && unit.payloadError && (
                              <p className="admin-alert admin-alert-warn">{unit.payloadError}</p>
                            )}

                            {unit.unitType !== "unknown" && (
                              <details className="builder-edit">
                                <summary>Edit unit</summary>
                                <UnitForm
                                  mode="update"
                                  unitType={unit.unitType}
                                  unit={unit}
                                  mcq={unit.unitType === "mcq" ? readMcqContent(metadata) : null}
                                  reading={
                                    unit.unitType === "reading"
                                      ? readReadingContent(metadata)
                                      : null
                                  }
                                  video={
                                    unit.unitType === "video"
                                      ? (() => {
                                          const v = readVideoContent(metadata);
                                          return {
                                            youtubeRef: v?.youtubeRef ?? "",
                                            description: v?.description ?? null,
                                          };
                                        })()
                                      : null
                                  }
                                  pdf={
                                    unit.unitType === "pdf"
                                      ? (() => {
                                          const p = readPdfContent(metadata);
                                          return p
                                            ? {
                                                filename: p.filename,
                                                byteSize: p.byteSize,
                                                description: p.description,
                                              }
                                            : null;
                                        })()
                                      : null
                                  }
                                  credentialId={id}
                                  credentialSlug={tree.credentialSlug}
                                  action={updateStructureNodeAction}
                                />
                              </details>
                            )}
                          </li>
                        );
                      })}
                    </ol>

                    {sub.units.length === 0 && (
                      <p className="admin-empty">No Units yet.</p>
                    )}

                    <AddUnitForms
                      subsectionId={sub.id}
                      credentialId={id}
                      credentialSlug={tree.credentialSlug}
                      action={createStructureNodeAction}
                    />
                  </li>
                ))}
              </ol>

              {section.subsections.length === 0 && (
                <p className="admin-empty">No Subsections yet.</p>
              )}

              <TitleForm
                nodeType="subsection"
                mode="create"
                parentId={section.id}
                credentialId={id}
                credentialSlug={tree.credentialSlug}
                action={createStructureNodeAction}
                label="New Subsection title"
              />
              </details>
            </li>
            );
          })}
        </ol>

        <TitleForm
          nodeType="section"
          mode="create"
          parentId={id}
          credentialId={id}
          credentialSlug={tree.credentialSlug}
          action={createStructureNodeAction}
          label="New Section title"
        />
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Certification rule                                                */}
      {/* ---------------------------------------------------------------- */}
      <section className="admin-panel">
        <h2>Certification rule</h2>
        <form action={updateCertificationRuleAction} className="admin-form">
          <input type="hidden" name="credentialId" value={id} />
          <input type="hidden" name="credentialSlug" value={tree.credentialSlug} />
          <input type="hidden" name="ruleType" value="pass_score" />

          <label htmlFor="rule-passmark">Pass threshold (%)</label>
          <input
            id="rule-passmark"
            type="number"
            name="passMark"
            min={0}
            max={100}
            step={1}
            defaultValue={rule?.passMark ?? 50}
            required
          />
          <p className="admin-hint">
            A learner earns this Micro Credential when the average of their best server-graded MCQ
            scores reaches this threshold.{" "}
            {rule?.configured
              ? "Currently configured."
              : "Currently using the default of 50 (no rule stored)."}
          </p>
          {issuedCount > 0 && (
            <p className="admin-hint">
              {issuedCount} certificate{issuedCount === 1 ? "" : "s"} already issued for this Micro
              Credential. Changing the threshold affects future evaluations only — issued
              certificates keep the rule they were earned under and are never revoked.
            </p>
          )}
          <button type="submit" className="admin-btn admin-btn-primary">
            Save certification rule
          </button>
        </form>
      </section>
    </div>
  );
}
