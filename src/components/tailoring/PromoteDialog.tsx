"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import {
  previewPromotionAction,
  promoteResumeToMaster,
  type PromotionPreviewResult,
} from "@/server/actions/resume";

type Preview = Extract<PromotionPreviewResult, { ok: true }>;

/**
 * Replacing the Master with a working copy, read before it is agreed to.
 *
 * The lines that would change are fetched when the dialog opens and shown as
 * they were and as they would be; the button that does it names what it does.
 * Nothing generated gets here by itself — a person opens this and presses the
 * button — and the Master as it stands is frozen first, on the server, with the
 * write refused if that fails. What the person is told is only what is true:
 * a snapshot is taken, and Undo is offered straight afterwards.
 */
export function PromoteDialog({
  open,
  resumeId,
  onClose,
  onPromoted,
}: {
  open: boolean;
  resumeId: string;
  onClose: () => void;
  onPromoted: (result: { parentId: string; snapshotId: string; changes: number }) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setPreview(null);
    setError(null);
    void previewPromotionAction({ id: resumeId }).then((result) => {
      if (!current) return;
      if (result.ok) setPreview(result);
      else setError(result.error);
    });
    return () => {
      current = false;
    };
  }, [open, resumeId]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="promote-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="modal-head">
        <div className="min-w-0">
          <h2 id="promote-title" className="modal-title">
            Promote to Master
          </h2>
          <p className="modal-sub">
            {preview
              ? `This replaces ${preview.parentTitle} with this version.`
              : error
                ? "Nothing was changed."
                : "Checking what would change…"}
          </p>
        </div>
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="modal-body">
        {error && (
          <p role="alert" className="tl-promote-error">
            {error}
          </p>
        )}

        {preview && (
          <>
            <p className="tl-promote-lede">
              {preview.changes.length}{" "}
              {preview.changes.length === 1 ? "line changes" : "lines change"}. A snapshot of
              today&apos;s Master is saved first, and you can undo right after.
            </p>
            <ul className="tl-promote-list">
              {preview.changes.map((change, index) => (
                <li key={index}>
                  <span className="tl-promote-path">{change.path.join(" → ")}</span>
                  {change.before.trim() && <del>{change.before}</del>}
                  {change.after.trim() && <ins>{change.after}</ins>}
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="tl-promote-actions">
          {(preview || !error) && (
            <button
              type="button"
              className="act act--solid"
              disabled={!preview || pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await promoteResumeToMaster({ id: resumeId });
                  if (result.ok) {
                    onPromoted(result);
                    onClose();
                  } else {
                    setError(result.error);
                  }
                })
              }
            >
              {pending ? "Replacing…" : "Yes, replace the Master"}
            </button>
          )}
          <button type="button" className="act" onClick={onClose}>
            {preview || !error ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
