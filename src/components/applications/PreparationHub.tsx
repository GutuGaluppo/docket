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
    <section className="sheet-block" aria-labelledby="prep-heading">
      <h2 id="prep-heading" className="eyebrow sheet-block-title">
        Prepare for the interview
      </h2>

      {STATE_NOTES[readiness.state] && <p className="intel-note">{STATE_NOTES[readiness.state]}</p>}

      {gaps.length === 0 && strengths.length === 0 && (
        <p className="text-sm text-muted">Nothing to prepare from this advert yet.</p>
      )}

      {gaps.length > 0 && (
        <div className="intel-group">
          <h3 className="sheet-fact-label">
            Where your CV is thin for this advert ({gaps.length})
          </h3>
          <ul className="intel-list">
            {gaps.map((gap) => (
              <li key={gap.requirementId} className="intel-item" data-verdict={gap.verdict}>
                <p className="intel-name">
                  <span>{gap.name}</span>
                  <span className="intel-verdict">{VERDICT_LABELS[gap.verdict]}</span>
                  <span className="intel-verdict">· {GAP_ACTION_LABELS[gap.action]}</span>
                </p>
                <p className="intel-excerpt">“{gap.excerpt}”</p>
                <p className="intel-note">{gap.guidance}</p>
                {gap.evidence.length > 0 && (
                  <ul className="intel-evidence">
                    {gap.evidence.map((line, index) => (
                      <li key={index}>{line.text}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {strengths.length > 0 && (
        <div className="intel-group">
          <h3 className="sheet-fact-label">Be ready to talk about ({strengths.length})</h3>
          <ul className="intel-list">
            {strengths.map((card) => (
              <li key={card.requirementId} className="intel-item" data-verdict="evidenced">
                <p className="intel-name">{card.name}</p>
                <ul className="intel-evidence">
                  {card.evidence.map((line, index) => (
                    <li key={index}>
                      {line.text}
                      {line.confirmed && (
                        <span className="intel-confirmed"> · you confirmed this</span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="intel-note">{card.guidance}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sessions.length > 0 && (
        <div className="intel-group">
          <h3 className="sheet-fact-label">Earlier quizzes ({sessions.length})</h3>
          <ul className="intel-evidence">
            {sessions.map((session) => (
              <li key={session.id}>
                {session.createdAt} · {SESSION_LABELS[session.status] ?? session.status}
                {" · "}
                <Link
                  className="link-quiet"
                  href={`/applications/${applicationId}/practice/${session.id}` as Route}
                >
                  {session.status === "completed" ? "Review" : "Open"}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canQuiz && (
        <div className="intel-versions">
          <StartQuizButton applicationId={applicationId} />
        </div>
      )}

      <p className="intel-foot">
        A gap here is a gap in what your CV shows, not a verdict on what you can do. These notes are
        study prompts, not a prediction of how an interview will go.
      </p>
    </section>
  );
}
