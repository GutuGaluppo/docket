"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { elementDomId, resolveTarget, toTarget } from "@/lib/resume/target";
import type { AdvertSource } from "@/server/db/queries/applications";
import type { LibraryEntry } from "@/server/db/queries/resumes";

import { AnalysisProgress } from "./AnalysisProgress";
import { JobSourcePanel } from "./JobSourcePanel";
import { useKeywords } from "./KeywordPanel";
import { ResumeEditor } from "./ResumeEditor";
import { PromoteDialog } from "./PromoteDialog";
import { RecordVersionButton } from "./RecordVersionButton";
import { ReviewPanel, SummaryStrip, type PanelId } from "./ReviewPanel";
import { ResumeLibrary } from "./ResumeLibrary";
import { ResumePreview, type PreviewDiff } from "./ResumePreview";
import { ResumeStart } from "./ResumeStart";
import { TailoringProvider, useTailoring, type TailoringInitialData } from "./TailoringProvider";
import type { ImportPayload } from "./ResumePdfUpload";
import { restoreResumeRevision } from "@/server/actions/resume";

/**
 * The screen, and the three things it can be showing.
 *
 * An account with no CV sees the ways of adding one. An account adding another
 * sees the same screen with a way back. Everything else is the tailoring
 * workspace: the document, wide, with a summary of the reading above it and one
 * side panel beside it — the suggestions, what the advert asks for, or its
 * keywords, one at a time. Working a CV against an advert is a loop between
 * those, but the page leads with the document, and the working is one click away.
 */
export function CvWorkspace({
  data,
  library,
  sources,
  pendingImport,
}: {
  data: TailoringInitialData | null;
  library: readonly LibraryEntry[];
  sources: AdvertSource[];
  pendingImport: ImportPayload | null;
}) {
  const [adding, setAdding] = useState(false);

  if (!data) return <ResumeStart pending={pendingImport} />;
  if (adding) return <ResumeStart pending={pendingImport} onCancel={() => setAdding(false)} />;

  return (
    <TailoringProvider key={data.resumeId} data={data}>
      <Workspace library={library} sources={sources} onAdd={() => setAdding(true)} />
    </TailoringProvider>
  );
}

const SAVE_LABELS = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Unsaved changes",
  failed: "Not saved — retrying on the next edit",
} as const;

function Workspace({
  library,
  sources,
  onAdd,
}: {
  library: readonly LibraryEntry[];
  sources: AdvertSource[];
  onAdd: () => void;
}) {
  const { state, saveState, runAnalysis, runAnalysisDirect, resumeId, parent } = useTailoring();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const advertRef = useRef<HTMLDialogElement>(null);
  // One side panel at a time, open to the suggestions: the document keeps the
  // width, and everything else is a tab away rather than on screen at once.
  const [panel, setPanel] = useState<PanelId | null>("review");
  const [notice, setNotice] = useState("");
  const [promoteOpen, setPromoteOpen] = useState(false);
  // Right after promoting, the way back: the snapshot taken of the Master.
  const [undoable, setUndoable] = useState<string | null>(null);

  // On a narrow screen the panel is a sheet over the document, so it starts put
  // away instead of covering the page the person came to read.
  useEffect(() => {
    if (window.matchMedia("(max-width: 1099px)").matches) setPanel(null);
  }, []);

  const active = library.find((entry) => entry.active) ?? library[0];
  const title = active?.title ?? "Your CV";

  const entry = sources.find((source) => source.id === state.applicationId);
  const jobLabel = entry
    ? `${entry.position} at ${entry.company}`
    : state.jobDescription.trim()
      ? "the advert you pasted"
      : "a job description";

  const hasAdvert = Boolean(state.applicationId) || state.jobDescription.trim().length >= 120;
  const analyzing = state.status === "analyzing";

  // The advert dialog hands over to the progress dialog rather than sitting
  // under it: once a reading starts, the form has done its job.
  useEffect(() => {
    if (analyzing) advertRef.current?.close();
  }, [analyzing]);

  const tailorDirect = () => {
    if (!hasAdvert) advertRef.current?.showModal();
    else runAnalysisDirect();
  };

  const undoPromotion = async () => {
    if (!undoable) return;
    const result = await restoreResumeRevision({ revisionId: undoable });
    setUndoable(null);
    setNotice(result.ok ? "The Master is back as it was." : result.error);
  };

  const tailor = () => {
    if (!hasAdvert) advertRef.current?.showModal();
    else runAnalysis();
  };

  return (
    <>
      <div className="tl-bar">
        <div className="tl-bar-name">
          <span className="tl-bar-title">{title}</span>
          {parent && <span className="tl-bar-copy">Working copy of {parent.title}</span>}
          <span className="tl-bar-save" data-state={saveState} aria-live="polite">
            {SAVE_LABELS[saveState]}
          </span>
        </div>

        <button
          type="button"
          className="tl-advert"
          aria-haspopup="dialog"
          onClick={() => advertRef.current?.showModal()}
          suppressHydrationWarning
        >
          <span className="tl-advert-label">Tailoring for</span>
          <span className="tl-advert-job">{hasAdvert ? jobLabel : "Choose an advert…"}</span>
        </button>

        <div className="tl-bar-actions">
          <button
            type="button"
            className="act act--solid"
            disabled={analyzing}
            onClick={tailor}
            suppressHydrationWarning
          >
            <span aria-hidden="true">✦</span>{" "}
            {analyzing ? "Tailoring…" : state.analysis ? "Tailor again" : "Tailor to this job"}
          </button>
          <MoreMenu>
            <button
              type="button"
              role="menuitem"
              className="tl-menu-item"
              aria-haspopup="dialog"
              onClick={() => setLibraryOpen(true)}
              suppressHydrationWarning
            >
              Your CVs ({library.length})
              <span className="tl-menu-hint">Switch, rename, duplicate or add</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="tl-menu-item"
              onClick={() => window.print()}
              suppressHydrationWarning
            >
              Download PDF
              <span className="tl-menu-hint">The document alone, as it prints</span>
            </button>
            {parent ? (
              <button
                type="button"
                role="menuitem"
                className="tl-menu-item"
                aria-haspopup="dialog"
                onClick={() => setPromoteOpen(true)}
                suppressHydrationWarning
              >
                Promote to Master
                <span className="tl-menu-hint">Replace {parent.title} with this version</span>
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                className="tl-menu-item"
                disabled={analyzing}
                onClick={tailorDirect}
                suppressHydrationWarning
              >
                Tailor this CV directly
                <span className="tl-menu-hint">
                  Edits this CV itself, for every advert it was read against
                </span>
              </button>
            )}
            <RecordVersionButton
              applicationId={state.applicationId}
              saved={saveState === "saved"}
              onResult={setNotice}
            />
          </MoreMenu>
        </div>
      </div>

      <p className="tl-record-note" role="status" aria-live="polite">
        {notice}
        {undoable && (
          <>
            {" "}
            <button type="button" className="link-quiet" onClick={undoPromotion}>
              Undo
            </button>
          </>
        )}
      </p>

      {parent && (
        <PromoteDialog
          open={promoteOpen}
          resumeId={resumeId}
          onClose={() => setPromoteOpen(false)}
          onPromoted={({ snapshotId, changes }) => {
            setUndoable(snapshotId);
            setNotice(
              `Master replaced, ${changes} ${changes === 1 ? "line" : "lines"}. The previous Master is saved as a snapshot.`,
            );
          }}
        />
      )}

      <div className="tl-layout" data-panel={panel ? "open" : "closed"}>
        <div className="tl-main">
          <SummaryStrip
            panel={panel}
            onOpen={(next) => setPanel((current) => (current === next ? null : next))}
          />
          <DocumentPane />
        </div>

        <ReviewPanel
          panel={panel}
          onChange={setPanel}
          shared={active?.comparisons ?? 0}
          jobLabel={hasAdvert ? jobLabel : undefined}
        />
      </div>

      <PrintCopy />

      <dialog
        ref={advertRef}
        className="modal"
        aria-label="The advert to tailor this CV to"
        onClick={(event) => {
          if (event.target === event.currentTarget) advertRef.current?.close();
        }}
      >
        <div className="modal-head">
          <div className="min-w-0">
            <h2 className="modal-title">The advert</h2>
            <p className="modal-sub">One CV, tailored to one job description.</p>
          </div>
          <button
            type="button"
            className="modal-close"
            aria-label="Close"
            onClick={() => advertRef.current?.close()}
            suppressHydrationWarning
          >
            ×
          </button>
        </div>
        <div className="modal-body">
          <JobSourcePanel sources={sources} />
        </div>
      </dialog>

      <ResumeLibrary
        library={library}
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onAdd={onAdd}
      />

      <AnalysisProgress resumeTitle={title} jobLabel={jobLabel} />
    </>
  );
}

/**
 * The actions nobody needs twice a minute, kept out of the bar.
 *
 * A plain disclosure: the button opens a short menu, a click anywhere else or
 * Escape closes it, and choosing an item closes it too. Not a full menu widget
 * with arrow-key roving — three items, each reachable with Tab.
 */
function MoreMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div className="tl-more" ref={ref}>
      <button
        type="button"
        className="act"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((on) => !on)}
        suppressHydrationWarning
      >
        More
      </button>
      {open && (
        <div className="tl-menu" role="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * What Download PDF prints: the document alone, typeset, with no marks.
 *
 * Mounted straight under `<body>` so the print stylesheet can hide every other
 * child of the body outright. Hiding the app shell around a nested copy would
 * leave its height behind, and the browser would print it as blank pages.
 */
function PrintCopy() {
  const { state } = useTailoring();
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => setHost(document.body), []);
  if (!host) return null;

  return createPortal(
    <div className="tl-print" aria-hidden="true">
      <ResumePreview resume={state.resume} plain />
    </div>,
    host,
  );
}

/* -------------------------------------------------------------------------- */

type View = "edit" | "preview";

/**
 * The document, in the two forms it is worked in.
 *
 * Edit is the fields. Preview is the page as a reader will see it, with the
 * advert's terms marked and the recommendation under the pointer drawn into
 * the sentence it would change. A click on any line of the preview opens that
 * line in the editor, so the two are one document seen twice rather than two
 * places to keep in step.
 */
function DocumentPane() {
  const { state, focusElement } = useTailoring();
  const { list, terms } = useKeywords();
  const [highlight, setHighlight] = useState(true);
  const [view, setView] = useState<View>("preview");

  // The reading is the moment the document stops being something to look at and
  // becomes something to change: the suggestions point at fields. Only a reading
  // that produced a new analysis counts — cancelling one leaves the old figure.
  const startedWith = useRef(state.analysis);
  const wasAnalyzing = useRef(false);
  useEffect(() => {
    const analyzing = state.status === "analyzing";
    if (analyzing && !wasAnalyzing.current) startedWith.current = state.analysis;
    if (!analyzing && wasAnalyzing.current && state.analysis !== startedWith.current) {
      setView("edit");
    }
    wasAnalyzing.current = analyzing;
  }, [state.status, state.analysis]);

  /**
   * One scroll per request. The nonce is what tells a new request from the one
   * already served when the view changes and the effect runs again.
   */
  const served = useRef(0);

  useEffect(() => {
    const request = state.scrollRequest;
    if (!request || request.nonce === served.current) return;

    const id =
      view === "preview" ? `preview-${elementDomId(request.key)}` : elementDomId(request.key);
    const node = document.getElementById(id);
    if (!node) return;
    served.current = request.nonce;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      node.focus({ preventScroll: true });
    }
  }, [state.scrollRequest, view]);

  // The recommendation being looked at, drawn in place on the preview.
  const diff = useMemo<PreviewDiff | null>(() => {
    const id = state.hoveredSuggestionId ?? state.activeSuggestionId;
    const suggestion = state.suggestions.find((candidate) => candidate.id === id);
    if (!suggestion?.suggestedText || suggestion.status !== "pending") return null;

    const target = toTarget(suggestion);
    const element = target ? resolveTarget(state.resume, target) : null;
    if (!element) return null;
    return { key: element.key, current: element.text, suggested: suggestion.suggestedText };
  }, [state.hoveredSuggestionId, state.activeSuggestionId, state.suggestions, state.resume]);

  // Lines with a recommendation still waiting: a dot in the margin each.
  const markedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const suggestion of state.suggestions) {
      if (suggestion.status !== "pending") continue;
      const target = toTarget(suggestion);
      const element = target ? resolveTarget(state.resume, target) : null;
      if (element) keys.add(element.key);
    }
    return keys;
  }, [state.suggestions, state.resume]);

  return (
    <main className="tl-doc" aria-label="Your CV">
      <div className="tl-doc-tabs" role="tablist" aria-label="How to show the CV">
        {(["edit", "preview"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={view === option}
            onClick={() => setView(option)}
            suppressHydrationWarning
          >
            {option === "edit" ? "Edit" : "Preview"}
          </button>
        ))}
        {view === "preview" && list.length > 0 && (
          <button
            type="button"
            className="tl-hl-toggle"
            aria-pressed={highlight}
            onClick={() => setHighlight((on) => !on)}
            title="Underlines the words the advert asks for, so you can see where the CV already says them. Turn it off to read the CV as it prints."
            suppressHydrationWarning
          >
            <span className="tl-hl-switch" aria-hidden="true" />
            <span>Highlight advert words</span>
          </button>
        )}
      </div>

      <div className="cv-sheet-wrap">
        <div className="cv-sheet" data-view={view}>
          {view === "edit" ? (
            <ResumeEditor />
          ) : (
            <ResumePreview
              resume={state.resume}
              terms={highlight ? terms : []}
              highlightedKey={state.highlightedElementKey}
              selectedKey={state.selectedElementKey}
              markedKeys={markedKeys}
              diff={diff}
              onEdit={(key) => {
                setView("edit");
                focusElement(key);
              }}
            />
          )}
        </div>
      </div>
    </main>
  );
}
