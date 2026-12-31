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
import { SheetHandle } from "@writer/web/ui/sheet-handle.tsx";
import { BringToFront, FileText, ImagePlus, Library, Lock, LockOpen, Maximize, Plus, SendToBack, SquareArrowOutUpRight, StickyNote, Trash2, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { create } from "zustand";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { addCard as putLine, clearOf, ENTRY_SIZE, lockCard, NOTE_SIZE, PIECE_SIZE, pictureSize, placeCard, readBoardText, reorderCard, takeOffCard, type Board, type BoardCard, type Pair } from "../core/index.ts";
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
            minWidth={48}
            minHeight={36}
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
          <NodeResizer isVisible={selected} minWidth={48} minHeight={36} color="var(--ghw-accent)" onResizeEnd={onResizeEnd} />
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
  return cards.flatMap((card, index): CardNode[] =>
    card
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
        }]
      : [],
  );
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
      if (!box) return [0, 0];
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
  const queue = useRef(Promise.resolve());
  const change = useCallback(
    (edit: (t: string) => string, then?: (before: string, after: string) => void) => {
      queue.current = queue.current.then(async () => {
        try {
          let before = "";
          const after = await changeBoard(novelId, board.file, (t) => ((before = t), edit(t)));
          setText(after);
          setError(undefined);
          then?.(before, after);
          void queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        }
      });
    },
    [novelId, board.file, setText, queryClient],
  );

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
        change((t) => reorderCard(t, index, to));
      },
      takeOff: (index) => {
        setSelected(new Set());
        const card = cards[index];
        change(
          (t) => takeOffCard(t, index),
          (before, after) => {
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
        );
      },
      resized: (index, at, size) => change((t) => placeCard(t, index, { at, size })),
      lock: (index, locked) => change((t) => lockCard(t, index, locked)),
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
    [novelId, book, cards, notesShown, narrow, navigate, change, show, pictureMenu],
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
  const sheet = narrow && cards[only] ? { index: only, card: cards[only]! } : undefined;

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
      <div className="relative min-h-0 flex-1" role="region" data-board aria-label={`Board: ${board.title}, ${cards.filter(Boolean).length === 1 ? "1 card" : `${cards.filter(Boolean).length} cards`}`} onDragOver={(e) => e.preventDefault()} onDrop={onDrop} onKeyDown={onKeyDown} onContextMenu={onContextMenu}>
        <ReactFlow<CardNode, Edge<{ strong: boolean }>>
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
          // Laid over the region rather than 100% of its height: on a phone that height is the page's
          // flex layout's, which a percentage doesn't take, and the board was drawn 0 px tall.
          className="!absolute inset-0"
        >
          <Background variant={BackgroundVariant.Dots} gap={22} />
        </ReactFlow>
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
          <Zoom narrow />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 border-b border-rule px-4 py-2.5">
          <h1 className="text-xl font-semibold">{board.title}</h1>
          <AddTools book={book} narrow={false} />
          <span className="flex-1" />
          <Zoom narrow={false} />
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
