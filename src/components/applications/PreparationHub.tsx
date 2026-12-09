import {
  GAP_ACTION_LABELS,
  buildGapCards,
  buildStrengthCards,
  hubReadiness,
  type HubReadiness,
} from "@/lib/interview/gaps";
import type { Route } from "next";
import Link from "next/link";

import { StartQuizButton } from "./StartQuizButton";
import { VERDICT_LABELS, type RequirementAssessment } from "@/lib/tailoring/verdicts";

/**
 * Where to spend preparation time for this advert, read off the comparison above.
 *
 * Read-only and free: nothing here asks a model anything or stores anything. Each
 * card shows the advert's own sentence, what the CV says (if anything), the state
 * in words, and one thing to do. The advice is the same for someone who has the
 * experience and someone who does not, and it never suggests inventing any.
 */
const SESSION_LABELS: Record<string, string> = {
  not_started: "not started",
  in_progress: "in progress",
  completed: "finished",
  expired: "expired",
};

const IMPORTANCE_LABELS: Record<string, string> = {
  required: "Required",
  important: "Important",
  preferred: "Preferred",
};

const STATE_NOTES: Record<HubReadiness["state"], string> = {
  "missing-job": "Paste the advert to see where to prepare.",
  "missing-profile": "Add your CV to see where to prepare.",
  "needs-review":
    "None of your CV's claims are confirmed yet. Confirming the ones that are true makes this more useful.",
  ready: "",
};

export function PreparationHub({
  applicationId,
  assessments,
  confirmedClaims,
  canQuiz,
  sessions,
}: {
  applicationId: string;
  assessments: RequirementAssessment[];
  confirmedClaims: number;
  /** There are topics to ask about, and quizzes are available on this server. */
  canQuiz: boolean;
  /** Earlier quizzes for this application, newest first. */
  sessions: Array<{ id: string; status: string; createdAt: string }>;
}) {
  const readiness = hubReadiness({ hasAdvert: true, hasCv: true, confirmedClaims });
  const gaps = buildGapCards(assessments);
  const strengths = buildStrengthCards(assessments);

  return (
    <section className="sheet-block prep" aria-labelledby="prep-heading">
      <header className="prep-head">
        <h2 id="prep-heading" className="prep-title">
          Prepare for the interview
        </h2>
        <p className="prep-lede">Read off the advert above and your CV. Free, and no AI is used.</p>
        <ul className="prep-chips" aria-label="What this is based on">
          <li>Advert stored</li>
          <li>CV added</li>
          <li data-quiet={confirmedClaims === 0 || undefined}>
            {confirmedClaims === 0
              ? "No claims confirmed by you yet"
              : `${confirmedClaims} ${confirmedClaims === 1 ? "claim" : "claims"} confirmed by you`}
          </li>
        </ul>
      </header>

      {STATE_NOTES[readiness.state] && <p className="intel-note">{STATE_NOTES[readiness.state]}</p>}

      {gaps.length === 0 && strengths.length === 0 && (
        <p className="text-sm text-muted">Nothing to prepare from this advert yet.</p>
      )}

      <div className="prep-grid">
        {gaps.length > 0 && (
          <div className="prep-main">
            <h3 className="prep-h3">Where your CV is thin for this advert ({gaps.length})</h3>
            <ul className="prep-cards">
              {gaps.map((gap) => (
                <li key={gap.requirementId} className="prep-card" data-verdict={gap.verdict}>
                  <div className="prep-card-top">
                    <h4 className="prep-card-name">{gap.name}</h4>
                    <span className="prep-badge" data-verdict={gap.verdict}>
                      {VERDICT_LABELS[gap.verdict]}
                    </span>
                  </div>
                  <p className="prep-excerpt">
                    {IMPORTANCE_LABELS[gap.importance]}. The advert says “{gap.excerpt}”
                  </p>
                  {gap.evidence.length > 0 && (
                    <ul className="prep-evidence">
                      {gap.evidence.map((line, index) => (
                        <li key={index}>{line.text}</li>
                      ))}
                    </ul>
                  )}
                  <p className="prep-guidance">
                    <b>{GAP_ACTION_LABELS[gap.action]}.</b> {gap.guidance}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {strengths.length > 0 && (
          <aside className="prep-aside" aria-labelledby="prep-strengths">
            <h3 id="prep-strengths" className="prep-h3">
              Be ready to talk about ({strengths.length})
            </h3>
            <ul className="prep-strengths">
              {strengths.map((card) => (
                <li key={card.requirementId}>
                  <b>{card.name}</b>
                  {card.evidence.slice(0, 2).map((line, index) => (
                    <span key={index} className="prep-strength-line">
                      {line.text}
                      {line.confirmed && (
                        <span className="prep-confirmed"> You confirmed this.</span>
                      )}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            <p className="prep-aside-note">
              Your CV says this in your own words. Be ready to give the story behind it.
            </p>
          </aside>
        )}
      </div>

      <div className="prep-rows">
        <div className="prep-row">
          <div>
            <b>Knowledge quiz</b>
            <span>
              Five questions on the ideas this advert names, written by AI. A new quiz may use your
              allowance.
            </span>
          </div>
          {canQuiz ? (
            <StartQuizButton applicationId={applicationId} />
          ) : (
            <span className="prep-row-off">Not available</span>
          )}
        </div>
        <div className="prep-row" data-off>
          <div>
            <b>Mock interview</b>
            <span>Not available yet.</span>
          </div>
        </div>
      </div>

      {sessions.length > 0 && (
        <div className="prep-sessions">
          <h3 className="prep-h3">Earlier quizzes ({sessions.length})</h3>
          <ul>
            {sessions.map((session) => (
              <li key={session.id}>
                <span>
                  {session.createdAt} · {SESSION_LABELS[session.status] ?? session.status}
                </span>
                <Link
                  className="act act--small"
                  href={`/applications/${applicationId}/practice/${session.id}` as Route}
                >
                  {session.status === "completed" ? "Review" : "Open"}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="intel-foot">
        A gap here is a gap in what your CV shows, not a verdict on what you can do. These notes are
        study prompts, not a prediction of how an interview will go.
      </p>
    </section>
  );
}
