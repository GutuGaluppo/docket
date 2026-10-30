"use client";

import { useState, useTransition } from "react";

import { attachResumeToApplication } from "@/server/actions/resume";

/**
 * Records the CV as it is now against this application. Says what happened in
 * words, and never implies anything was sent: this is a note of which version
 * was used, nothing more.
 */
export function AttachCvButton({ applicationId }: { applicationId: string }) {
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
            const result = await attachResumeToApplication({ applicationId });
            setMessage(
              result.ok
                ? result.created
                  ? "Recorded. This version of your CV is kept with this application."
                  : "This version is already recorded for this application."
                : result.error,
            );
          })
        }
      >
        Record this CV version for this application
      </button>
      <span className="intel-note" role="status" aria-live="polite">
        {message}
      </span>
    </div>
  );
}
