"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";

import type { ClientQuestion, Feedback } from "@/lib/interview/session";
import { deleteQuizSession, submitQuizAnswer } from "@/server/actions/interview";

/**
 * One question at a time, with the answer shown only after it is given.
 *
 * Everything the browser holds is what the server sent: the options, and the
 * feedback for questions already answered. The key is not here to be read out of
 * the page, because it was never sent. Native radio buttons and checkboxes give
 * keyboard and screen-reader behaviour for free, and the result is said in words
 * as well as shown, so colour is never the only signal.
 */
export function QuizRunner({
  sessionId,
  applicationId,
  questions,
  initialFeedback,
  status,
}: {
  sessionId: string;
  applicationId: string;
  questions: ClientQuestion[];
  initialFeedback: Record<string, Feedback>;
  status: "not_started" | "in_progress" | "completed" | "expired";
}) {
  const [feedback, setFeedback] = useState(initialFeedback);
  const firstOpen = questions.find((q) => !(q.id in initialFeedback));
  const [current, setCurrent] = useState<string | null>(firstOpen?.id ?? null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [deleted, setDeleted] = useState(false);

  const expired = status === "expired";
  const index = current ? questions.findIndex((q) => q.id === current) : -1;
  const question = index >= 0 ? questions[index] : null;
  const given = question ? feedback[question.id] : undefined;
  const answeredCount = Object.keys(feedback).length;
  const finished = !question && answeredCount === questions.length && questions.length > 0;

  const back = (
    <Link href={`/applications/${applicationId}`} className="link-quiet">
      ← Back to the application
    </Link>
  );

  const correctCount = useMemo(
    () => Object.values(feedback).filter((f) => f.correct).length,
    [feedback],
  );

  if (deleted) {
    return (
      <div className="prep-quiz">
        <p className="prep-lede">This quiz and your answers were deleted.</p>
        {back}
      </div>
    );
  }

  function submit() {
    if (!question || selected.length === 0) return;
    setError(null);
    startTransition(async () => {
      const result = await submitQuizAnswer({
        sessionId,
        questionId: question.id,
        selected,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setFeedback((previous) => ({ ...previous, [question.id]: result.feedback }));
    });
  }

  function next() {
    if (!question) return;
    const following = questions.slice(index + 1).find((q) => !(q.id in feedback));
    setCurrent(following?.id ?? null);
    setSelected([]);
    setError(null);
  }

  function toggle(id: string, multi: boolean) {
    setSelected((previous) =>
      multi ? (previous.includes(id) ? previous.filter((v) => v !== id) : [...previous, id]) : [id],
    );
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteQuizSession({ sessionId });
      if (result.ok) setDeleted(true);
      else setError(result.error);
    });
  }

  return (
    <div className="prep-quiz">
      <header className="prep-quiz-head">
        <p className="prep-quiz-count">
          {finished
            ? "Quiz finished"
            : question
              ? `Question ${index + 1} of ${questions.length}`
              : "Quiz"}
        </p>
        <div
          className="prep-progress"
          role="progressbar"
          aria-label="Quiz progress"
          aria-valuemin={0}
          aria-valuemax={questions.length}
          aria-valuenow={answeredCount}
        >
          {questions.map((q, position) => (
            <span
              key={q.id}
              data-state={q.id in feedback ? "done" : position === index ? "current" : "todo"}
            />
          ))}
        </div>
      </header>

      {expired && !finished && (
        <p className="intel-note">
          This quiz has expired, so it can no longer be answered. What you answered is kept.
        </p>
      )}

      {question && !expired && (
        <fieldset className="prep-question" disabled={pending || Boolean(given)}>
          <legend className="prep-prompt">{question.prompt}</legend>
          {question.kind === "multi_select" && <p className="prep-hint">Choose all that apply.</p>}
          <ul className="prep-options">
            {question.options.map((option) => {
              const multi = question.kind === "multi_select";
              const isRight = given?.correctOptionIds.includes(option.id);
              const picked = selected.includes(option.id);
              return (
                <li key={option.id}>
                  <label
                    className="prep-option"
                    data-picked={picked || undefined}
                    data-result={
                      given ? (isRight ? "right" : picked ? "wrong" : undefined) : undefined
                    }
                  >
                    <input
                      type={multi ? "checkbox" : "radio"}
                      name={`q-${question.id}`}
                      value={option.id}
                      checked={picked}
                      onChange={() => toggle(option.id, multi)}
                    />
                    <span className="prep-option-label">{option.label}</span>
                    {given && isRight && <span className="prep-option-mark">Correct answer</span>}
                    {given && !isRight && picked && (
                      <span className="prep-option-mark">Your answer</span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      <div role="status" aria-live="polite">
        {given && (
          <div className="prep-feedback">
            <b>{given.correct ? "Correct." : "Not quite."}</b> {given.explanation}
          </div>
        )}
        {error && <p className="prep-error">{error}</p>}
      </div>

      <div className="prep-actions">
        {question && !expired && !given && (
          <button
            type="button"
            className="act act--solid"
            disabled={pending || selected.length === 0}
            onClick={submit}
          >
            Check my answer
          </button>
        )}
        {question && given && (
          <button type="button" className="act act--solid" onClick={next}>
            {questions.slice(index + 1).some((q) => !(q.id in feedback))
              ? "Next question"
              : "See how it went"}
          </button>
        )}
        {back}
      </div>

      {finished && (
        <section className="prep-result" aria-labelledby="prep-score">
          <h2 id="prep-score" className="prep-score">
            {correctCount} of {questions.length} correct
          </h2>
          <p className="prep-lede">
            This is for study only. It says what you knew about these ideas today, and nothing about
            what you can do or how an interview will go. Nothing here changes your CV.
          </p>
          {questions.some((q) => feedback[q.id] && !feedback[q.id]!.correct) && (
            <>
              <h3 className="prep-h3">Worth another look</h3>
              <ul className="prep-missed">
                {questions
                  .filter((q) => feedback[q.id] && !feedback[q.id]!.correct)
                  .map((q) => (
                    <li key={q.id}>
                      <b>{q.prompt}</b>
                      <span>{feedback[q.id]!.explanation}</span>
                    </li>
                  ))}
              </ul>
            </>
          )}
        </section>
      )}

      <p className="prep-delete">
        <button
          type="button"
          className="act act--small act--danger"
          disabled={pending}
          onClick={remove}
        >
          Delete this quiz and my answers
        </button>
      </p>
    </div>
  );
}
