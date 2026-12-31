import { useQueryClient } from "@tanstack/react-query";
import { shownPictures, vocabulary, type Book } from "@writer/core";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Handle,
  NodeResizeControl,
  NodeResizer,
  NodeToolbar,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useReactFlow,
  useViewport,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type OnNodeDrag,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { api, keys } from "@writer/web/api.ts";
import { useCommands } from "@writer/web/commands.ts";
import { modulePieceLinks, openPictureMenu, pictureMenuKey, usePictureMenuFor, usePictureMenuTrigger, type PictureMenuRequest } from "@writer/web/modules.tsx";
import { useNarrow } from "@writer/web/narrow.ts";
import { useNotice } from "@writer/web/novel/notice.tsx";
import { useTheme } from "@writer/web/theme.ts";
import { ErrorAlert } from "@writer/web/ui/alert.tsx";
import { Button } from "@writer/web/ui/button.tsx";
import { Confirm } from "@writer/web/ui/confirm.tsx";
import { PictureInTextDialog } from "@writer/web/novel/picture-in-text.tsx";
import { cn } from "@writer/web/ui/cn.ts";
import { SheetHandle } from "@writer/web/ui/sheet-handle.tsx";
import { BringToFront, FileText, ImagePlus, Library, List, Lock, LockOpen, Maximize, Plus, SendToBack, SquareArrowOutUpRight, StickyNote, Trash2, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { create } from "zustand";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import { addCard as putLine, besideAll, clearOf, ENTRY_SIZE, listed, listMove, lockCard, moveCard, NOTE_SIZE, PIECE_SIZE, pictureSize, placeCard, readBoardText, readingOrder, reorderCard, takeOffCard, type Board, type BoardCard, type Pair } from "../core/index.ts";
import { BoardList, useAsList } from "./board-list.tsx";
import { CardFace, shown } from "./cards.tsx";
import { boards, changeBoard } from "./client.ts";
import { BoardNameDialog } from "./board-name.tsx";
import { droppedPicture, measure, PutOnBoard, putCards } from "./put-on-board.tsx";

/*
 * A mood board (#207): its cards where the writer put them, at the size they gave them, on a board with
 * no edges (pan, zoom, Fit all). A card is moved and resized by mouse; its toolbar opens what it shows,
 * brings it to the front or sends it to the back, and takes it off the board (which Undo puts back).
 * Each change is a save of the board's file that changes the card's own line. A note's pictures are
 * tethered to its card by a dashed line, faint until one of them is selected.
 *
 * On a phone (#210) it's all by finger: a card dragged moves, its corner's grip (a finger's size) resizes
 * it, one finger on the board pans and two pinch to zoom. A tapped card's actions come up as a sheet at
 * the foot of the board, not a toolbar under the card: the sheet doesn't hide the card's corner, and the
 * board can still be panned and the card moved while it's up.
 *
 * By keyboard (#209): Tab goes from card to card in reading order, bringing each into view and picking it
 * up; arrows move it, Shift+arrows size it, Enter opens it, Space goes to its actions (Escape comes back)
 * and Delete takes it off. What happened is said in a live region, once the keys stop. The same board is
 * also a list (`board-list.tsx`).
 */

/** A card by its place in the board's file. */
type CardData = { card: BoardCard; index: number };
type CardNode = Node<CardData, "card">;

const id = (index: number) => `card-${index}`;
const indexOf = (nodeId: string) => Number(nodeId.slice("card-".length));
const round = (n: number) => Math.round(n);

/** What a card on the board can do, given to its node. */
interface BoardActions {
  novelId: string;
  book: Book;
  cards: readonly (BoardCard | undefined)[];
  notesShown: ReadonlySet<string>;
  count: number;
  /** On a phone: the corner's grip to resize, and the actions in a sheet. */
  narrow: boolean;
  open(path: string): void;
  reorder(index: number, to: "front" | "back"): void;
  takeOff(index: number): void;
  resized(index: number, at: Pair, size: Pair): void;
  lock(index: number, locked: boolean): void;
  /** A picture card's menu (#373), as everywhere a picture is shown; none for another card. */
  pictureMenu(index: number): PictureMenuRequest | undefined;
}

const Actions = createContext<BoardActions | null>(null);

/**
 * One of a picked-up card's actions, as its icon: the bar stays narrower than the card under it, and
 * on a phone's sheet each is a finger's size (48 px). Its name is for screen readers and, as a tooltip,
 * for the mouse.
 */
function CardAction({ label, icon: Icon, disabled, onClick }: { label: string; icon: LucideIcon; disabled?: boolean; onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="w-8 px-0 max-md:size-12">
      <Icon className="size-4 max-md:size-6" aria-hidden />
    </Button>
  );
}

/** A card's actions, as its toolbar under it (desktop) or the phone's sheet has them. */
function CardActions({ index, card }: { index: number; card: BoardCard }) {
  const actions = useContext(Actions)!;
  const what = shown(actions.book, card);
  const piece = card.kind === "piece" ? actions.book.allPieces.find((p) => p.id === card.piece) : undefined;
  return (
    <>
      {what.opens && <CardAction label={what.opens.label} icon={SquareArrowOutUpRight} onClick={() => actions.open(what.opens!.path)} />}
      {/* What the book's other modules do with a piece: Cook this. */}
      {piece && modulePieceLinks({ novelId: actions.novelId, novel: actions.book, piece }).map((l) => <CardAction key={l.key} label={l.label} icon={l.icon} onClick={() => actions.open(l.path)} />)}
      {/* Locked, a card stays put and the board moves under a finger or the mouse on it: a map under the cards on it. */}
      <CardAction label={card.locked ? "Unlock" : "Lock in place"} icon={card.locked ? LockOpen : Lock} onClick={() => actions.lock(index, !card.locked)} />
      <CardAction label="Bring to front" icon={BringToFront} disabled={index === actions.count - 1} onClick={() => actions.reorder(index, "front")} />
      <CardAction label="Send to back" icon={SendToBack} disabled={index === 0} onClick={() => actions.reorder(index, "back")} />
      <CardAction label="Take off the board" icon={Trash2} onClick={() => actions.takeOff(index)} />
    </>
  );
}

/**
 * The selected card's actions on a phone: a sheet along the foot of the board, named for the card, with
 * the actions as icons a finger's size. Not modal: the board stays in reach under it. Its grip, tapped
 * or drawn down, puts the card down.
 */
function CardSheet({ index, card, onClose }: { index: number; card: BoardCard; onClose: () => void }) {
  const actions = useContext(Actions)!;
  const label = shown(actions.book, card).label;
  const ref = useRef<HTMLDivElement>(null);
  const { getViewport, setViewport } = useReactFlow();
  // A card picked up low on the board would have its corner under the sheet: the board moves up to show it.
  useEffect(() => {
    const top = ref.current?.getBoundingClientRect().top;
    const box = document.querySelector(`.react-flow__node[data-id="${id(index)}"]`)?.getBoundingClientRect();
    if (top === undefined || !box) return;
    const under = box.bottom + GRIP / 2 + 8 - top;
    if (under <= 0) return;
    const v = getViewport();
    void setViewport({ ...v, y: v.y - under }, { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150 });
  }, [index, getViewport, setViewport]);
  return (
    <div ref={ref} role="dialog" aria-modal="false" aria-label={label} className="absolute inset-x-0 bottom-0 z-10 rounded-t-2xl border-t border-rule bg-raised px-4 pb-2 text-ink shadow-xl">
      <SheetHandle edge="bottom" onClose={onClose} />
      <p className="truncate text-sm font-semibold">{label}</p>
      <div role="toolbar" aria-label="Card" className="flex justify-around gap-1 pt-1">
        <CardActions index={index} card={card} />
      </div>
    </div>
  );
}

/** A card's corner on a phone: a grip a finger can take, drawn small in the middle of where it's taken. */
const GRIP = 48;

const CardView = memo(function CardView({ id: nodeId, data, selected }: NodeProps<CardNode>) {
  const actions = useContext(Actions)!;
  const { card, index } = data;
  const what = shown(actions.book, card);
  // A picture's card has the picture menu: a right-click or a long press on it, the Menu key on the card (the board's).
  const menu = usePictureMenuTrigger(() => actions.pictureMenu(index));
  // The same function from one render to the next: the resizer starts over when it's given another,
  // and a finger's resize under way stopped at its first move (its card re-drawn bigger).
  const latest = useRef({ actions, index });
  latest.current = { actions, index };
  const onResizeEnd = useCallback((_: unknown, p: { x: number; y: number; width: number; height: number }) => latest.current.actions.resized(latest.current.index, [round(p.x), round(p.y)], [round(p.width), round(p.height)]), []);
  return (
    <>
      {card.locked ? (
        // Nothing to resize by: only its actions, to unlock it.
        !actions.narrow && (
          <NodeToolbar isVisible={selected} position={Position.Bottom} align="start">
            <div role="toolbar" aria-label="Card" className="flex gap-0.5 rounded-lg border border-rule bg-raised p-1 text-ink shadow-md">
              <CardActions index={index} card={card} />
            </div>
          </NodeToolbar>
        )
      ) : actions.narrow ? (
        selected && (
          <NodeResizeControl
            position="bottom-right"
            minWidth={MIN[0]}
            minHeight={MIN[1]}
            onResizeEnd={onResizeEnd}
            // The control's own look (a 5 px square) is cleared: a clear finger-size target, its grip drawn in it.
            className="!grid place-items-center !border-0 !bg-transparent"
            style={{ width: GRIP, height: GRIP }}
          >
            <span aria-hidden className="size-5 rounded-full border-2 border-paper bg-accent shadow-md" />
          </NodeResizeControl>
        )
      ) : (
        <>
          <NodeResizer isVisible={selected} minWidth={MIN[0]} minHeight={MIN[1]} color="var(--ghw-accent)" onResizeEnd={onResizeEnd} />
          <NodeToolbar isVisible={selected} position={Position.Bottom} align="start">
            <div role="toolbar" aria-label="Card" className="flex gap-0.5 rounded-lg border border-rule bg-raised p-1 text-ink shadow-md">
              <CardActions index={index} card={card} />
            </div>
          </NodeToolbar>
        </>
      )}
      {/* Where a tether starts and ends: never shown, and never dragged from. */}
      <Handle type="source" position={Position.Right} isConnectable={false} className="!pointer-events-none !opacity-0" />
      <Handle type="target" position={Position.Left} isConnectable={false} className="!pointer-events-none !opacity-0" />
      <div
        ref={card.kind === "picture" || card.kind === "note-picture" ? menu.ref : undefined}
        className="size-full [-webkit-touch-callout:none]"
        data-card={nodeId}
        onContextMenu={menu.onContextMenu}
        onDoubleClick={() => what.opens && actions.open(what.opens.path)}
      >
        <CardFace novelId={actions.novelId} book={actions.book} card={card} cards={actions.cards} notesShown={actions.notesShown} />
      </div>
      {/* Why it doesn't move, once picked up. */}
      {card.locked && selected && (
        <span aria-hidden className="pointer-events-none absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-raised text-muted shadow">
          <Lock className="size-3.5" />
        </span>
      )}
    </>
  );
});

/** A note's tether to one of its pictures' cards: dashed, faint, strong while either is selected. */
function Tether({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<Edge<{ strong: boolean }>>) {
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const strong = data?.strong ?? false;
  return <BaseEdge path={path} style={{ stroke: "var(--ghw-accent)", strokeWidth: strong ? 2 : 1.5, strokeDasharray: "6 5", opacity: strong ? 1 : 0.35 }} />;
}

const nodeTypes = { card: CardView };
const edgeTypes = { tether: Tether };

function toNodes(cards: readonly (BoardCard | undefined)[], selected: ReadonlySet<string>, book: Book): CardNode[] {
  // In reading order, which is then the order Tab and a screen reader take them in; what's drawn over what is their zIndex.
  return readingOrder(cards).flatMap((index): CardNode[] => {
    const card = cards[index];
    return card
      ? [{
          id: id(index),
          type: "card",
          position: { x: card.at[0], y: card.at[1] },
          width: card.size[0],
          height: card.size[1],
          // The file's order is front to back: a later card is drawn over an earlier one.
          zIndex: index,
          data: { card, index },
          selected: selected.has(id(index)),
          ariaLabel: card.locked ? `${shown(book, card).label}, locked` : shown(book, card).label,
          // Locked: not dragged, so a drag on it pans the board (React Flow pans over a card it can't drag).
          draggable: !card.locked,
          className: card.locked ? "" : "!cursor-grab",
          domAttributes: { "aria-roledescription": "card" },
        }]
      : [];
  });
}

/**
 * What's being added to the board (#208): a picture (chosen, or a file dropped or pasted, at where it
 * was dropped), a note, an entry, or a piece (a recipe, a scene). Without `at`, it goes in the middle of what's in view.
 */
type Adding = { kind: "picture"; file?: File; at?: Pair } | { kind: "note" } | { kind: "entry" } | { kind: "piece" };
const useAdding = create<{ adding: Adding | undefined; set: (a: Adding | undefined) => void }>((set) => ({ adding: undefined, set: (adding) => set({ adding }) }));

/** A card was just put on the board from here: the board shows it, once it's drawn, if it's out of view. */
const justPut = { current: false };

/** The board's middle, as it's in view, for a card of `size` to be centred on, or beside a card it would hide there. */
function useMiddle(cards: readonly BoardCard[]) {
  const { screenToFlowPosition } = useReactFlow();
  return useCallback(
    (size: Pair): Pair => {
      const box = document.querySelector("[data-board]")?.getBoundingClientRect();
      // As a list, there's no middle: beside the rest.
      if (!box) return besideAll(cards);
      const p = screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
      justPut.current = true;
      return clearOf(cards, [round(p.x - size[0] / 2), round(p.y - size[1] / 2)], size);
    },
    [screenToFlowPosition, cards],
  );
}

function AddTools({ book, narrow }: { book: Book; narrow: boolean }) {
  const set = useAdding((s) => s.set);
  const { codex, piece } = vocabulary(book.kind);
  useCommands(
    () => [
      { id: "board.addPicture", title: "Add a picture to the board…", group: "Board", keywords: ["image", "photo", "map"], run: () => set({ kind: "picture" }) },
      { id: "board.addNote", title: "Add a note to the board…", group: "Board", keywords: ["card"], run: () => set({ kind: "note" }) },
      { id: "board.addEntry", title: `Add from the ${codex.one} to the board…`, group: "Board", keywords: ["entry", "card", codex.one], run: () => set({ kind: "entry" }) },
      { id: "board.addPiece", title: `Add ${piece.a} to the board…`, group: "Board", keywords: ["card", piece.one], run: () => set({ kind: "piece" }) },
    ],
    [codex.one, piece.one],
  );
  // On a phone, one Add, its four in a menu: the header takes one line, the board the rest (#283).
  if (narrow) {
    const item = "flex min-h-12 cursor-default items-center gap-2 rounded px-3 text-sm outline-none data-[highlighted]:bg-panel";
    return (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button type="button" aria-label="Add to the board" title="Add to the board" className={ICON}>
            <Plus className="size-5" aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        {/* In place, not in a portal: in the page's main region with the rest of it. */}
        <DropdownMenu.Content align="end" className="z-50 grid min-w-56 rounded-md border border-rule bg-raised p-1 text-ink shadow-lg">
            <DropdownMenu.Item className={item} onSelect={() => set({ kind: "picture" })}>
              <ImagePlus className="size-4" aria-hidden /> Add a picture
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => set({ kind: "note" })}>
              <StickyNote className="size-4" aria-hidden /> Add a note
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => set({ kind: "entry" })}>
              <Library className="size-4" aria-hidden /> Add from the {codex.one}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => set({ kind: "piece" })}>
              <FileText className="size-4" aria-hidden /> Add {piece.a}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
      </DropdownMenu.Root>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm" onClick={() => set({ kind: "picture" })}>
        <ImagePlus className="size-4" aria-hidden /> Add a picture
      </Button>
      <Button size="sm" onClick={() => set({ kind: "note" })}>
        <StickyNote className="size-4" aria-hidden /> Add a note
      </Button>
      <Button size="sm" onClick={() => set({ kind: "entry" })}>
        <Library className="size-4" aria-hidden /> Add from the {codex.one}
      </Button>
      <Button size="sm" onClick={() => set({ kind: "piece" })}>
        <FileText className="size-4" aria-hidden /> Add {piece.a}
      </Button>
    </div>
  );
}

/** The dialog for what's being added, putting its cards on the board where they go. */
function AddDialogs({ novelId, book, board }: { novelId: string; book: Book; board: Board }) {
  const { adding, set } = useAdding();
  const middle = useMiddle(board.cards);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  useEffect(() => () => set(undefined), [set]);
  const close = () => set(undefined);
  if (!adding) return error ? <ErrorAlert className="mx-4 mb-2" title="Couldn't put it on the board" detail={error} /> : null;
  if (adding.kind === "picture")
    return (
      <PictureInTextDialog
        novelId={novelId}
        request={{ kind: "add", at: 0, ...(adding.file ? { file: adding.file } : {}) }}
        pictureUrl={() => undefined}
        words={{ title: "Add a picture to the board", action: "Add" }}
        onClose={close}
        onDone={(picture, saved) => {
          close();
          const size = saved ? pictureSize(saved.width, saved.height) : pictureSize(0, 0);
          const at: Pair = adding.at ? [round(adding.at[0] - size[0] / 2), round(adding.at[1] - size[1] / 2)] : middle(size);
          const card: BoardCard = { kind: "picture", picture: picture.url.replace(/^\//, ""), description: picture.alt, at, size };
          putCards(novelId, board, () => [card]).then(
            () => queryClient.invalidateQueries({ queryKey: keys.novel(novelId) }),
            (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
          );
        }}
      />
    );
  return <PutOnBoard novelId={novelId} book={book} board={board} choose={adding.kind} at={middle({ note: NOTE_SIZE, entry: ENTRY_SIZE, piece: PIECE_SIZE }[adding.kind])} onClose={close} />;
}

/** The board as cards laid out, or as a list: a button by the title, and a command. */
function AsList({ narrow }: { narrow: boolean }) {
  const { asList, set } = useAsList();
  useCommands(() => [{ id: "board.asList", title: asList ? "Show the board laid out" : "Show the board as a list", group: "Board", keywords: ["list", "cards", "order", "view"], run: () => set(!asList) }], [asList, set]);
  if (narrow)
    return (
      <button type="button" aria-pressed={asList} aria-label="As a list" title="As a list" onClick={() => set(!asList)} className={cn(ICON, "-my-0.5 size-12", asList && "bg-accent-soft text-accent")}>
        <List className="size-5" aria-hidden />
      </button>
    );
  return (
    <Button size="sm" aria-pressed={asList} onClick={() => set(!asList)} className={asList ? "border-accent bg-accent-soft text-accent" : ""}>
      <List className="size-4" aria-hidden /> As a list
    </Button>
  );
}

/** A phone's header button: an icon, a finger's size. */
const ICON = "grid size-11 shrink-0 place-items-center rounded-md text-ink hover:bg-panel";

function Zoom({ narrow }: { narrow: boolean }) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const { zoom } = useViewport();
  useCommands(() => [{ id: "board.fitAll", title: "Fit all the cards in view", group: "Board", keywords: ["zoom", "board"], run: () => void fitView({ padding: 0.1, duration: 200 }) }], [fitView]);
  // On a phone, as icons; the zoom said to a screen reader, not shown (two fingers zoom too).
  if (narrow)
    return (
      <>
        <button type="button" aria-label="Fit all" title="Fit all" onClick={() => void fitView({ padding: 0.1, duration: 200 })} className={ICON}>
          <Maximize className="size-5" aria-hidden />
        </button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => void zoomOut({ duration: 150 })} className={ICON}>
          <ZoomOut className="size-5" aria-hidden />
        </button>
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => void zoomIn({ duration: 150 })} className={ICON}>
          <ZoomIn className="size-5" aria-hidden />
        </button>
        <span aria-live="polite" className="sr-only">
          Zoom {Math.round(zoom * 100)}%
        </span>
      </>
    );
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="ghost" onClick={() => void fitView({ padding: 0.1, duration: 200 })}>
        Fit all
      </Button>
      <span className="flex items-center rounded-md border border-rule bg-raised">
        <button type="button" aria-label="Zoom out" onClick={() => void zoomOut({ duration: 150 })} className="size-8 rounded-l-md hover:bg-panel">
          −
        </button>
        <span aria-live="polite" aria-label={`Zoom ${Math.round(zoom * 100)}%`} className="min-w-11 text-center text-xs text-muted tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" aria-label="Zoom in" onClick={() => void zoomIn({ duration: 150 })} className="size-8 rounded-r-md hover:bg-panel">
          +
        </button>
      </span>
    </div>
  );
}

const MIN: Pair = [48, 36];
/** How far an arrow moves a card, or Shift+arrow its edge, in the board's units. */
const STEP = 10;
const ARROWS: Record<string, Pair> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const CARD_KEYS = "Arrow keys move the card, and Shift with an arrow sizes it. Enter opens it, Space goes to its actions, and Delete takes it off the board.";

/** Which of its list card `index` is: among its note's pictures, or the board's cards. */
function placeInList(cards: readonly (BoardCard | undefined)[], index: number): { at: number; among: number } {
  const list = listed(cards);
  const among = list.find((c) => c.under.includes(index))?.under ?? list.map((c) => c.index);
  return { at: among.indexOf(index) + 1, among: among.length };
}

function Canvas({ novelId, book, board, text, setText }: { novelId: string; book: Book; board: Board; text: string; setText: (t: string) => void }) {
  const navigate = useNavigate();
  const narrow = useNarrow();
  const theme = useTheme((s) => s.theme);
  const queryClient = useQueryClient();
  const show = useNotice((s) => s.show);
  const [error, setError] = useState<string>();
  const read = useMemo(() => readBoardText(text), [text]);
  const cards = useMemo(() => read?.cards ?? [], [read]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [nodes, setNodes] = useState<CardNode[]>(() => toNodes(cards, selected, book));
  // The cards as the file has them, whenever it changes (a save here, a sync, another device).
  useEffect(() => setNodes(toNodes(cards, selected, book)), [cards, book]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changes are made one after another, each on the file as the last one left it.
  // With `now`, it's shown before it's saved, so that keys pressed quickly each act on the last one's result.
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);
  const latest = useRef(text);
  latest.current = text;
  const change = useCallback(
    (edit: (t: string) => string, { then, now }: { then?: (before: string, after: string) => void; now?: boolean } = {}) => {
      if (now) setText((latest.current = edit(latest.current)));
      waiting.current++;
      queue.current = queue.current.then(async () => {
        try {
          let before = "";
          const after = await changeBoard(novelId, board.file, (t) => ((before = t), edit(t)));
          waiting.current--;
          setError(undefined);
          // A later change is on its way, and shown: this one's file isn't what's on the screen any more.
          if (!waiting.current) {
            setText(after);
            void queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
          }
          then?.(before, after);
        } catch (e) {
          waiting.current--;
          setError(e instanceof Error ? e.message : String(e));
          // What was shown isn't what's saved.
          if (now) await api.readFile(novelId, board.file).then((f) => setText(f.content), () => undefined);
        }
      });
    },
    [novelId, board.file, setText, queryClient],
  );

  const region = useRef<HTMLDivElement>(null);
  const asList = useAsList((s) => s.asList);
  const order = useMemo(() => readingOrder(cards), [cards]);
  const [said, setSaid] = useState("");
  const { flowToScreenPosition, getViewport, setViewport } = useReactFlow();
  /** Moves the board, not the card, until a card at `at` is in view. */
  const keepInView = useCallback(
    (at: Pair, size: Pair) => {
      const box = document.querySelector("[data-board]")?.getBoundingClientRect();
      if (!box) return;
      const [a, b] = [flowToScreenPosition({ x: at[0], y: at[1] }), flowToScreenPosition({ x: at[0] + size[0], y: at[1] + size[1] })];
      // Its start, where it's too big for all of it to be in view.
      const by = (from: number, to: number, low: number, high: number) => (from < low || to - from > high - low ? low - from : to > high ? high - to : 0);
      const [x, y] = [by(a.x, b.x, box.left + 16, box.right - 16), by(a.y, b.y, box.top + 16, box.bottom - 16)];
      const v = getViewport();
      if (x || y) void setViewport({ ...v, x: v.x + x, y: v.y + y });
    },
    [flowToScreenPosition, getViewport, setViewport],
  );
  /** The focus on a card (its row's `action`, in the list) once it's there; on the board itself with none left. */
  const focusOn = useCallback((index: number | undefined, action = "open", now = false) => {
    let tries = 0;
    const go = () => {
      const row = region.current?.querySelector(`[data-row="${index}"]`);
      const found = row ? (row.querySelector<HTMLElement>(`[data-action="${action}"]:not(:disabled)`) ?? row.querySelector<HTMLElement>("a, button:not(:disabled)")) : region.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(index ?? -1)}"]`);
      if (index === undefined) region.current?.focus({ preventScroll: true });
      else if (found) found.focus({ preventScroll: !row });
      else if (tries++ < 30) requestAnimationFrame(go);
    };
    // At once for a key, so that the next one, pressed quickly, is the new card's; else after what asked is
    // done with: its own card re-drawn, the palette closed.
    if (now) go();
    else requestAnimationFrame(go);
  }, []);

  // Moved or sized by keys: shown at each, saved and said once they stop, or the focus leaves the card.
  const nudged = useRef<{ index: number; at: Pair; size: Pair; sized: boolean; timer: ReturnType<typeof setTimeout> } | undefined>(undefined);
  const settle = useCallback(() => {
    const n = nudged.current;
    if (!n) return;
    clearTimeout(n.timer);
    nudged.current = undefined;
    const card = readBoardText(latest.current)?.cards[n.index];
    change((t) => placeCard(t, n.index, n.sized ? { size: n.size } : { at: n.at }), { now: true });
    if (card) setSaid(`${shown(book, card).label} ${n.sized ? `is now ${n.size[0]} wide and ${n.size[1]} high` : `moved to ${n.at[0]} across and ${n.at[1]} down`}.`);
  }, [change, book]);
  const settleNow = useRef(settle);
  settleNow.current = settle;
  useEffect(() => () => settleNow.current(), []);
  const nudge = (index: number, [dx, dy]: Pair, sizing: boolean) => {
    const card = cards[index];
    if (!card) return;
    if (card.locked) return setSaid(`${shown(book, card).label} is locked in place. Unlock it to move or size it.`);
    if (nudged.current && (nudged.current.index !== index || nudged.current.sized !== sizing)) settle();
    const from = nudged.current ?? readBoardText(latest.current)?.cards[index] ?? card;
    const at: Pair = sizing ? from.at : [from.at[0] + dx, from.at[1] + dy];
    const size: Pair = sizing ? [Math.max(MIN[0], from.size[0] + dx), Math.max(MIN[1], from.size[1] + dy)] : from.size;
    clearTimeout(nudged.current?.timer);
    nudged.current = { index, at, size, sized: sizing, timer: setTimeout(() => settleNow.current(), 500) };
    setNodes((ns) => ns.map((n) => (n.id === id(index) ? { ...n, position: { x: at[0], y: at[1] }, width: size[0], height: size[1] } : n)));
    keepInView(at, size);
  };
  const pickUp = (index: number | undefined) => {
    setSelected(new Set(index === undefined ? [] : [id(index)]));
    setNodes((ns) => ns.map((n) => (!!n.selected === (n.id === id(index ?? -1)) ? n : { ...n, selected: !n.selected })));
  };

  const notesShown = useMemo(() => new Set(cards.flatMap((c) => (c?.kind === "note" ? [c.note] : []))), [cards]);
  const pictureMenu = usePictureMenuFor(novelId);
  const actions: BoardActions = useMemo(
    () => ({
      novelId,
      book,
      cards,
      notesShown,
      count: cards.length,
      narrow,
      open: (path) => navigate(`/novels/${novelId}/${path}`),
      reorder: (index, to) => {
        setSelected(new Set([id(to === "front" ? cards.length - 1 : 0)]));
        change((t) => reorderCard(t, index, to), { now: true });
        focusOn(to === "front" ? cards.length - 1 : 0);
      },
      takeOff: (index) => {
        setSelected(new Set());
        const card = cards[index];
        // The next card has the focus after it, or the last one left; each is a place earlier once this one's line is gone.
        const next = order[order.indexOf(index) + 1] ?? order[order.indexOf(index) - 1];
        change((t) => takeOffCard(t, index), {
          then: (before, after) => {
            focusOn(next !== undefined && next > index ? next - 1 : next);
            const name = card ? shown(book, card).label : "The card";
            // Undo puts the file back as it was, unless it changed meanwhile: then the card goes back on top.
            show({
              message: `${name} is off the board.`,
              action: {
                label: "Undo",
                run: () => {
                  show(undefined);
                  change((t) => (t === after ? before : t));
                },
              },
            });
          },
        });
      },
      resized: (index, at, size) => change((t) => placeCard(t, index, { at, size })),
      lock: (index, locked) => {
        change((t) => lockCard(t, index, locked), { now: true });
        focusOn(index, "lock");
      },
      pictureMenu: (index) => {
        const card = cards[index];
        if (card?.kind !== "picture" && card?.kind !== "note-picture") return undefined;
        const note = card.kind === "note-picture" ? book.notes.find((n) => n.id === card.note) : undefined;
        const alt = card.kind === "picture" ? (card.description ?? "") : (shownPictures(note?.body ?? "").find((p) => p.path === card.picture)?.alt ?? "");
        // Back on the card, once the menu, or the viewer it opened, is closed.
        const refocus = () => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(index)}"]`)?.focus({ preventScroll: true });
        return pictureMenu({ path: card.picture, alt }, { remove: () => actions.takeOff(index), ...(note ? { "go-to": () => navigate(`/novels/${novelId}/note/${note.id}`) } : {}) }, { refocus });
      },
    }),
    [novelId, book, cards, order, notesShown, narrow, navigate, change, focusOn, show, pictureMenu],
  );

  const onDragStop: OnNodeDrag<CardNode> = useCallback(
    (_, __, dragged) => {
      const moved = dragged.map((n) => ({ index: indexOf(n.id), at: [round(n.position.x), round(n.position.y)] as Pair }));
      // A tap on a phone is a drag that went nowhere (see nodeDragThreshold): nothing to save.
      const changed = moved.filter((m) => cards[m.index]?.at.join() !== m.at.join());
      if (changed.length) change((t) => changed.reduce((acc, m) => placeCard(acc, m.index, { at: m.at }), t));
    },
    [change, cards],
  );

  // On a phone, one card picked up has its sheet; closed, the card's put down.
  const putDown = () => {
    setSelected(new Set());
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
  };
  const only = selected.size === 1 ? indexOf([...selected][0]!) : -1;
  const sheet = narrow && !asList && cards[only] ? { index: only, card: cards[only]! } : undefined;

  // The picked-up card's actions, by name.
  const picked = asList ? undefined : cards[only];
  useCommands(() => {
    if (!picked) return [];
    const { label, opens } = shown(book, picked);
    const piece = picked.kind === "piece" ? book.allPieces.find((p) => p.id === picked.piece) : undefined;
    const command = (key: string, title: string, run: () => void) => ({ id: `board.card.${key}`, title, group: "Board", keywords: ["card"], run });
    return [
      ...(opens ? [command("open", opens.label, () => actions.open(opens.path))] : []),
      ...(piece ? modulePieceLinks({ novelId, novel: book, piece }).map((l) => command(l.key, `${l.label}: ${piece.title}`, () => actions.open(l.path))) : []),
      command("lock", picked.locked ? `Unlock “${label}”` : `Lock “${label}” in place`, () => actions.lock(only, !picked.locked)),
      ...(only < cards.length - 1 ? [command("front", `Bring “${label}” to the front`, () => actions.reorder(only, "front"))] : []),
      ...(only > 0 ? [command("back", `Send “${label}” to the back`, () => actions.reorder(only, "back"))] : []),
      command("takeOff", `Take “${label}” off the board`, () => actions.takeOff(only)),
    ];
  }, [picked, only, cards.length, book, actions, novelId]);
  const moveInList = (index: number, by: -1 | 1, action: string) => {
    const to = listMove(cards, index, by);
    const card = cards[index];
    if (to === undefined || !card) return;
    const label = shown(book, card).label;
    const after = readBoardText(moveCard(latest.current, index, to))?.cards ?? [];
    const { among, at } = placeInList(after, to);
    setSaid(`${label} moved to ${at} of ${among}.`);
    flushSync(() => change((t) => moveCard(t, index, to), { now: true }));
    focusOn(to, action, true);
  };

  const strong = (a: string, b: string) => selected.has(a) || selected.has(b);
  const edges: Edge<{ strong: boolean }>[] = useMemo(() => {
    const noteCard = new Map(cards.flatMap((c, i) => (c?.kind === "note" ? [[c.note, id(i)] as const] : [])));
    return cards.flatMap((c, i) => {
      if (c?.kind !== "note-picture") return [];
      const source = noteCard.get(c.note);
      return source ? [{ id: `tether-${source}-${i}`, source, target: id(i), type: "tether", data: { strong: strong(source, id(i)) }, selectable: false, focusable: false, zIndex: -1 }] : [];
    });
  }, [cards, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  // A picture dropped or pasted on the board: a file is described first and saved as any picture; one
  // dragged out of a note is a card of that note's picture, where it was dropped.
  const { screenToFlowPosition, fitView } = useReactFlow();
  const had = useRef(cards.length);
  useEffect(() => {
    const more = cards.length > had.current;
    had.current = cards.length;
    const last = cards.at(-1);
    if (!more || !justPut.current || !last) return;
    justPut.current = false;
    const box = document.querySelector("[data-board]")?.getBoundingClientRect();
    if (!box) return;
    const [from, to] = [screenToFlowPosition({ x: box.left, y: box.top }), screenToFlowPosition({ x: box.right, y: box.bottom })];
    if (last.at[0] >= from.x && last.at[1] >= from.y && last.at[0] + last.size[0] <= to.x && last.at[1] + last.size[1] <= to.y) return;
    // Once the new card is among those drawn.
    const soon = setTimeout(() => void fitView({ padding: 0.1, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200 }), 50);
    return () => clearTimeout(soon);
  }, [cards, screenToFlowPosition, fitView]);
  const add = useAdding((s) => s.set);
  const onDrop = (e: React.DragEvent) => {
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
    // As a list, there's nowhere to drop it: a file is added beside the rest.
    if (asList) {
      if (file) e.preventDefault();
      return file && add({ kind: "picture", file });
    }
    const url = e.dataTransfer.getData("text/uri-list").split("\n").find((l) => l && !l.startsWith("#")) || /<img[^>]+src="([^"]+)"/.exec(e.dataTransfer.getData("text/html"))?.[1];
    const picture = !file && url ? droppedPicture(novelId, url) : undefined;
    if (!file && !picture) return;
    e.preventDefault();
    const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    if (file) return add({ kind: "picture", file, at: [round(p.x), round(p.y)] });
    void measure(novelId, picture!).then((size) => {
      const notes = book.notes.filter((n) => shownPictures(n.body).some((s) => s.path === picture));
      const note = notes.find((n) => notesShown.has(n.id)) ?? notes[0];
      const at: Pair = [round(p.x - size[0] / 2), round(p.y - size[1] / 2)];
      const card: BoardCard = note ? { kind: "note-picture", note: note.id, picture: picture!, at, size } : { kind: "picture", picture: picture!, at, size };
      change((t) => (readBoardText(t) ? putLine(t, card) : t));
    });
  };
  // A picture card's menu by a key on the card, which has the focus (its picture is inside it); in the
  // desktop app, whose own menu takes the key, by the right-click that menu sends the card.
  const cardRequest = (target: EventTarget) => {
    const node = (target as HTMLElement).closest<HTMLElement>(".react-flow__node");
    return node?.dataset["id"] ? { node, request: () => actions.pictureMenu(indexOf(node.dataset["id"]!)) } : undefined;
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const on = cardRequest(e.target);
    if (on) pictureMenuKey(e, on.node, on.request);
  };
  /** The keys on a card, and on its actions, before React Flow has them (its own arrows move a card and save nothing). */
  const onCardKeys = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const arrow = ARROWS[e.key];
    const toolbar = target.closest("[role=toolbar]");
    if (toolbar) {
      if (e.key === "Escape") {
        done();
        focusOn(only, undefined, true);
      } else if (arrow) {
        done();
        const buttons = [...toolbar.querySelectorAll<HTMLElement>("button:not(:disabled)")];
        buttons.at((buttons.indexOf(target.closest("button")!) + (arrow[0] + arrow[1] > 0 ? 1 : -1)) % buttons.length)?.focus();
      }
      return;
    }
    if (!target.classList.contains("react-flow__node")) return;
    const index = indexOf(target.dataset["id"]!);
    const card = cards[index];
    if (!card) return;
    if (e.key === "Tab") {
      // To the next in reading order, drawn or not (only what's in view is); from the last, on past the board.
      const next = order[order.indexOf(index) + (e.shiftKey ? -1 : 1)];
      if (next === undefined) return;
      done();
      keepInView(cards[next]!.at, cards[next]!.size);
      focusOn(next, undefined, true);
    } else if (arrow) {
      done();
      nudge(index, [arrow[0] * STEP, arrow[1] * STEP], e.shiftKey);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      done();
      if (!e.repeat) actions.takeOff(index);
    } else if (e.key === "Escape") {
      done();
      pickUp(undefined);
    } else if (e.key === "Enter" || e.key === " ") {
      done();
      if (e.repeat) return;
      const opens = shown(book, card).opens;
      if (e.key === "Enter" && opens) return actions.open(opens.path);
      pickUp(index);
      // Its actions, once they're shown.
      let tries = 0;
      const go = () => {
        const first = region.current?.querySelector<HTMLElement>("[role=toolbar] button:not(:disabled)");
        if (first) first.focus();
        else if (tries++ < 30) requestAnimationFrame(go);
      };
      go();
    }
  };
  const onCardFocus = (e: React.FocusEvent) => {
    const target = e.target as HTMLElement;
    if (!target.classList.contains("react-flow__node") || !target.matches(":focus-visible")) return;
    const index = indexOf(target.dataset["id"]!);
    if (cards[index]) keepInView(cards[index].at, cards[index].size);
    if (only !== index) pickUp(index);
  };
  const onContextMenu = (e: React.MouseEvent) => {
    const on = e.target instanceof HTMLElement && e.target.classList.contains("react-flow__node") ? cardRequest(e.target) : undefined;
    const request = on?.request();
    if (on && request && !e.defaultPrevented) openPictureMenu(request, { at: { x: e.clientX, y: e.clientY }, from: on.node, event: e.nativeEvent });
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true], [role=dialog]")) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      add({ kind: "picture", file });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [add]);

  return (
    <Actions.Provider value={actions}>
      {error && <ErrorAlert className="mx-4 mb-2" title="The board couldn't be saved" detail={error} />}
      <p role="status" aria-live="polite" className="sr-only" data-board-said>
        {said}
      </p>
      <div ref={region} tabIndex={-1} className="relative min-h-0 flex-1 outline-none" role="region" data-board={asList ? undefined : ""} onKeyDownCapture={onCardKeys} onFocusCapture={onCardFocus} onBlurCapture={settle} aria-label={`Board: ${board.title}, ${cards.filter(Boolean).length === 1 ? "1 card" : `${cards.filter(Boolean).length} cards`}`} onDragOver={(e) => e.preventDefault()} onDrop={onDrop} onKeyDown={onKeyDown} onContextMenu={onContextMenu}>
        {asList ? cards.some(Boolean) && <BoardList novelId={novelId} book={book} cards={cards} actions={{ move: moveInList, lock: actions.lock, takeOff: actions.takeOff }} /> : <ReactFlow<CardNode, Edge<{ strong: boolean }>>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={(changes) =>
            setNodes((ns) => {
              let next = ns;
              for (const c of changes) {
                if (c.type === "position" && c.position) next = next.map((n) => (n.id === c.id ? { ...n, position: c.position! } : n));
                if (c.type === "dimensions" && c.dimensions && c.resizing) next = next.map((n) => (n.id === c.id ? { ...n, width: c.dimensions!.width, height: c.dimensions!.height } : n));
                if (c.type === "select") {
                  setSelected((s) => {
                    const out = new Set(s);
                    if (c.selected) out.add(c.id);
                    else out.delete(c.id);
                    return out;
                  });
                  next = next.map((n) => (n.id === c.id ? { ...n, selected: c.selected } : n));
                }
              }
              return next;
            })
          }
          onNodeDragStop={onDragStop}
          onPaneClick={() => setSelected(new Set())}
          // A card dragged on a phone isn't picked up too: its sheet would come up under the finger.
          selectNodesOnDrag={!narrow}
          // A phone's browser keeps a finger's first few pixels to itself (to see if it's a scroll), so a
          // drag started once the finger had gone a pixel left the card that far behind it. Started at
          // the touch, it's under the finger all the way. A tap is then a drag that went nowhere, which
          // changes nothing in the file.
          nodeDragThreshold={narrow ? 0 : 1}
          elevateNodesOnSelect={false}
          nodesConnectable={false}
          fitView
          fitViewOptions={{ padding: 0.1 }}
          minZoom={0.1}
          maxZoom={4}
          onlyRenderVisibleElements
          proOptions={{ hideAttribution: true }}
          colorMode={theme}
          deleteKeyCode={null}
          ariaLabelConfig={{ "node.a11yDescription.default": CARD_KEYS, "node.a11yDescription.keyboardDisabled": CARD_KEYS }}
          // Laid over the region rather than 100% of its height: on a phone that height is the page's
          // flex layout's, which a percentage doesn't take, and the board was drawn 0 px tall.
          className="!absolute inset-0"
        >
          <Background variant={BackgroundVariant.Dots} gap={22} />
        </ReactFlow>}
        {sheet && <CardSheet index={sheet.index} card={sheet.card} onClose={putDown} />}
        {!cards.length && <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted">Nothing on this board yet. Add {vocabulary(book.kind).piece.a}, a note, a picture or something from the {vocabulary(book.kind).codex.one}, or drop a picture here.</p>}
      </div>
    </Actions.Provider>
  );
}

/** A board's page: its title and the board's tools, then the board. */
export function BoardPage({ novelId, book, board }: { novelId: string; book: Book; board: Board }) {
  const navigate = useNavigate();
  const narrow = useNarrow();
  const queryClient = useQueryClient();
  const [text, setText] = useState<string>();
  const asList = useAsList((s) => s.asList);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string>();
  // The board's file as it is, read again when the book changes on disk (a save, a sync).
  const version = useMemo(() => JSON.stringify(book.moduleFiles.find((f) => f.file === board.file)?.data), [book, board.file]);
  useEffect(() => {
    let live = true;
    api.readFile(novelId, board.file).then(
      (f) => live && setText(f.content),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [novelId, board.file, version]);

  useCommands(
    () => [
      { id: "board.rename", title: `Rename the board “${board.title}”…`, group: "Board", keywords: ["board", "title"], run: () => setRenaming(true) },
      { id: "board.delete", title: `Delete the board “${board.title}”…`, group: "Board", keywords: ["board", "remove"], run: () => setDeleting(true) },
    ],
    [board.title],
  );

  return (
    <ReactFlowProvider>
    <div className="flex h-full min-h-[28rem] flex-1 flex-col">
      {narrow ? (
        <div className="flex items-center gap-1 border-b border-rule py-1 pr-2 pl-4">
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{board.title}</h1>
          <AddTools book={book} narrow />
          <AsList narrow />
          {!asList && <Zoom narrow />}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 border-b border-rule px-4 py-2.5">
          <h1 className="text-xl font-semibold">{board.title}</h1>
          <AddTools book={book} narrow={false} />
          <span className="flex-1" />
          <AsList narrow={false} />
          {!asList && <Zoom narrow={false} />}
        </div>
      )}
      {error && <ErrorAlert className="m-4" title="The board couldn't be opened" detail={error} />}
      {text !== undefined && <Canvas key={board.file} novelId={novelId} book={book} board={board} text={text} setText={setText} />}
      <AddDialogs novelId={novelId} book={book} board={board} />
      {renaming && (
        <BoardNameDialog
          title="Rename the board"
          action="Rename"
          initial={board.title}
          onClose={() => setRenaming(false)}
          onName={async (title) => {
            await boards.rename(novelId, board.id, title);
            await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
          }}
        />
      )}
      <Confirm
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete “${board.title}”?`}
        description="The board goes, and so do pictures that nothing else shows. Everything else on it stays in the book. You can find the board again in the book's history."
        action="Delete the board"
        danger
        onConfirm={() =>
          void boards.delete(novelId, board.id).then(
            async () => {
              await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
              navigate(`/novels/${novelId}/boards`);
            },
            (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
          )
        }
      />
    </div>
    </ReactFlowProvider>
  );
}
