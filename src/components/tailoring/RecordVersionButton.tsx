"use client";

import { useTransition } from "react";

import { attachResumeToApplication } from "@/server/actions/resume";

/**
 * Keeps the CV as it is now with the application it is being tailored for.
 *
 * A snapshot and nothing more: the working document is untouched, nothing is
 * sent anywhere, and asking twice with nothing changed records nothing twice.
 * Only offered for an advert that is one of your entries — a pasted advert has
 * no application to record against — and only once the edits are saved, so the
 * snapshot is the CV you are looking at. What it did is handed up to be said
 * under the bar, since the menu this lives in has closed by then.
 */
export function RecordVersionButton({
  applicationId,
  saved,
  onResult,
}: {
  applicationId: string | null;
  saved: boolean;
  onResult: (message: string) => void;
}) {
  const [pending, startTransition] = useTransition();

  const reason = !applicationId
    ? "Choose one of your entries as the advert to record a version for it."
    : !saved
      ? "Wait for your edits to be saved."
      : null;

  return (
    <button
      type="button"
      role="menuitem"
      className="tl-menu-item"
      disabled={pending || reason !== null}
      title={reason ?? undefined}
      onClick={() => {
        if (!applicationId) return;
        startTransition(async () => {
          const result = await attachResumeToApplication({ applicationId });
          onResult(
            result.ok
              ? result.created
                ? "Recorded. This version of your CV is kept with the application."
                : "This version is already recorded for the application."
              : result.error,
          );
        });
      }}
      suppressHydrationWarning
    >
      {pending ? "Recording…" : "Record this version"}
      <span className="tl-menu-hint">{reason ?? "Keep this CV with the application"}</span>
    </button>
  );
}
