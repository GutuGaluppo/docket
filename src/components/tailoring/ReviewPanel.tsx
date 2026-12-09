"use client";

import { useEffect, useMemo, useRef } from "react";

import { keywordTally } from "@/lib/tailoring/keywords";
import { assessRequirements, tallyVerdicts } from "@/lib/tailoring/verdicts";

import { JobMatchPanel } from "./JobMatchPanel";
import { KeywordPanel, RequirementPanel, useKeywords } from "./KeywordPanel";
import { SuggestionPanel } from "./SuggestionPanel";
import { useTailoring } from "./TailoringProvider";

export type PanelId = "review" | "match" | "keywords";

const LABELS: Record<PanelId, string> = {
  review: "Review",
  match: "Match",
  keywords: "Keywords",
};

/** The three figures the strip and the tabs both quote, worked out once. */
function useCounts() {
  const { state } = useTailoring();
  const { list } = useKeywords();

  const assessed = useMemo(
    () =>
      state.analysis
        ? assessRequirements({
            analysis: state.analysis.jobAnalysis,
            coverage: state.analysis.coverage,
            resume: state.resume,
            provenance: {},
          })
        : [],
    [state.analysis, state.resume],
  );
  const verdicts = tallyVerdicts(assessed);
  const keywords = keywordTally(list);

  return {
    toReview: state.suggestions.filter((suggestion) => suggestion.status === "pending").length,
    requirements: verdicts,
    keywords,
    missing: list.filter((keyword) => keyword.foundAs === null).length,
    read: state.analysis !== null,
  };
}

/**
 * Three numbers above the document, each a way into the panel that explains it.
 *
 * The page used to show all three panels at once; now it shows the answer and
 * lets the person ask for the working. Counts only — never a percentage, and
 * nothing here reads as a chance of being hired.
 */
export function SummaryStrip({
  panel,
  onOpen,
}: {
  panel: PanelId | null;
  onOpen: (panel: PanelId) => void;
}) {
  const counts = useCounts();
  if (!counts.read) return null;

  const chips: { id: PanelId; label: string }[] = [
    {
      id: "match",
      label: `${counts.requirements.evidenced} of ${counts.requirements.total} requirements`,
    },
    { id: "keywords", label: `${counts.keywords.found} of ${counts.keywords.total} keywords` },
    { id: "review", label: `${counts.toReview} to review` },
  ];

  return (
    <div className="tl-strip" role="group" aria-label="Summary of the reading">
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          className="tl-chip"
          aria-pressed={panel === chip.id}
          onClick={() => onOpen(chip.id)}
          suppressHydrationWarning
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The one side panel: suggestions, what the advert asks for, or its keywords —
 * one at a time, so the document keeps the width.
 *
 * Always mounted and hidden with `inert` when closed, so its state (which
 * suggestion is open, what is ticked) survives being put away and a closed panel
 * is out of the tab order.
 */
export function ReviewPanel({
  panel,
  onChange,
  shared,
  jobLabel,
}: {
  panel: PanelId | null;
  onChange: (panel: PanelId | null) => void;
  /** How many adverts this CV has been read against, when more than one. */
  shared: number;
  jobLabel?: string;
}) {
  const counts = useCounts();
  const ref = useRef<HTMLElement>(null);
  const open = panel !== null;

  // Escape puts the panel away, but only from inside it: the document and the
  // editor use Escape for their own things.
  useEffect(() => {
    const node = ref.current;
    if (!node || !open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onChange(null);
    };
    node.addEventListener("keydown", onKey);
    return () => node.removeEventListener("keydown", onKey);
  }, [open, onChange]);

  const tabs: { id: PanelId; badge: number | null }[] = [
    { id: "review", badge: counts.read ? counts.toReview : null },
    { id: "match", badge: null },
    { id: "keywords", badge: counts.read ? counts.missing : null },
  ];

  return (
    <aside
      ref={ref}
      className="tl-side"
      data-open={open ? "true" : "false"}
      aria-label="Review the CV against the advert"
      inert={!open}
    >
      <div className="tl-side-head">
        <div className="tl-side-tabs" role="tablist" aria-label="Panel">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tl-tab-${tab.id}`}
              aria-selected={panel === tab.id}
              aria-controls={`tl-pane-${tab.id}`}
              onClick={() => onChange(tab.id)}
              suppressHydrationWarning
            >
              {LABELS[tab.id]}
              {tab.badge ? <span className="tl-tab-badge">{tab.badge}</span> : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="tl-side-close"
          aria-label="Close the panel"
          onClick={() => onChange(null)}
          suppressHydrationWarning
        >
          ×
        </button>
      </div>

      <div className="tl-side-body">
        <div
          role="tabpanel"
          id="tl-pane-review"
          aria-labelledby="tl-tab-review"
          hidden={panel !== "review"}
        >
          {shared > 1 && (
            <details className="tl-shared">
              <summary>Shared CV: read against {shared} adverts</summary>
              <p>
                Changes you accept here change it for all of them. Duplicate it first, from the
                menu&apos;s Your CVs, to keep this one as it is.
              </p>
            </details>
          )}
          <SuggestionPanel active={panel === "review"} />
        </div>
        <div
          role="tabpanel"
          id="tl-pane-match"
          aria-labelledby="tl-tab-match"
          hidden={panel !== "match"}
          className="tl-pane-stack"
        >
          <JobMatchPanel jobLabel={jobLabel} />
          <RequirementPanel />
        </div>
        <div
          role="tabpanel"
          id="tl-pane-keywords"
          aria-labelledby="tl-tab-keywords"
          hidden={panel !== "keywords"}
        >
          <KeywordPanel />
        </div>
      </div>
    </aside>
  );
}
