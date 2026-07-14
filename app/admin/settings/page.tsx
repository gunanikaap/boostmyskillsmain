// Day 7 — admin settings. Currently: maintenance mode.
//
// force-dynamic so the toggle's current state is always read fresh from the database.

import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getMaintenanceState } from "@/lib/settings/maintenance";
import { AdminAlert, AdminBreadcrumb } from "@/components/admin/AdminUi";
import { setMaintenanceAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string; detail?: string }>;
}) {
  await requireAdmin();
  const { ok, err, detail } = await searchParams;
  const state = await getMaintenanceState();

  return (
    <div className="admin-page">
      <AdminBreadcrumb items={[{ href: "/admin", label: "Admin" }, { label: "Settings" }]} />

      <header className="admin-header">
        <h1>Settings</h1>
      </header>

      <AdminAlert ok={ok} err={err} detail={detail} />

      <section className="admin-panel">
        <h2>Maintenance mode</h2>

        <p>
          Status:{" "}
          <span className={`admin-status admin-status-${state.enabled ? "draft" : "published"}`}>
            {state.enabled ? "ON" : "OFF"}
          </span>
        </p>

        {state.enabled ? (
          <div className="admin-alert admin-alert-warn">
            <p>
              Maintenance mode is ON. Learners and anonymous visitors are being redirected to the
              maintenance page.
            </p>
            <p>
              The home page, static assets and the whole admin console remain available, so you can
              always turn it back off from here.
            </p>
          </div>
        ) : (
          <p className="admin-hint">
            While maintenance mode is on, learners and anonymous visitors see the maintenance page
            on the catalogue, programmes, the course player, account pages and certificate
            verification. The home page stays open, and admins keep full access.
          </p>
        )}

        <form action={setMaintenanceAction} className="admin-form">
          <input type="hidden" name="enabled" value={state.enabled ? "false" : "true"} />

          <label htmlFor="maintenance-message">Message shown to learners</label>
          <input
            id="maintenance-message"
            type="text"
            name="message"
            defaultValue={state.message}
            maxLength={500}
            placeholder="BoostMySkills is temporarily undergoing maintenance."
          />
          <p className="admin-hint">Leave blank to use the default message.</p>

          <button
            type="submit"
            className={`admin-btn ${state.enabled ? "admin-btn-primary" : "admin-btn-danger"}`}
          >
            {state.enabled ? "Turn maintenance OFF" : "Turn maintenance ON"}
          </button>
        </form>

        {state.updatedAt && (
          <p className="admin-hint">
            Last changed {new Date(state.updatedAt).toLocaleString("en-GB")}.
          </p>
        )}
      </section>
    </div>
  );
}
