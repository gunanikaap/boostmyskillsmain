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
  video?: { youtubeRef: string } | null;
  credentialId: string;
  credentialSlug: string;
  action: Action;
}

const TYPE_LABEL: Record<UnitType, string> = {
  video: "Video",
  reading: "Reading",
  mcq: "MCQ",
};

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
  credentialId,
  credentialSlug,
  action,
}: UnitFormProps) {
  const key = `${mode}-${unitType}-${unit?.id ?? parentId}`;

  return (
    <form action={action} className="admin-form builder-unit-form">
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

/** The three Add-Unit editors, one per type, as collapsed disclosures. */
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
  const types: UnitType[] = ["reading", "video", "mcq"];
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
