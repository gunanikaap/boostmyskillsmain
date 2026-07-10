// Player navigation sidebar (server component). Ordered Section > Subsection >
// Unit list with the current unit highlighted and each unit's progress state.
// Only effectively-visible, accessible units are present (the data layer filters
// them), so nothing here can leak inaccessible content.

import Link from "next/link";
import type { CredentialPlayer, PlayerUnitNav } from "@/lib/player/playerData";

const TYPE_LABEL: Record<string, string> = {
  reading: "Reading",
  video: "Video",
  mcq: "Quiz",
  unknown: "Unit",
};

function StatusDot({ unit }: { unit: PlayerUnitNav }) {
  const label =
    unit.status === "completed"
      ? "Completed"
      : unit.status === "in_progress"
        ? "In progress"
        : "Not started";
  return <span className="player-unit-dot" data-status={unit.status} title={label} aria-label={label} />;
}

export function PlayerSidebar({
  player,
  currentUnitId,
}: {
  player: CredentialPlayer;
  currentUnitId: string;
}) {
  return (
    <nav className="player-sidebar" aria-label="Course contents">
      <div className="player-sidebar-head">
        <span className="player-progress-pct">{player.progress.percentage}%</span>
        <span className="player-progress-label">
          {player.progress.completed} of {player.progress.total} units complete
        </span>
        <div
          className="learning-progress-track"
          role="progressbar"
          aria-valuenow={player.progress.percentage}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span
            className="learning-progress-fill"
            style={{ width: `${player.progress.percentage}%` }}
          />
        </div>
      </div>

      <ol className="player-sections">
        {player.sections.map((section) => (
          <li key={section.id} className="player-section">
            <div className="player-section-title">{section.title}</div>
            <ol className="player-subsections">
              {section.subsections.map((sub) => (
                <li key={sub.id} className="player-subsection">
                  <div className="player-subsection-title">{sub.title}</div>
                  <ul className="player-units">
                    {sub.units.map((unit) => {
                      const active = unit.id === currentUnitId;
                      return (
                        <li key={unit.id}>
                          <Link
                            href={`/learn/${player.credential.slug}/${unit.id}`}
                            className="player-unit-link"
                            data-active={active}
                            aria-current={active ? "page" : undefined}
                          >
                            <StatusDot unit={unit} />
                            <span className="player-unit-text">{unit.title}</span>
                            <span className="player-unit-type">{TYPE_LABEL[unit.unitType]}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </nav>
  );
}
