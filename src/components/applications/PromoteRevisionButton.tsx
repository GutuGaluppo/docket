"use client";

import { useState, useTransition } from "react";

import { restoreResumeRevision } from "@/server/actions/resume";

/**
 * Makes a recorded version the CV you work on. Two steps on purpose: the first
 * click only asks, and says what will and will not happen. Nothing generated can
 * reach this — it is a person pressing a button twice.
 */
export function PromoteRevisionButton({ revisionId }: { revisionId: string }) {
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!asking) {
    return (
      <span className="intel-attach">
        <button
          type="button"
          className="link-quiet"
          onClick={() => {
            setMessage(null);
            setAsking(true);
          }}
        >
          Make this your CV
        </button>
        <span className="intel-note" role="status" aria-live="polite">
          {message}
        </span>
      </span>
    );
  }

  return (
    <span className="intel-attach" role="group" aria-label="Confirm replacing your CV">
      <span className="intel-note">
        This replaces the CV you are working on with this version. What you have now is saved first,
        so you can come back to it.
      </span>
      <button
        type="button"
        className="link-quiet"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await restoreResumeRevision({ revisionId });
            setMessage(result.ok ? "Done. This version is now your CV." : result.error);
            setAsking(false);
          })
        }
      >
        Yes, replace it
      </button>
      <button
        type="button"
        className="link-quiet"
        disabled={pending}
        onClick={() => setAsking(false)}
      >
        Cancel
      </button>
    </span>
  );
}
