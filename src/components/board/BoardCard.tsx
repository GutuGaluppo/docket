"use client";

import { useState } from "react";
import Link from "next/link";

import type { BoardCard as Card, Stage } from "@/server/db/queries/board";
import { protocolNumber } from "@/lib/format";

/**
 * A card carries two ways to move, and both matter.
 *
 * "Move" is the real control: a button that opens the other columns as a short
 * list, reachable by keyboard, readable by a screen reader, and usable on a
 * phone. Dragging is native HTML5, no library, and exists because a board that
 * cannot be dragged does not feel like a board. Neither is a fallback for the
 * other, and both go through the board, so both report what they did.
 *
 * The terminal column is offered as "File as rejected", because that is what
 * moving a card there does: the entry leaves the board for the archive.
 */
export function BoardCard({
  card,
  stages,
  currentStageId,
  onMove,
  busy,
}: {
  card: Card;
  stages: readonly Stage[];
  currentStageId: string;
  onMove: (stageId: string) => void;
  busy: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const [open, setOpen] = useState(false);
  const menuId = `move-${card.id}`;
  const tags = card.tags.slice(0, 3).join(" · ");

  return (
    <article
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", card.id);
        event.dataTransfer.effectAllowed = "move";
        setDragging(true);
      }}
      // Fires after a drop and after a cancelled drag alike — the only event
      // that reliably ends a drag, so the gap never stays behind.
      onDragEnd={() => setDragging(false)}
      className={`board-card ${dragging ? "board-card--lifted" : ""}`}
    >
      <div className="board-card-meta">
        <span>Nº {protocolNumber(card.protocolNumber)}</span>
        {card.nextInterviewAt && (
          <span className="board-card-next" title="Next interview">
            {new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" }).format(
              card.nextInterviewAt,
            )}
          </span>
        )}
      </div>

      {/* A drag that starts on a link would become the browser's own link-drag,
          and the card would never reach the column it was aimed at. */}
      <Link href={`/applications/${card.id}`} className="board-card-company" draggable={false}>
        {card.company}
      </Link>
      <p className="board-card-role">{card.position}</p>
      {tags && <p className="board-card-tags">{tags}</p>}

      <button
        type="button"
        className="act act--small"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        suppressHydrationWarning
      >
        Move
      </button>
      {open && (
        <ul id={menuId} className="board-move" aria-label={`Move ${card.company} to`}>
          {stages
            .filter((stage) => stage.id !== currentStageId)
            .map((stage) => (
              <li key={stage.id}>
                <button
                  type="button"
                  className={`board-move-item ${stage.kind === "lost" ? "board-move-item--file" : ""}`}
                  onClick={() => {
                    setOpen(false);
                    onMove(stage.id);
                  }}
                  suppressHydrationWarning
                >
                  {stage.kind === "lost" ? "File as rejected" : stage.name}
                </button>
              </li>
            ))}
        </ul>
      )}
    </article>
  );
}
