import { redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/getCurrentUser";
import { getCredentialPlayer } from "@/lib/player/playerData";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Course player | BoostMySkills",
  robots: { index: false, follow: false },
};

// Entry point for the player. Server-side gating:
//   * anonymous            -> /local-auth
//   * not enrolled / no access -> back to the public course page
//   * accessible           -> redirect to the first unit
export default async function LearnCredentialPage({
  params,
}: {
  params: Promise<{ credentialSlug: string }>;
}) {
  const { credentialSlug } = await params;

  const user = await getCurrentUser();
  if (!user) redirect(`/local-auth`);

  const player = await getCredentialPlayer(user.id, credentialSlug);
  if (!player) {
    // Draft/hidden/ancestor-hidden OR not enrolled -> do not reveal anything.
    redirect(`/courses/${encodeURIComponent(credentialSlug)}`);
  }

  if (player.orderedUnitIds.length > 0) {
    redirect(`/learn/${encodeURIComponent(credentialSlug)}/${player.orderedUnitIds[0]}`);
  }

  return (
    <div className="container">
      <section className="programs_section">
        <div className="page-head">
          <span className="eyebrow">Course player</span>
          <h1 className="page-title">{player.credential.title}</h1>
        </div>
        <p className="course_paragraph">Content for this micro-credential is being prepared.</p>
        <Link href="/account/learning" className="course_not_enrolle_btn">
          Back to My learning
        </Link>
      </section>
    </div>
  );
}
