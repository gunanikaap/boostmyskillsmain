// Day 7 native builder — plain server-rendered forms.
//
// No client components, no JavaScript, no drag-and-drop library. Ordering is Up/Down
// buttons (deterministic and accessible); the per-type unit editors are native <details>
// disclosures, so the whole builder works with JS disabled and every mutation is a POSTed
// server action that re-checks requireAdmin().

import { MCQ_MAX_OPTIONS, MCQ_MAX_QUESTIONS } from "@/lib/admin/builder/validators";
import type { BuilderUnit, UnitType } from "@/lib/admin/builder/types";
import type { McqContent } from "@/lib/player/types";

type Action = (formData: FormData) => Promise<void>;

/** Hidden fields every builder form needs so the action can redirect + revalidate. */
function Context({
  credentialId,
  credentialSlug,
}: {
  credentialId: string;
  credentialSlug: string;
}) {
  return (
    <>
      <input type="hidden" name="credentialId" value={credentialId} />
      <input type="hidden" name="credentialSlug" value={credentialSlug} />
    </>
  );
}

/**
 * Up / Down reorder controls.
 *
 * Forms, not links: a reorder is a state change and must be a POST that re-authorizes on
 * the server — never something a GET, a prefetch or a crawler could trigger.
 */
export function MoveControls({
  nodeType,
  id,
  credentialId,
  credentialSlug,
  isFirst,
  isLast,
  action,
}: {
  nodeType: "section" | "subsection" | "unit";
  id: string;
  credentialId: string;
  credentialSlug: string;
  isFirst: boolean;
  isLast: boolean;
  action: Action;
}) {
  return (
    <span className="builder-move">
      <form action={action}>
        <Context credentialId={credentialId} credentialSlug={credentialSlug} />
        <input type="hidden" name="nodeType" value={nodeType} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="direction" value="up" />
        <button
          type="submit"
          className="admin-btn admin-btn-small"
          disabled={isFirst}
          aria-label={`Move ${nodeType} up`}
        >
          ↑
        </button>
      </form>
      <form action={action}>
        <Context credentialId={credentialId} credentialSlug={credentialSlug} />
        <input type="hidden" name="nodeType" value={nodeType} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="direction" value="down" />
        <button
          type="submit"
          className="admin-btn admin-btn-small"
          disabled={isLast}
          aria-label={`Move ${nodeType} down`}
        >
          ↓
        </button>
      </form>
    </span>
  );
}

/**
 * Archive / Delete.
 *
 * Delete is only offered when the server has already confirmed no learner has touched the
 * node or anything beneath it (`hasLearnerHistory`). Even so, the SERVICE re-checks — this
 * is a UI affordance, not the guarantee. A node with learner history offers Archive only,
 * which hides it without destroying any progress, attempt or certificate.
 */
export function RemoveControls({
  nodeType,
  id,
  credentialId,
  credentialSlug,
  canDelete,
  archiveAction,
  deleteAction,
}: {
  nodeType: "section" | "subsection" | "unit";
  id: string;
  credentialId: string;
  credentialSlug: string;
  canDelete: boolean;
  archiveAction: Action;
  deleteAction: Action;
}) {
  return (
    <span className="builder-remove">
      <form action={archiveAction}>
        <Context credentialId={credentialId} credentialSlug={credentialSlug} />
        <input type="hidden" name="nodeType" value={nodeType} />
        <input type="hidden" name="id" value={id} />
        <button type="submit" className="admin-btn admin-btn-small">
          Archive
        </button>
      </form>
      {canDelete && (
        <form action={deleteAction}>
          <Context credentialId={credentialId} credentialSlug={credentialSlug} />
          <input type="hidden" name="nodeType" value={nodeType} />
          <input type="hidden" name="id" value={id} />
          <button type="submit" className="admin-btn admin-btn-small admin-btn-danger">
            Delete
          </button>
        </form>
      )}
    </span>
  );
}

/** Add / rename a Section or Subsection — a title is all they carry. */
export function TitleForm({
  nodeType,
  mode,
  parentId,
  id,
  defaultTitle,
  credentialId,
  credentialSlug,
  action,
  label,
}: {
  nodeType: "section" | "subsection";
  mode: "create" | "update";
  parentId?: string;
  id?: string;
  defaultTitle?: string;
  credentialId: string;
  credentialSlug: string;
  action: Action;
  label: string;
}) {
  return (
    <form action={action} className="builder-inline-form">
      <Context credentialId={credentialId} credentialSlug={credentialSlug} />
      <input type="hidden" name="nodeType" value={nodeType} />
      {mode === "create" ? (
        <input type="hidden" name="parentId" value={parentId} />
      ) : (
        <input type="hidden" name="id" value={id} />
      )}
      <label className="sr-only" htmlFor={`${mode}-${nodeType}-${id ?? parentId}`}>
        {label}
      </label>
      <input
        id={`${mode}-${nodeType}-${id ?? parentId}`}
        type="text"
        name="title"
        defaultValue={defaultTitle}
        placeholder={label}
        maxLength={200}
        required
      />
      <button type="submit" className="admin-btn admin-btn-small">
        {mode === "create" ? "Add" : "Rename"}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Unit editors
// ---------------------------------------------------------------------------

interface UnitFormProps {
  mode: "create" | "update";
  unitType: UnitType;
  parentId?: string;
  unit?: BuilderUnit;
  /** SERVER-SIDE MCQ payload, for pre-filling the edit form. Never sent to a learner. */
  mcq?: McqContent | null;
  reading?: { html: string } | null;
  video?: { youtubeRef: string; description: string | null } | null;
  pdf?: { filename: string | null; byteSize: number | null; description: string | null } | null;
  credentialId: string;
  credentialSlug: string;
  action: Action;
}

const TYPE_LABEL: Record<UnitType, string> = {
  video: "Video",
  reading: "Reading",
  pdf: "PDF",
  mcq: "MCQ",
};

/**
 * Optional prose for a video / PDF unit. Plain text on purpose: a Reading unit is the
 * place for rich content (it has a sanitiser), and keeping this a text node means the
 * player escapes it on render with no XSS surface.
 */
function DescriptionField({
  keyPrefix,
  defaultValue,
  what,
}: {
  keyPrefix: string;
  defaultValue: string;
  what: string;
}) {
  return (
    <>
      <label htmlFor={`${keyPrefix}-description`}>Description (optional)</label>
      <textarea
        id={`${keyPrefix}-description`}
        name="description"
        rows={4}
        maxLength={2000}
        defaultValue={defaultValue}
        placeholder={`What this ${what} covers, and what the learner should take from it.`}
      />
      <p className="admin-hint">
        Shown to the learner above the {what}. Plain text — for headings, lists or links, add a
        Reading unit instead.
      </p>
    </>
  );
}

/**
 * One unit editor per type. The type is a hidden field, not a user-selectable dropdown
 * with conditional fields — that keeps every form a complete, valid submission with no
 * client-side branching, and the server still re-validates the type regardless.
 */
export function UnitForm({
  mode,
  unitType,
  parentId,
  unit,
  mcq,
  reading,
  video,
  pdf,
  credentialId,
  credentialSlug,
  action,
}: UnitFormProps) {
  const key = `${mode}-${unitType}-${unit?.id ?? parentId}`;

  return (
    // A PDF unit posts a file, so this form must be multipart. Harmless for the other
    // types, and it keeps ONE unit form rather than a second near-identical one.
    <form action={action} className="admin-form builder-unit-form" encType="multipart/form-data">
      <Context credentialId={credentialId} credentialSlug={credentialSlug} />
      <input type="hidden" name="nodeType" value="unit" />
      <input type="hidden" name="unitType" value={unitType} />
      {mode === "create" ? (
        <input type="hidden" name="parentId" value={parentId} />
      ) : (
        <input type="hidden" name="id" value={unit?.id} />
      )}

      <label htmlFor={`${key}-title`}>Unit title</label>
      <input
        id={`${key}-title`}
        type="text"
        name="title"
        defaultValue={unit?.title}
        maxLength={200}
        required
      />

      {unitType === "video" && (
        <>
          <label htmlFor={`${key}-youtube`}>YouTube video URL or ID</label>
          <input
            id={`${key}-youtube`}
            type="text"
            name="youtubeRef"
            defaultValue={video?.youtubeRef}
            placeholder="https://www.youtube.com/watch?v=… or an 11-character video ID"
            required
          />
          <p className="admin-hint">
            YouTube only. Embed code, other hosts and non-YouTube URLs are rejected — the player
            builds the embed itself from the validated video ID.
          </p>
          <DescriptionField keyPrefix={key} defaultValue={video?.description ?? ""} what="video" />
        </>
      )}

      {unitType === "reading" && (
        <>
          <label htmlFor={`${key}-html`}>Reading content (HTML)</label>
          <textarea
            id={`${key}-html`}
            name="html"
            rows={12}
            defaultValue={reading?.html}
            placeholder="<h2>Heading</h2><p>Body text…</p>"
            required
          />
          <p className="admin-hint">
            Headings, paragraphs, lists, links, images and tables are supported. Scripts, iframes,
            embedded objects, forms and event handlers are rejected.
          </p>
        </>
      )}

      {unitType === "pdf" && (
        <>
          <label htmlFor={`${key}-pdf`}>PDF file</label>
          <input id={`${key}-pdf`} type="file" name="pdf" accept="application/pdf" required={!pdf} />
          {pdf && unit?.id ? (
            // The learner route gates on enrolment, so it 404s the admin who authored this.
            // Without this preview an uploaded PDF was unviewable by the only person who
            // needs to check it.
            <div className="builder-pdf-current">
              <object
                className="builder-pdf-preview"
                data={`/admin/units/${encodeURIComponent(unit.id)}/pdf`}
                type="application/pdf"
              >
                <p className="admin-hint">
                  No inline PDF viewer here —{" "}
                  <a
                    href={`/admin/units/${encodeURIComponent(unit.id)}/pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    open it in a new tab
                  </a>
                  .
                </p>
              </object>
              <p className="admin-hint">
                Currently: <strong>{pdf.filename ?? "PDF"}</strong>
                {pdf.byteSize ? ` (${Math.round(pdf.byteSize / 1024)} KB)` : ""} ·{" "}
                <a
                  href={`/admin/units/${encodeURIComponent(unit.id)}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open in a new tab
                </a>
                . Choosing a new file replaces it; leaving this empty keeps the current one.
              </p>
            </div>
          ) : null}
          <p className="admin-hint">
            PDF only, up to 25 MB. The file is stored privately and is served only to learners
            enrolled in this Micro Credential — it never gets a public URL.
          </p>
          <DescriptionField keyPrefix={key} defaultValue={pdf?.description ?? ""} what="document" />
        </>
      )}

      {unitType === "mcq" && <McqFields keyPrefix={key} mcq={mcq ?? null} />}

      <button type="submit" className="admin-btn admin-btn-primary">
        {mode === "create" ? `Add ${TYPE_LABEL[unitType]} unit` : "Save unit"}
      </button>
    </form>
  );
}

/**
 * The MCQ grid.
 *
 * Question and option ids are round-tripped as hidden fields so re-saving a unit keeps the
 * ids stable — the answers already recorded in assessment_attempts reference them, and
 * renumbering underneath a graded attempt would orphan its data.
 *
 * The correct answer is a plain <select>. It is a convenience for the author only: the
 * server re-validates that exactly one correct option was chosen and that it names a real
 * option on that question, and the answer key never leaves the server afterwards.
 */
function McqFields({ keyPrefix, mcq }: { keyPrefix: string; mcq: McqContent | null }) {
  const existing = mcq?.questions ?? [];
  // Render every existing question plus two empty slots to grow into.
  const slots = Math.min(MCQ_MAX_QUESTIONS, Math.max(existing.length + 2, 3));

  return (
    <>
      <div className="builder-mcq-meta">
        <span>
          <label htmlFor={`${keyPrefix}-passmark`}>Pass mark (%)</label>
          <input
            id={`${keyPrefix}-passmark`}
            type="number"
            name="passMark"
            min={0}
            max={100}
            step={1}
            defaultValue={mcq?.passMark ?? 50}
          />
        </span>
        <span>
          <label htmlFor={`${keyPrefix}-attempts`}>Attempt limit</label>
          <input
            id={`${keyPrefix}-attempts`}
            type="number"
            name="attemptLimit"
            min={1}
            step={1}
            defaultValue={mcq?.attemptLimit ?? 1}
          />
        </span>
      </div>

      {/* Which quizzes decide the certificate.
          A hidden "0" pairs with the checkbox so an UNTICKED box still posts a value —
          an unchecked checkbox sends nothing, which the server would otherwise read as
          "not specified" and default back to true, making the box impossible to turn off.
          Ticked by default: that matches the Day 5 rule, where every visible quiz counts. */}
      <input type="hidden" name="countsTowardCertificate" value="0" />
      <label className="admin-check" htmlFor={`${keyPrefix}-counts`}>
        <input
          id={`${keyPrefix}-counts`}
          type="checkbox"
          name="countsTowardCertificate"
          value="1"
          defaultChecked={mcq?.countsTowardCertificate !== false}
        />
        <span>Counts toward the certificate</span>
      </label>
      <p className="admin-hint">
        Ticked: this quiz is required, and its score is averaged with the other counting
        quizzes and compared against the credential&rsquo;s pass threshold. Unticked: it is
        practice only — a learner can skip it, and it is ignored by certificate eligibility.
      </p>

      {Array.from({ length: slots }, (_, qi) => {
        const n = qi + 1;
        const q = existing[qi];
        const optionSlots = Math.min(
          MCQ_MAX_OPTIONS,
          Math.max((q?.options.length ?? 0) + 1, 4),
        );

        return (
          <fieldset key={n} className="builder-mcq-question">
            <legend>Question {n}</legend>
            <input type="hidden" name={`q${n}_id`} value={q?.id ?? ""} />

            <label htmlFor={`${keyPrefix}-q${n}-prompt`}>Prompt</label>
            <input
              id={`${keyPrefix}-q${n}-prompt`}
              type="text"
              name={`q${n}_prompt`}
              defaultValue={q?.prompt}
              maxLength={2000}
              placeholder={qi < 1 ? "Required" : "Leave blank to skip"}
            />

            {Array.from({ length: optionSlots }, (_, oi) => {
              const m = oi + 1;
              const option = q?.options[oi];
              return (
                <span key={m} className="builder-mcq-option">
                  <input type="hidden" name={`q${n}_opt${m}_id`} value={option?.id ?? ""} />
                  <label htmlFor={`${keyPrefix}-q${n}-opt${m}`}>Option {m}</label>
                  <input
                    id={`${keyPrefix}-q${n}-opt${m}`}
                    type="text"
                    name={`q${n}_opt${m}`}
                    defaultValue={option?.text}
                    maxLength={500}
                  />
                </span>
              );
            })}

            <label htmlFor={`${keyPrefix}-q${n}-correct`}>Correct option</label>
            <select
              id={`${keyPrefix}-q${n}-correct`}
              name={`q${n}_correct`}
              defaultValue={q?.correctOptionIds[0] ?? ""}
            >
              <option value="">— choose —</option>
              {Array.from({ length: optionSlots }, (_, oi) => {
                const m = oi + 1;
                const id = q?.options[oi]?.id ?? `o${m}`;
                return (
                  <option key={m} value={id}>
                    Option {m}
                  </option>
                );
              })}
            </select>
          </fieldset>
        );
      })}
      <p className="admin-hint">
        Each question needs a prompt, at least two options and exactly one correct answer. The
        answer key is stored server-side and is never sent to a learner&apos;s browser.
      </p>
    </>
  );
}

/** One collapsed Add-Unit editor per unit type. */
export function AddUnitForms({
  subsectionId,
  credentialId,
  credentialSlug,
  action,
}: {
  subsectionId: string;
  credentialId: string;
  credentialSlug: string;
  action: Action;
}) {
  const types: UnitType[] = ["reading", "video", "pdf", "mcq"];
  return (
    <div className="builder-add-unit">
      {types.map((t) => (
        <details key={t}>
          <summary>Add {TYPE_LABEL[t]} unit</summary>
          <UnitForm
            mode="create"
            unitType={t}
            parentId={subsectionId}
            credentialId={credentialId}
            credentialSlug={credentialSlug}
            action={action}
          />
        </details>
      ))}
    </div>
  );
}
