"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { startQuiz } from "@/server/actions/interview";

/**
 * Asks for a five-question quiz on the ideas this advert names. The request id
 * is made when the button is pressed, so a double click or a retry is one quiz.
 * The message says what happened, including that a failure used nothing up.
 */
export function StartQuizButton({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="intel-attach">
      <button
        type="button"
        className="link-quiet"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setMessage(null);
            const result = await startQuiz({ applicationId, requestId: crypto.randomUUID() });
            if (result.ok) {
              router.push(`/applications/${applicationId}/practice/${result.sessionId}` as Route);
            } else {
              setMessage(result.error);
            }
          })
        }
      >
        {pending ? "Writing the quiz…" : "Take a five-question quiz on these topics"}
      </button>
      <span className="intel-note" role="status" aria-live="polite">
        {message}
      </span>
    </div>
  );
}
