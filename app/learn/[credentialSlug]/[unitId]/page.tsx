import { redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { getCredentialPlayer } from "@/lib/player/playerData";
import { getUnitForLearner } from "@/lib/player/getUnitForLearner";
import { getAssessmentAttempts, getRemainingAttempts } from "@/lib/player/mcq";
import { markUnitOpened } from "@/lib/player/markComplete";
import { PlayerSidebar } from "@/components/learner/player/PlayerSidebar";
import { PlayerUnitView } from "@/components/learner/player/PlayerUnitView";
import { markCompleteAction } from "../actions";
import { ArrowRight } from "@/components/learner/icons";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Course player | BoostMySkills",
  robots: { index: false, follow: false },
};

export default async function LearnUnitPage({
  params,
  searchParams,
}: {
  params: Promise<{ credentialSlug: string; unitId: string }>;
  searchParams: Promise<{ done?: string; mcq?: string }>;
}) {
  const { credentialSlug, unitId } = await params;
  const sp = await searchParams;

  const user = await getCurrentUser();
  if (!user) redirect("/local-auth");

  // Enrolment-gated player tree (null => draft/hidden/ancestor-hidden or not enrolled).
  const player = await getCredentialPlayer(user.id, credentialSlug);
  if (!player) redirect(`/courses/${encodeURIComponent(credentialSlug)}`);

  // Full per-unit authorization, INCLUDING the route-credential/unit binding
  // (D4-CODEX-001): a unit that belongs to a DIFFERENT credential the learner
  // also happens to be enrolled in yields `credential_mismatch` here, so it is
  // never rendered under this credential's player. Any inaccessible/mismatched
  // unit sends the learner to the first accessible unit of THIS credential.
  const access = await getUnitForLearner(user.id, credentialSlug, unitId);
  if (!access.ok) {
    if (player.orderedUnitIds.length > 0) {
      redirect(`/learn/${encodeURIComponent(credentialSlug)}/${player.orderedUnitIds[0]}`);
    }
    redirect(`/courses/${encodeURIComponent(credentialSlug)}`);
  }
  const unit = access.unit;

  // Opening a unit records in_progress (never downgrades a completed unit).
  await markUnitOpened(user.id, credentialSlug, unitId);

  // Locate this unit in the nav tree for its title / status / prev-next.
  const flatUnits = player.sections.flatMap((s) =>
    s.subsections.flatMap((sub) =>
      sub.units.map((u) => ({ ...u, sectionTitle: s.title, subsectionTitle: sub.title })),
    ),
  );
  const navUnit = flatUnits.find((u) => u.id === unitId) ?? null;
  const idx = player.orderedUnitIds.indexOf(unitId);
  const prevId = idx > 0 ? player.orderedUnitIds[idx - 1] : null;
  const nextId =
    idx >= 0 && idx < player.orderedUnitIds.length - 1 ? player.orderedUnitIds[idx + 1] : null;

  // MCQ attempt state (server-computed; answer key never included).
  const isMcq = unit.unitType === "mcq";
  const remaining = isMcq ? await getRemainingAttempts(user.id, unitId) : null;
  const attempts = isMcq ? await getAssessmentAttempts(user.id, unitId) : [];
  const latestAttempt = attempts.length > 0 ? attempts[0] : null;

  const alreadyComplete = navUnit?.status === "completed";
  const markCompleteForm =
    // A PDF is passive content like a reading or a video: the learner marks it complete.
    // (An MCQ is completed by being graded, so it is deliberately excluded.)
    unit.unitType === "reading" || unit.unitType === "video" || unit.unitType === "pdf" ? (
      alreadyComplete ? (
        <p className="unit-done-note">Completed ✓</p>
      ) : (
        <form action={markCompleteAction} className="mark-complete-form">
          <input type="hidden" name="credentialSlug" value={credentialSlug} />
          <input type="hidden" name="unitId" value={unitId} />
          <button type="submit" className="course_not_enrolle_btn">
            Mark complete
            <ArrowRight size={16} />
          </button>
        </form>
      )
    ) : null;

  const codeLabel = [player.credential.code, player.credential.projectCode]
    .filter(Boolean)
    .join(" | ");

  return (
    <div className="player-layout">
      <PlayerSidebar player={player} currentUnitId={unitId} />

      <article className="player-main">
        <div className="player-breadcrumb">
          <Link href="/account/learning">My learning</Link>
          <span aria-hidden="true"> / </span>
          <Link href={`/courses/${player.credential.slug}`}>{player.credential.title}</Link>
        </div>

        <header className="player-unit-header">
          {codeLabel ? <span className="course-code">{codeLabel}</span> : null}
          <h1 className="player-unit-title">{navUnit?.title ?? unit.title}</h1>
          {navUnit ? (
            <p className="player-unit-crumbs">
              {navUnit.sectionTitle} · {navUnit.subsectionTitle}
            </p>
          ) : null}
        </header>

        <div className="player-unit-content">
          <PlayerUnitView
            unit={unit}
            credentialSlug={credentialSlug}
            markCompleteForm={markCompleteForm}
            justCompleted={sp.done === "1"}
            latestAttempt={latestAttempt}
            remaining={remaining}
            mcqFeedback={sp.mcq?.startsWith("error-") ? sp.mcq.slice("error-".length) : null}
          />
        </div>

        <nav className="player-prevnext" aria-label="Unit navigation">
          {prevId ? (
            <Link href={`/learn/${player.credential.slug}/${prevId}`} className="player-nav-btn">
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          {nextId ? (
            <Link href={`/learn/${player.credential.slug}/${nextId}`} className="player-nav-btn">
              Next →
            </Link>
          ) : (
            <Link href="/account/learning" className="player-nav-btn">
              Finish → My learning
            </Link>
          )}
        </nav>
      </article>
    </div>
  );
}
