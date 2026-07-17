// Renders the current unit's content (server component). Switches on unit type:
//   reading -> sanitised HTML (sanitizer output ONLY) + safe asset placeholders
//   video   -> validated YouTube embed (built from a validated id) or a fallback
//   mcq     -> prior graded result (locked) or the interactive answer form
// Correct answers never reach this component: the unit prop carries only the
// learner-safe MCQ (no answer key).

import Link from "next/link";
import type { LearnerUnit } from "@/lib/player/getUnitForLearner";
import type { GradeResult, PdfContent, ReadingContent, VideoContent } from "@/lib/player/types";
import type { StoredAttempt, RemainingAttempts } from "@/lib/player/mcq";
import { renderableReadingHtml } from "@/lib/player/unitContent";
import { youTubeEmbedUrl, youTubeWatchUrl } from "@/lib/player/youtube";
import { planStorageKeyForStaticAsset } from "@/lib/storage/olxAssetMapping";
import { McqForm } from "./McqForm";
import { ArrowRight } from "@/components/learner/icons";

function ReadingView({ reading, credentialSlug }: { reading: ReadingContent; credentialSlug: string }) {
  const safeHtml = renderableReadingHtml(reading);
  return (
    <div className="unit-reading">
      {reading.title ? <h3 className="unit-subtitle">{reading.title}</h3> : null}
      {/* Only sanitizer output is ever passed to dangerouslySetInnerHTML. */}
      <div className="reading-body" dangerouslySetInnerHTML={{ __html: safeHtml }} />
      {reading.assets.length > 0 ? (
        <div className="reading-assets">
          <h4 className="unit-subtitle">Attachments</h4>
          <ul>
            {reading.assets.map((a) => {
              const planned = planStorageKeyForStaticAsset(credentialSlug, a.staticRef);
              return (
                <li key={a.staticRef} className="reading-asset">
                  <span className="reading-asset-label">{a.label}</span>
                  <span className="reading-asset-meta">
                    private asset · planned key <code>{planned.plannedKey}</code>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A PDF unit. The src is the enrolment-checked route, NOT a storage URL — the object is
 * private and has none. The route re-derives the learner and re-checks enrolment plus the
 * unit's exact path in this credential on every request, so linking to it here grants
 * nothing on its own.
 */
function PdfView({
  pdf,
  credentialSlug,
  unitId,
}: {
  pdf: PdfContent;
  credentialSlug: string;
  unitId: string;
}) {
  const src = `/learn/${encodeURIComponent(credentialSlug)}/${encodeURIComponent(unitId)}/pdf`;
  return (
    <div className="unit-pdf">
      <UnitDescription description={pdf.description} />
      <object className="unit-pdf-frame" data={src} type="application/pdf">
        {/* Shown when the browser has no inline PDF viewer — never a dead end. */}
        <p className="unit-pdf-fallback">
          Your browser can&rsquo;t display this PDF inline.{" "}
          <a href={src} target="_blank" rel="noopener noreferrer">
            Open {pdf.filename ?? "the PDF"} in a new tab
          </a>
          .
        </p>
      </object>
      <p className="unit-pdf-meta">
        <a href={src} target="_blank" rel="noopener noreferrer">
          Open in a new tab
        </a>
        {pdf.byteSize ? <span> · {Math.round(pdf.byteSize / 1024)} KB</span> : null}
      </p>
    </div>
  );
}

/**
 * The author's optional note for a video / PDF unit.
 *
 * Rendered as a TEXT node, never with dangerouslySetInnerHTML — React escapes it, so an
 * admin cannot inject markup through a description. Newlines are preserved with CSS
 * (`white-space: pre-line`) rather than by converting them to <br>, which would mean
 * building HTML.
 */
function UnitDescription({ description }: { description: string | null }) {
  if (!description) return null;
  return <p className="unit-description">{description}</p>;
}

function VideoView({ video }: { video: VideoContent }) {
  const embed = youTubeEmbedUrl(video.youtubeRef);
  const watch = youTubeWatchUrl(video.youtubeRef);
  if (!embed) {
    return (
      <div className="unit-video">
        <UnitDescription description={video.description} />
        <div className="video-fallback">
          This video is currently unavailable. Please check back later.
        </div>
      </div>
    );
  }
  return (
    <div className="unit-video">
      {video.title ? <h3 className="unit-subtitle">{video.title}</h3> : null}
      <UnitDescription description={video.description} />
      <div className="video-embed">
        {/* The src is built by us from a validated 11-char id — never raw iframe HTML. */}
        <iframe
          src={embed}
          title={video.title ?? "Course video"}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          loading="lazy"
        />
      </div>
      {watch ? (
        <p className="video-fallback-link">
          Trouble viewing?{" "}
          <a href={watch} target="_blank" rel="noopener noreferrer nofollow">
            Open on YouTube
          </a>
        </p>
      ) : null}
    </div>
  );
}

function GradeResultCard({ result }: { result: GradeResult }) {
  return (
    <div className="mcq-result" data-passed={result.passed} role="status" aria-live="polite">
      <p className="mcq-result-headline">
        {result.passed ? "Passed" : "Not passed"} — {result.percentage}%
      </p>
      <p className="mcq-result-detail">
        You scored {result.score} of {result.maxScore}. Pass mark is {result.passMark}%.
      </p>
    </div>
  );
}

export function PlayerUnitView({
  unit,
  credentialSlug,
  markCompleteForm,
  justCompleted,
  latestAttempt,
  remaining,
  mcqFeedback,
}: {
  unit: LearnerUnit;
  credentialSlug: string;
  markCompleteForm: React.ReactNode;
  justCompleted: boolean;
  latestAttempt: (StoredAttempt & { result?: GradeResult }) | null;
  remaining: RemainingAttempts | null;
  mcqFeedback: string | null;
}) {
  if (unit.unitType === "reading" && unit.reading) {
    return (
      <>
        <ReadingView reading={unit.reading} credentialSlug={credentialSlug} />
        {markCompleteForm}
        {justCompleted ? <p className="unit-done-note">Marked complete ✓</p> : null}
      </>
    );
  }

  if (unit.unitType === "video" && unit.video) {
    return (
      <>
        <VideoView video={unit.video} />
        {markCompleteForm}
        {justCompleted ? <p className="unit-done-note">Marked complete ✓</p> : null}
      </>
    );
  }

  if (unit.unitType === "pdf" && unit.pdf) {
    return (
      <>
        <PdfView pdf={unit.pdf} credentialSlug={credentialSlug} unitId={unit.id} />
        {markCompleteForm}
        {justCompleted ? <p className="unit-done-note">Marked complete ✓</p> : null}
      </>
    );
  }

  if (unit.unitType === "mcq" && unit.mcq) {
    const attemptsLeft = remaining ? remaining.remaining : 0;
    const locked = attemptsLeft <= 0;
    return (
      <div className="unit-mcq">
        {mcqFeedback === "attempt_limit_reached" ? (
          <p className="mcq-hint" role="alert">
            You have used all {remaining?.attemptLimit ?? 1} attempt
            {(remaining?.attemptLimit ?? 1) === 1 ? "" : "s"} for this quiz.
          </p>
        ) : null}

        {latestAttempt ? (
          <GradeResultCard
            result={
              latestAttempt.result ?? {
                score: latestAttempt.score,
                maxScore: latestAttempt.maxScore,
                percentage: latestAttempt.percentage,
                passMark: latestAttempt.passMark,
                passed: latestAttempt.passed,
                attemptNumber: latestAttempt.attemptNumber,
                perQuestion: [],
              }
            }
          />
        ) : null}

        {locked ? (
          <p className="mcq-hint">
            No attempts remaining. Your recorded result is shown above.{" "}
            <Link href="/account/learning" className="cta-secondary-link">
              Go to My learning <ArrowRight size={14} />
            </Link>
          </p>
        ) : (
          <>
            <p className="mcq-attempts-note">
              Attempt {(remaining?.used ?? 0) + 1} of {remaining?.attemptLimit ?? 1}. Pass mark{" "}
              {unit.mcq.passMark}%.
            </p>
            <McqForm
              mcq={unit.mcq}
              credentialSlug={credentialSlug}
              unitId={unit.id}
              disabled={locked}
            />
          </>
        )}
      </div>
    );
  }

  return <p className="course_paragraph">This unit type is not yet supported in the player.</p>;
}
