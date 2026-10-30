import Link from "next/link";

import { buildJobIntelligence } from "@/lib/tailoring/intelligence";
import { VERDICT_LABELS, VERDICT_NOTES, type RequirementVerdict } from "@/lib/tailoring/verdicts";
import { requireScope } from "@/server/auth/session";
import {
  getResume,
  getResumeProvenance,
  listApplicationRevisions,
} from "@/server/db/queries/resumes";

import { confirmedFacts } from "@/lib/resume/provenance";
import { AttachCvButton } from "./AttachCvButton";
import { getLatestPlan, listSessions } from "@/server/db/queries/training";
import { quizTopics } from "@/lib/interview/quiz";
import { isModelConfigured } from "@/server/tailoring/model";
import { PreparationHub } from "./PreparationHub";
import { PromoteRevisionButton } from "./PromoteRevisionButton";

/**
 * What this advert asks for, and what the CV says about each thing.
 *
 * Read by rules on the server, with no model and no cost, so it is the same for
 * everyone and cannot be steered by the text it reads. Verdicts are words, each
 * with a symbol so the colour is never the only signal, and the advert's own
 * sentence sits under each requirement so the reading can be checked rather
 * than trusted.
 *
 * There is no percentage here and nothing that reads as a chance of being
 * hired: a requirement the CV does not speak to is "not evidenced", which says
 * what the document shows and nothing about the person.
 */
const MARK: Record<RequirementVerdict, string> = {
  evidenced: "●",
  partially_evidenced: "◐",
  not_evidenced: "○",
  uncertain: "?",
};

export async function JobIntelligence({
  entryId,
  jobDescription,
}: {
  entryId: string;
  jobDescription: string | null;
}) {
  const scope = await requireScope();
  const resume = await getResume(scope);
  const provenance = resume ? ((await getResumeProvenance(scope, resume.id)) ?? {}) : {};
  const recorded = await listApplicationRevisions(scope, entryId);
  const plan = await getLatestPlan(scope, entryId);
  const sessions = plan ? await listSessions(scope, plan.id) : [];

  const view = buildJobIntelligence({
    jobDescription,
    resume: resume?.content ?? null,
    provenance,
  });

  if (view.state === "no-advert") return null;

  const hub =
    view.state === "ready" ? (
      <PreparationHub
        applicationId={entryId}
        canQuiz={
          isModelConfigured() && quizTopics(view.groups.flatMap((g) => g.assessments)).length > 0
        }
        assessments={view.groups.flatMap((g) => g.assessments)}
        confirmedClaims={resume ? confirmedFacts(provenance, resume.content).size : 0}
        sessions={sessions.map((s) => ({
          id: s.id,
          status: s.status,
          createdAt: s.createdAt.toISOString().slice(0, 10),
        }))}
      />
    ) : null;

  return (
    <>
      <section className="sheet-block" aria-labelledby={`intel-${entryId}`}>
        <h2 id={`intel-${entryId}`} className="eyebrow sheet-block-title">
          What the advert asks for
        </h2>

        {view.state === "error" && (
          <p className="text-sm text-muted">This advert could not be read. Nothing was changed.</p>
        )}

        {view.state === "no-requirements" && (
          <p className="text-sm text-muted">
            No requirements stood out in this advert, so there is nothing to compare your CV with.
          </p>
        )}

        {(view.state === "no-cv" || view.state === "ready") && (
          <>
            <p className="intel-summary">
              {view.state === "ready" ? (
                view.summary
              ) : (
                <>
                  Your CV has nothing in it yet, so these are not compared.{" "}
                  <Link href="/cv" className="border-b border-stamp text-ink">
                    Add your CV
                  </Link>
                </>
              )}
            </p>

            {view.groups.map((group) => (
              <div key={group.importance} className="intel-group">
                <h3 className="sheet-fact-label">{group.label}</h3>
                <ul className="intel-list">
                  {group.assessments.map((a) => (
                    <li key={a.requirementId} className="intel-item" data-verdict={a.verdict}>
                      <p className="intel-name">
                        <span aria-hidden="true" className="intel-mark">
                          {view.state === "ready" ? MARK[a.verdict] : "–"}
                        </span>
                        <span>{a.name}</span>
                        {view.state === "ready" && (
                          <span className="intel-verdict">{VERDICT_LABELS[a.verdict]}</span>
                        )}
                      </p>
                      <p className="intel-excerpt">“{a.excerpt}”</p>
                      {view.state === "ready" && a.evidence.length > 0 && (
                        <ul className="intel-evidence">
                          {a.evidence.map((line, index) => (
                            <li key={`${line.key ?? "line"}-${index}`}>
                              {line.text}
                              {line.confirmed && (
                                <span className="intel-confirmed"> · you confirmed this</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {view.state === "ready" &&
                        (a.verdict === "uncertain" || a.verdict === "not_evidenced") && (
                          <p className="intel-note">{VERDICT_NOTES[a.verdict]}</p>
                        )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            {resume && (
              <div className="intel-versions">
                <AttachCvButton applicationId={entryId} />
                {recorded.length > 0 && (
                  <ul className="intel-evidence" aria-label="Recorded versions">
                    {recorded.map((version) => (
                      <li key={version.id}>
                        Recorded {formatDate(version.createdAt)}
                        {version.resumeId !== resume.id && " (a different CV)"}
                        {" · "}
                        <a className="link-quiet" href={`/cv/export?revision=${version.id}`}>
                          Download PDF
                        </a>
                        {version.resumeId === resume.id && (
                          <>
                            {" · "}
                            <PromoteRevisionButton revisionId={version.id} />
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <p className="intel-foot">
              Read by rules, no AI used. This compares two documents; it does not say how an
              employer will respond.
            </p>
          </>
        )}
      </section>
      {hub}
    </>
  );
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
