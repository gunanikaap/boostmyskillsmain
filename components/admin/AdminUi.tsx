// Small shared server components for the Day 6 admin console. Deliberately plain
// and functional — Day 6 builds admin CRUD, not a design system (Step 6: "Keep UI
// simple and functional. Do not build complex design.").

import Link from "next/link";
import type { AdminErrorCode, PublicationStatus, Visibility } from "@/lib/admin/content/types";

/** The learner-visible state of a node, derived from the two independent columns. */
export function StatusBadge({
  status,
  visibility,
}: {
  status: PublicationStatus;
  visibility: Visibility;
}) {
  // A node is only live when BOTH axes allow it (and its ancestors do too — the
  // catalogue enforces that part). Draft always reads as draft, hidden or not.
  const label =
    status !== "published" ? status : visibility === "visible" ? "published" : "hidden";

  return <span className={`admin-status admin-status-${label}`}>{label}</span>;
}

const ERROR_MESSAGES: Record<AdminErrorCode, string> = {
  forbidden: "You are not allowed to perform that action.",
  invalid_input: "Please correct the highlighted fields.",
  not_found: "That item no longer exists.",
  slug_taken: "That slug is already in use. Try a different title or slug.",
  invalid_link: "One or more selected Micro Credentials could not be linked.",
  not_publishable: "This cannot be published yet — the fields below are required.",
  banner_rejected: "The banner image was rejected.",
  storage_failed: "The banner could not be stored. The content itself was not changed.",
  conflict: "That change conflicted with another update. Try again.",
};

const SUCCESS_MESSAGES: Record<string, string> = {
  created: "Created as a draft.",
  saved: "Changes saved.",
  linked: "Linked Micro Credentials saved.",
  published: "Published — now visible to learners.",
  hided: "Hidden — no longer visible to learners.", // "hide" + "ed"
  unhided: "Unhidden — visible to learners again.", // "unhide" + "ed"
  banner: "Banner uploaded.",
  // Day 7 — builder, certification rule, maintenance mode.
  added: "Added.",
  moved: "Order updated — learners see the new order immediately.",
  archived: "Archived — hidden from learners. Nothing was deleted.",
  deleted: "Deleted.",
  rule: "Certification rule saved. Certificates already issued are unchanged.",
  maintenance_on: "Maintenance mode is ON. Learners now see the maintenance page.",
  maintenance_off: "Maintenance mode is OFF. The site is open again.",
};

/**
 * Renders the ?ok= / ?err= feedback the server actions redirect back with.
 *
 * `detail` carries a single human-readable reason from our OWN validators (Day 7). It is
 * never a driver message, so it cannot leak SQL, a stack trace, a path or a secret.
 */
export function AdminAlert({
  ok,
  err,
  fields,
  detail,
}: {
  ok?: string;
  err?: string;
  fields?: string;
  detail?: string;
}) {
  if (ok && SUCCESS_MESSAGES[ok]) {
    return <p className="admin-alert admin-alert-ok">{SUCCESS_MESSAGES[ok]}</p>;
  }
  if (err) {
    const message = ERROR_MESSAGES[err as AdminErrorCode] ?? "Something went wrong.";
    const failed = (fields ?? "").split(",").filter(Boolean);
    return (
      <div className="admin-alert admin-alert-err">
        <p>{message}</p>
        {detail && <p>{detail}</p>}
        {failed.length > 0 && (
          <ul>
            {failed.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return null;
}

/**
 * Publish / hide / unhide controls.
 *
 * These are forms, not links: a state change must be a POST-ed server action that
 * re-checks requireAdmin, never something a GET (or a crawler) can trigger.
 */
export function PublishControls({
  nodeType,
  id,
  status,
  visibility,
  publishAction,
  hideAction,
  unhideAction,
}: {
  nodeType: "project" | "credential" | "programme";
  id: string;
  status: PublicationStatus;
  visibility: Visibility;
  publishAction: (formData: FormData) => Promise<void>;
  hideAction: (formData: FormData) => Promise<void>;
  unhideAction: (formData: FormData) => Promise<void>;
}) {
  const isPublished = status === "published";
  const isHidden = visibility === "hidden";

  return (
    <div className="admin-actions">
      {!isPublished && (
        <form action={publishAction}>
          <input type="hidden" name="nodeType" value={nodeType} />
          <input type="hidden" name="id" value={id} />
          <button type="submit" className="admin-btn admin-btn-primary">
            Publish
          </button>
        </form>
      )}
      {isPublished && !isHidden && (
        <form action={hideAction}>
          <input type="hidden" name="nodeType" value={nodeType} />
          <input type="hidden" name="id" value={id} />
          <button type="submit" className="admin-btn">
            Hide
          </button>
        </form>
      )}
      {isPublished && isHidden && (
        <form action={unhideAction}>
          <input type="hidden" name="nodeType" value={nodeType} />
          <input type="hidden" name="id" value={id} />
          <button type="submit" className="admin-btn admin-btn-primary">
            Unhide
          </button>
        </form>
      )}
    </div>
  );
}

/** Banner upload + preview. Shows a placeholder when the node has no banner. */
export function BannerField({
  nodeType,
  id,
  bannerUrl,
  action,
}: {
  nodeType: "project" | "credential" | "programme";
  id: string;
  bannerUrl: string | null;
  action: (formData: FormData) => Promise<void>;
}) {
  return (
    <section className="admin-panel">
      <h2>Banner</h2>
      <div className="admin-banner-preview">
        {bannerUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={bannerUrl} alt="" className="admin-banner-img" />
        ) : (
          <div className="admin-banner-empty">No banner uploaded</div>
        )}
      </div>
      <form action={action} encType="multipart/form-data" className="admin-banner-form">
        <input type="hidden" name="nodeType" value={nodeType} />
        <input type="hidden" name="id" value={id} />
        <input
          type="file"
          name="banner"
          // A hint for the file picker only — the real gate is server-side
          // (type + magic bytes + 2 MB), see lib/admin/content/validators.ts.
          accept="image/jpeg,image/png,image/webp"
          required
        />
        <button type="submit" className="admin-btn">
          Upload banner
        </button>
      </form>
      <p className="admin-hint">JPEG, PNG or WEBP. Maximum 2 MB. Landscape recommended.</p>
    </section>
  );
}

export function AdminBreadcrumb({ items }: { items: Array<{ href?: string; label: string }> }) {
  return (
    <nav className="admin-crumb">
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`}>
          {i > 0 && <span aria-hidden="true"> / </span>}
          {item.href ? <Link href={item.href}>{item.label}</Link> : <span>{item.label}</span>}
        </span>
      ))}
    </nav>
  );
}
