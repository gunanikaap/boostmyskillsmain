import type { ReactNode } from "react";

/**
 * The site's centred "state" page — one screen with nothing to list: a 404, or an
 * account page a signed-out visitor has landed on.
 *
 * WHY CENTRED, when the catalogue/account pages are left-aligned: those have a content
 * column to align to. A state page has no content, so the same left-hanging stack reads
 * as an unstyled accident in a wide empty viewport. Centring is what makes it look
 * deliberate.
 *
 * This exists so the 404 and the account sign-in prompts are literally the same
 * component rather than three copies of the same markup that drift apart. Typography
 * mirrors the home hero (see `.page-state-title` in globals.css).
 */
export default function PageState({
  chip,
  title,
  text,
  actions,
  note,
}: {
  /** Small green tint chip above the title — a section label ("My learning") or code ("404"). */
  chip?: string;
  title: string;
  text?: ReactNode;
  /** CTA row. Use `.pill` for the primary and `.pill pill-ghost` for the alternative. */
  actions?: ReactNode;
  /** Quiet line under the CTAs. */
  note?: ReactNode;
}) {
  return (
    <div className="page-state">
      <div className="page-state-inner">
        {chip ? <span className="page-state-chip">{chip}</span> : null}
        <h1 className="page-state-title">{title}</h1>
        {text ? <p className="page-state-text">{text}</p> : null}
        {actions ? <div className="page-state-actions">{actions}</div> : null}
        {note ? <p className="page-state-note">{note}</p> : null}
      </div>
    </div>
  );
}
