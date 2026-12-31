import type { Book } from "@writer/core";
import { modulePieceLinks } from "@writer/web/modules.tsx";
import { ArrowDown, ArrowUp, Lock, LockOpen, Trash2, type LucideIcon } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Link } from "react-router";
import { create } from "zustand";
import { listMove, listed, type BoardCard } from "../core/index.ts";
import { shown } from "./cards.tsx";

/*
 * A board as a list (#209): its cards in reading order, a note's pictures under it, each opened, moved
 * in the order, locked or taken off without a mouse and without knowing where it lies. The order is the
 * file's, so a card later in the list is drawn over an earlier one on the board.
 */

const KEY = "writer:boards-as-lists";
const kept = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

/** Whether boards are shown as lists, kept on this device. */
export const useAsList = create<{ asList: boolean; set: (asList: boolean) => void }>((set) => ({
  asList: kept(),
  set: (asList) => {
    try {
      if (asList) localStorage.setItem(KEY, "1");
      else localStorage.removeItem(KEY);
    } catch {
      // Kept for this visit only.
    }
    set({ asList });
  },
}));

export interface ListActions {
  move(index: number, by: -1 | 1, action: string): void;
  lock(index: number, locked: boolean): void;
  takeOff(index: number): void;
}

const ICON = "grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-ink hover:bg-panel disabled:cursor-default disabled:opacity-40 max-md:size-12";

function Act({ action, label, icon: Icon, disabled, onClick }: { action: string; label: string; icon: LucideIcon; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" data-action={action} aria-label={label} title={label} disabled={disabled} onClick={onClick} className={ICON}>
      <Icon className="size-4 max-md:size-5" aria-hidden />
    </button>
  );
}

export function BoardList({ novelId, book, cards, actions }: { novelId: string; book: Book; cards: readonly (BoardCard | undefined)[]; actions: ListActions }) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>("[data-row]");
    if (!row) return;
    e.preventDefault();
    e.stopPropagation();
    actions.move(Number(row.dataset["row"]), e.key === "ArrowUp" ? -1 : 1, target.dataset["action"] ?? "open");
  };
  const row = (index: number) => {
    const card = cards[index]!;
    const { label, opens } = shown(book, card);
    const piece = card.kind === "piece" ? book.allPieces.find((p) => p.id === card.piece) : undefined;
    return (
      <div data-row={index} className="flex flex-wrap items-center gap-x-1 rounded-lg border border-rule bg-raised py-1 pr-1 pl-3">
        <span className="min-w-0 flex-1 py-1 max-md:basis-full">
          {opens ? (
            <Link data-action="open" to={`/novels/${novelId}/${opens.path}`} className="font-medium underline-offset-2 hover:underline">
              {label}
            </Link>
          ) : (
            <span className="font-medium">{label}</span>
          )}
          {card.locked && <span className="text-sm text-muted"> · Locked in place</span>}
        </span>
        {piece &&
          modulePieceLinks({ novelId, novel: book, piece }).map(({ key, label: does, icon: Icon, path }) => (
            <Link key={key} data-action={key} to={`/novels/${novelId}/${path}`} aria-label={`${does}: ${piece.title}`} title={does} className={ICON}>
              <Icon className="size-4 max-md:size-5" aria-hidden />
            </Link>
          ))}
        <Act action="up" label={`Move “${label}” up`} icon={ArrowUp} disabled={listMove(cards, index, -1) === undefined} onClick={() => actions.move(index, -1, "up")} />
        <Act action="down" label={`Move “${label}” down`} icon={ArrowDown} disabled={listMove(cards, index, 1) === undefined} onClick={() => actions.move(index, 1, "down")} />
        <Act action="lock" label={card.locked ? `Unlock “${label}”` : `Lock “${label}” in place`} icon={card.locked ? LockOpen : Lock} onClick={() => actions.lock(index, !card.locked)} />
        <Act action="take-off" label={`Take “${label}” off the board`} icon={Trash2} onClick={() => actions.takeOff(index)} />
      </div>
    );
  };
  return (
    <div className="h-full overflow-y-auto px-4 py-4" onKeyDown={onKeyDown}>
      <p id="board-list-order" className="mb-3 text-sm text-muted">
        In reading order: on the board, a card further down lies over the ones before it.<span className="max-md:hidden"> Alt+↑ and Alt+↓ move a card.</span>
      </p>
      <ol aria-label="Cards" aria-describedby="board-list-order" className="grid max-w-3xl gap-1.5">
        {listed(cards).map(({ index, under }) => (
          <li key={index} className="grid gap-1.5">
            {row(index)}
            {under.length > 0 && (
              <ol aria-label="Its pictures" className="ml-6 grid gap-1.5">
                {under.map((i) => (
                  <li key={i}>{row(i)}</li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
