"use client";

import { useState, useTransition } from "react";
import Link from "next/link";

import type { BoardColumn, Stage } from "@/server/db/queries/board";
import {
  addStage,
  editStage,
  moveApplication,
  removeStage,
  reorderStage,
} from "@/server/actions/board";
import { BoardCard } from "./BoardCard";

/**
 * `filed` is the size of the archive, not a column count. The terminal column
 * never holds cards any more — dropping one there files a rejection and the
 * entry leaves the board — so the number under that column has to come from
 * where the entries actually went, or it would read 0 forever.
 */
export function Board({ columns, filed }: { columns: BoardColumn[]; filed: number }) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  // On a phone one column is shown at a time; this is which. Beside it on a
  // wide screen it does nothing, because every column is visible there.
  const [picked, setPicked] = useState<string | null>(null);
  const activeId = columns.some((column) => column.stage.id === picked)
    ? picked
    : (columns[0]?.stage.id ?? null);

  const stages = columns.map((column) => column.stage);

  function run(
    work: () => Promise<{ ok: boolean; error?: string; message?: string }>,
    fallback?: string,
  ) {
    setError("");
    setNotice("");
    startTransition(async () => {
      const result = await work();
      if (!result.ok) setError(result.error ?? "That did not work.");
      else setNotice(result.message ?? fallback ?? "");
    });
  }

  function onDrop(stageId: string, event: React.DragEvent) {
    event.preventDefault();
    setDragOver(null);
    const applicationId = event.dataTransfer.getData("text/plain");
    if (!applicationId) return;
    move(applicationId, stageId);
  }

  /** Both ways of moving land here, so both say what happened. */
  function move(applicationId: string, stageId: string) {
    const card = columns.flatMap((column) => column.cards).find((c) => c.id === applicationId);
    const from = columns.find((column) => column.cards.some((c) => c.id === applicationId));
    const target = stages.find((stage) => stage.id === stageId);
    if (!card || !target || from?.stage.id === stageId) return;
    run(
      () => moveApplication({ applicationId, stageId }),
      `${card.company} moved to ${target.name}.`,
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="board-notice" role="status" aria-live="polite">
        {error && <span className="text-flag">{error}</span>}
        {notice && <span>{notice}</span>}
      </div>

      {/* Phone only: pick the column to look at instead of scrolling sideways. */}
      <div role="group" aria-label="Column" className="board-picker">
        {columns.map((column) => (
          <button
            key={column.stage.id}
            type="button"
            className="act"
            aria-pressed={column.stage.id === activeId}
            onClick={() => setPicked(column.stage.id)}
            suppressHydrationWarning
          >
            {column.stage.name} · {column.stage.kind === "lost" ? filed : column.cards.length}
          </button>
        ))}
      </div>

      {/* The board scrolls sideways on its own; the page never does. */}
      <div className="bleed board-scroll overflow-x-auto pb-3">
        <div className="board-row flex w-full items-start gap-3.5">
          {columns.map((column, index) => (
            <section
              key={column.stage.id}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(column.stage.id);
              }}
              onDragLeave={() => setDragOver((id) => (id === column.stage.id ? null : id))}
              onDrop={(event) => onDrop(column.stage.id, event)}
              data-over={dragOver === column.stage.id || undefined}
              data-active={column.stage.id === activeId || undefined}
              className="board-column"
            >
              <header className="board-column-head">
                {editing === column.stage.id ? (
                  <form
                    suppressHydrationWarning
                    className="flex items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setEditing(null);
                      run(() => editStage({ id: column.stage.id, name: draft }));
                    }}
                  >
                    <input
                      autoFocus
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onBlur={() => setEditing(null)}
                      aria-label={`Rename ${column.stage.name}`}
                      suppressHydrationWarning
                      className="field-input text-sm"
                    />
                  </form>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="board-column-name">{column.stage.name}</h2>
                    <span className="board-column-count">
                      {column.stage.kind === "lost" ? filed : column.cards.length}
                    </span>
                  </div>
                )}

                <div className="board-column-tools" suppressHydrationWarning>
                  <button
                    type="button"
                    disabled={pending || index === 0}
                    onClick={() =>
                      run(() => reorderStage({ id: column.stage.id, direction: "left" }))
                    }
                    className="board-tool board-tool--arrow"
                    aria-label={`Move ${column.stage.name} left`}
                    suppressHydrationWarning
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    disabled={pending || index === columns.length - 1}
                    onClick={() =>
                      run(() => reorderStage({ id: column.stage.id, direction: "right" }))
                    }
                    className="board-tool board-tool--arrow"
                    aria-label={`Move ${column.stage.name} right`}
                    suppressHydrationWarning
                  >
                    →
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setDraft(column.stage.name);
                      setEditing(column.stage.id);
                    }}
                    className="board-tool"
                    suppressHydrationWarning
                  >
                    Rename
                  </button>
                  {column.stage.kind === "middle" && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => removeStage({ id: column.stage.id }))}
                      className="board-tool board-tool--danger"
                      suppressHydrationWarning
                    >
                      Remove
                    </button>
                  )}
                </div>
              </header>

              <div className="flex min-h-24 flex-col gap-2">
                {column.stage.kind === "lost" && (
                  <p className="board-column-empty">
                    Drop an entry here to file it as rejected.
                    <br />
                    <Link href="/archive">Open the archive</Link>
                  </p>
                )}
                {/* Cards can still be sitting in the terminal column from before
                    the archive existed. They are shown, not hidden, until they
                    are filed or moved. */}
                {column.cards.length === 0
                  ? column.stage.kind !== "lost" && (
                      <p className="board-column-empty">Drop an entry here.</p>
                    )
                  : column.cards.map((card) => (
                      <BoardCard
                        key={card.id}
                        card={card}
                        stages={stages as Stage[]}
                        currentStageId={column.stage.id}
                        onMove={(stageId) => move(card.id, stageId)}
                        busy={pending}
                      />
                    ))}
              </div>
            </section>
          ))}

          {/* Adding a column sits at the end of the row, where a new one lands. */}
          <div suppressHydrationWarning className="board-add flex flex-none flex-col gap-2">
            {adding ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = newName;
                  setNewName("");
                  setAdding(false);
                  run(() => addStage({ name }));
                }}
                suppressHydrationWarning
                className="flex flex-col gap-2"
              >
                <input
                  autoFocus
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  placeholder="e.g. Take-home task"
                  aria-label="Name of the new column"
                  suppressHydrationWarning
                  className="field-input text-sm"
                />
                <button type="submit" className="act act--solid" disabled={pending}>
                  Add column
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAdding(true)}
                disabled={pending}
                className="act"
                suppressHydrationWarning
              >
                + Add column
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
