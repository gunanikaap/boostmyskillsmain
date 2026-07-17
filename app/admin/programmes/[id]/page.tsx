import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getAdminProgramme } from "@/lib/admin/content/programmes";
import { listAdminCredentials } from "@/lib/admin/content/credentials";
import { getPublishReadiness } from "@/lib/admin/content/publishing";
import {
  AdminAlert,
  AdminBreadcrumb,
  BannerField,
  PublishControls,
  StatusBadge,
} from "@/components/admin/AdminUi";
import {
  hideProgrammeAction,
  publishProgrammeAction,
  unhideProgrammeAction,
  updateProgrammeAction,
  uploadProgrammeBannerAction,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function EditProgrammePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string; fields?: string }>;
}) {
  const admin = await requireAdmin();
  const { id } = await params;
  const { ok, err, fields } = await searchParams;

  const result = await getAdminProgramme(admin.id, id);
  if (!result.ok) notFound();
  const programme = result.value;

  const credentialsResult = await listAdminCredentials(admin.id);
  const allCredentials = credentialsResult.ok ? credentialsResult.value : [];

  const readiness = await getPublishReadiness(admin.id, "programme", id);
  const blockers = readiness.ok && !readiness.value.ok ? readiness.value.errors : {};

  const linkedIds = new Set(programme.credentials.map((c) => c.id));

  // Linked credentials first, in their stored content_links order, so the checkbox
  // order the admin sees is the order that will be saved back.
  const ordered = [
    ...programme.credentials
      .map((c) => allCredentials.find((a) => a.id === c.id))
      .filter((c): c is (typeof allCredentials)[number] => Boolean(c)),
    ...allCredentials.filter((c) => !linkedIds.has(c.id)),
  ];

  const isLive =
    programme.publication_status === "published" && programme.visibility === "visible";

  return (
    <main className="admin-main">
      <AdminBreadcrumb
        items={[
          { href: "/admin/content", label: "Content" },
          { href: "/admin/programmes", label: "Micro Programmes" },
          { label: programme.title },
        ]}
      />
      <header className="admin-header">
        <h1>{programme.title}</h1>
        <p className="admin-user">
          <StatusBadge status={programme.publication_status} visibility={programme.visibility} />{" "}
          <span className="admin-mono">{programme.slug}</span>
          {isLive && (
            <>
              {" "}
              ·{" "}
              <Link href={`/programs/${programme.slug}`} target="_blank">
                View public page ↗
              </Link>
            </>
          )}
        </p>
      </header>

      <AdminAlert ok={ok} err={err} fields={fields} />

      <div className="admin-detail">
        <div className="admin-detail-main">
          <form action={updateProgrammeAction} className="admin-form">
            <input type="hidden" name="id" value={programme.id} />
            <label>
              <span>Name *</span>
              <input name="title" defaultValue={programme.title} required maxLength={200} />
            </label>
            <label>
              <span>Number</span>
              <input name="code" defaultValue={programme.code ?? ""} maxLength={32} />
            </label>
            <label>
              <span>Organisation *</span>
              <input
                name="organisation"
                defaultValue={programme.organisation ?? ""}
                required
                maxLength={200}
              />
            </label>
            <label>
              <span>About / context *</span>
              <textarea
                name="summary"
                defaultValue={programme.summary ?? ""}
                rows={6}
                required
                maxLength={5000}
              />
            </label>
            <label>
              <span>Slug</span>
              <input name="slug" defaultValue={programme.slug} maxLength={120} />
            </label>

            <fieldset className="admin-fieldset">
              <legend>Linked Micro Credentials</legend>
              {ordered.length === 0 ? (
                <p className="admin-empty">
                  No Micro Credentials exist yet.{" "}
                  <Link href="/admin/credentials/new">Create one</Link>.
                </p>
              ) : (
                <ul className="admin-checklist">
                  {ordered.map((credential) => (
                    <li key={credential.id} className="admin-checkrow">
                      <label className="admin-check">
                        <input
                          type="checkbox"
                          name="credentialIds"
                          value={credential.id}
                          defaultChecked={linkedIds.has(credential.id)}
                        />
                        <span>
                          {credential.title}{" "}
                          <span className="admin-mono">{credential.code ?? "—"}</span>{" "}
                          <StatusBadge
                            status={credential.publication_status}
                            visibility={credential.visibility}
                          />
                        </span>
                      </label>
                      {/* Outside the <label> on purpose: inside it, clicking this link would
                          also toggle the checkbox it is labelling. */}
                      <Link
                        className="admin-btn admin-btn-small"
                        href={`/admin/credentials/${credential.id}`}
                      >
                        Open
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <p className="admin-hint">
                Already-linked credentials are listed first, in their saved order. Publishing this
                programme does not publish them; a learner registering fans out only into the ones
                that are published and visible.
              </p>
            </fieldset>

            <div className="admin-form-actions">
              <button type="submit" className="admin-btn admin-btn-primary">
                Save changes
              </button>
            </div>
          </form>
        </div>

        <aside className="admin-side">
          <section className="admin-panel">
            <h2>Publishing</h2>
            {Object.keys(blockers).length > 0 && (
              <div className="admin-alert admin-alert-warn">
                <p>Cannot be published yet:</p>
                <ul>
                  {Object.entries(blockers).map(([field, message]) => (
                    <li key={field}>{message}</li>
                  ))}
                </ul>
              </div>
            )}
            <PublishControls
              nodeType="programme"
              id={programme.id}
              status={programme.publication_status}
              visibility={programme.visibility}
              publishAction={publishProgrammeAction}
              hideAction={hideProgrammeAction}
              unhideAction={unhideProgrammeAction}
            />
          </section>

          <BannerField
            nodeType="programme"
            id={programme.id}
            bannerUrl={programme.banner_url}
            action={uploadProgrammeBannerAction}
          />
        </aside>
      </div>

      <p className="admin-foot">
        <Link href="/admin/programmes">← Micro Programmes</Link>
      </p>
    </main>
  );
}
