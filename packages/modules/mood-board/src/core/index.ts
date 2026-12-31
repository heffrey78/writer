import { isSeq, parseDocument, stringify, type Node } from "yaml";
import { defineModule, editYaml, type Book, type BookModule, type FileTypeDef, type Finding, type ModuleFile } from "@writer/core";
import boardSchema from "../../schemas/board.schema.json" with { type: "json" };

/*
 * Mood boards (D14, #195): pages where pictures, notes, a note's pictures, index entries and the book's
 * pieces (a recipe, a scene: D35) are cards, each placed and sized by hand, several to a book. Each
 * board is a file of its own, boards/<slug>.yaml, naming notes, entries and pieces by ID and pictures by
 * path, so nothing is copied and a renamed one changes nothing in it. Its cards are listed in reading order, which is also front to back, one card a
 * line, so moving one changes one line.
 */

/** Where a card's top left corner is and how big it is, in the board's own units: the same on every screen. */
export type Pair = [number, number];

/** A card on a board, as the module reads it. Locked, it stays where it is: a map under the cards on it. */
export type BoardCard = Card & { locked?: true };

type Card =
  /** A picture alone, in images/: no border and no note, its description kept on the board. */
  | { kind: "picture"; picture: string; description?: string; at: Pair; size: Pair }
  /** A note: its first picture and its words cut short, or its words only. */
  | { kind: "note"; note: string; wordsOnly: boolean; at: Pair; size: Pair }
  /** One of a note's pictures as a card of its own, tethered to its note: its description is the note's. */
  | { kind: "note-picture"; note: string; picture: string; at: Pair; size: Pair }
  /** An index entry: its picture and card fields. */
  | { kind: "entry"; entry: string; at: Pair; size: Pair }
  /** A piece of the book (D35): its first picture, title, text fields and status as they are now. */
  | { kind: "piece"; piece: string; at: Pair; size: Pair };

export interface Board {
  id: string;
  title: string;
  cards: BoardCard[];
  file: string;
}

/** What a note's card says for `picture` to show its words only. */
export const WORDS_ONLY = "none";

const pair = (v: unknown): Pair | undefined =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n)) ? [v[0], v[1]] : undefined;
const text = (v: unknown) => (typeof v === "string" ? v : undefined);

/**
 * A card as the file has it, or why it isn't one: a picture alone, a note, a note's picture, an entry
 * or a piece, each with where it is and its size. The schema has checked each key's own value.
 */
export function readCard(raw: unknown): BoardCard | { malformed: string; schema?: true } {
  const card = readUnlocked(raw);
  return "malformed" in card || (raw as Record<string, unknown>)["locked"] !== true ? card : { ...card, locked: true };
}

function readUnlocked(raw: unknown): Card | { malformed: string; schema?: true } {
  // What the schema says of a card (a mapping, with where it is and its size) it reports itself.
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { malformed: "isn't a card: a picture, a note, a note's picture, an entry or a piece", schema: true };
  const c = raw as Record<string, unknown>;
  const at = pair(c["at"]), size = pair(c["size"]);
  if (!at || !size || size[0] <= 0 || size[1] <= 0) return { malformed: "needs where it is (`at: [x, y]`) and its size (`size: [width, height]`)", schema: true };
  const note = text(c["note"]), entry = text(c["entry"]), piece = text(c["piece"]), picture = text(c["picture"]);
  const named = [note && "a note", entry && "an entry", piece && "a piece"].filter(Boolean);
  if (named.length > 1) return { malformed: `names ${named.join(" and ")}: a card is one or the other` };
  if (piece) {
    if (picture !== undefined || c["description"] !== undefined) return { malformed: "is a piece's, which shows the piece's own picture: it has no `picture` or `description`" };
    return { kind: "piece", piece, at, size };
  }
  if (entry) {
    if (picture !== undefined || c["description"] !== undefined) return { malformed: "is an entry's, which shows the entry's own picture: it has no `picture` or `description`" };
    return { kind: "entry", entry, at, size };
  }
  if (note) {
    if (c["description"] !== undefined) return { malformed: "is a note's, whose pictures are described in the note: it has no `description`" };
    if (picture === undefined || picture === WORDS_ONLY) return { kind: "note", note, wordsOnly: picture === WORDS_ONLY, at, size };
    return { kind: "note-picture", note, picture, at, size };
  }
  if (picture === undefined || picture === WORDS_ONLY) return { malformed: "names nothing to show: a picture (`picture: images/…`), a note, an entry or a piece" };
  const description = text(c["description"]);
  return { kind: "picture", picture, ...(description !== undefined ? { description } : {}), at, size };
}

const cardsOf = (data: Record<string, unknown>): unknown[] => (Array.isArray(data["cards"]) ? data["cards"] : []);

/** A board as the module reads it: its cards in order, leaving out any that isn't one (the check reports it). */
export function readBoard(file: ModuleFile): Board {
  const cards = cardsOf(file.data).flatMap((raw) => {
    const card = readCard(raw);
    return "malformed" in card ? [] : [card];
  });
  return { id: file.id, title: file.title, cards, file: file.file };
}

/**
 * A board file's cards where the file has them, by their place in its list: a card that isn't one is
 * undefined, so every edit names a card by where it is in the file.
 */
export function cardsInFile(data: Record<string, unknown>): (BoardCard | undefined)[] {
  return cardsOf(data).map((raw) => {
    const card = readCard(raw);
    return "malformed" in card ? undefined : card;
  });
}

/** A board file's text read as the app reads it: its title and its cards in place, or none if it doesn't parse. */
export function readBoardText(fileText: string): { title: string; cards: (BoardCard | undefined)[] } | undefined {
  const doc = parseDocument(fileText);
  if (doc.errors.length) return undefined;
  const data = doc.toJS() as unknown;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return undefined;
  const d = data as Record<string, unknown>;
  return { title: typeof d["title"] === "string" ? d["title"] : "", cards: cardsInFile(d) };
}

/** The book's boards, in file-name order. */
export const boardsOf = (book: Book): Board[] => book.moduleFiles.filter((f) => f.type === BOARD.key).map(readBoard);

/** The pictures a card shows of its own, as repository paths: a picture alone's, a note's picture's. */
const cardPicture = (card: BoardCard) => (card.kind === "picture" || card.kind === "note-picture" ? [card.picture] : []);

export const BOARD: FileTypeDef = {
  key: "board",
  prefix: "board",
  folder: "boards",
  schema: boardSchema,
  // A picture on a board is kept while the board shows it, even once it leaves its note.
  pictures: (data) => [...new Set(cardsOf(data).flatMap((raw) => {
    const card = readCard(raw);
    return "malformed" in card ? [] : cardPicture(card);
  }))],
  descriptions: (data) =>
    Object.fromEntries(cardsOf(data).flatMap((raw) => {
      const card = readCard(raw);
      return !("malformed" in card) && card.kind === "picture" && card.description ? [[card.picture, card.description]] : [];
    })),
  // The picture menu (#372): Copy to… a board puts the picture's card beside everything on it.
  addPicture: (text, { path, alt, width, height }) => {
    const cards = readBoardText(text)?.cards ?? [];
    return addCard(text, { kind: "picture", picture: path, ...(alt ? { description: alt } : {}), at: besideAll(cards), size: width && height ? pictureSize(width, height) : PICTURE_SIZE });
  },
  // Delete from the book: every card showing it taken off, a note's picture's too, from the last.
  removePicture: (text, path) => {
    const cards = readBoardText(text)?.cards ?? [];
    let out = text;
    for (let i = cards.length - 1; i >= 0; i--) {
      const card = cards[i];
      if (card && cardPicture(card).includes(path)) out = takeOffCard(out, i);
    }
    return out;
  },
  replacePicture: (text, from, to) => {
    const cards = readBoardText(text)?.cards ?? [];
    return editYaml(text, cards.flatMap((card, i) => (card && cardPicture(card).includes(from) ? [{ path: ["cards", i, "picture"], value: to }] : [])));
  },
};

/** The first line of every board the app writes. */
const HEADER = "# A mood board. Kept by Writer.\n";

/** A card on one line of its board's file, as a flow mapping: `- { note: note_4k8h2c, at: [556, 36], size: [252, 300] }`. */
export function cardLine(card: BoardCard): string {
  const fields: Record<string, unknown> =
    card.kind === "picture" ? { picture: card.picture, ...(card.description !== undefined ? { description: card.description } : {}) }
    : card.kind === "note" ? { note: card.note, ...(card.wordsOnly ? { picture: WORDS_ONLY } : {}) }
    : card.kind === "note-picture" ? { note: card.note, picture: card.picture }
    : card.kind === "piece" ? { piece: card.piece }
    : { entry: card.entry };
  const flow = stringify({ ...fields, at: card.at, size: card.size, ...(card.locked ? { locked: true } : {}) }, { collectionStyle: "flow", flowCollectionPadding: true, lineWidth: 0 }).trim();
  return `  - ${flow}\n`;
}

/** A new board's file: its ID, title and cards, each card on a line of its own. */
export function boardFile(board: Omit<Board, "file">): string {
  const head = stringify({ id: board.id, title: board.title }, { lineWidth: 0 });
  return HEADER + head + (board.cards.length ? `cards:\n${board.cards.map(cardLine).join("")}` : "cards: []\n");
}

/** A board's file with card `index` moved and sized: only that card's line changes, and comments stay. */
export function placeCard(fileText: string, index: number, { at, size }: { at?: Pair; size?: Pair }): string {
  return editYaml(fileText, [...(at ? [{ path: ["cards", index, "at"], value: at }] : []), ...(size ? [{ path: ["cards", index, "size"], value: size }] : [])]);
}

/** A board's file with card `index` locked where it is, or unlocked: only that card's line changes. */
export function lockCard(fileText: string, index: number, locked: boolean): string {
  return editYaml(fileText, [locked ? { path: ["cards", index, "locked"], value: true } : { path: ["cards", index, "locked"], remove: true }]);
}

/** Where card `index`'s lines are in a board's file, from the start of its first line to the end of its last; none in a flow list. */
function cardLines(fileText: string, index: number): [number, number] | undefined {
  const cards = parseDocument(fileText).get("cards", true);
  if (!isSeq(cards) || cards.flow) return undefined;
  const item = cards.items[index] as Node | undefined;
  if (!item?.range) return undefined;
  const start = fileText.lastIndexOf("\n", item.range[0] - 1) + 1;
  const newline = fileText.indexOf("\n", Math.max(item.range[1] - 1, item.range[0]));
  return [start, newline < 0 ? fileText.length : newline + 1];
}

/** The cards as the file lists them, whatever they hold: for rewriting a list written as flow, which is rare. */
const rawCards = (fileText: string): unknown[] => {
  const data = parseDocument(fileText).toJS() as Record<string, unknown> | null;
  return data && Array.isArray(data["cards"]) ? data["cards"] : [];
};

/** A board's file with card `index` taken off: its lines go, and everything else stays. */
export function takeOffCard(fileText: string, index: number): string {
  const lines = cardLines(fileText, index);
  if (lines) {
    const out = fileText.slice(0, lines[0]) + fileText.slice(lines[1]);
    // The last card gone: an empty list, still a list.
    return rawCards(fileText).length === 1 ? editYaml(out, [{ path: ["cards"], value: [] }]) : out;
  }
  return editYaml(fileText, [{ path: ["cards"], value: rawCards(fileText).filter((_, i) => i !== index) }]);
}

/**
 * A board's file with card `index` brought to the front (drawn over the others, and read last) or sent
 * to the back (drawn under them, read first): its lines move, unchanged.
 */
export function reorderCard(fileText: string, index: number, to: "front" | "back"): string {
  return moveCard(fileText, index, to === "front" ? rawCards(fileText).length - 1 : 0);
}

/** A board's file with card `index` moved to be card `to`: its lines move, unchanged, and the others keep their order. */
export function moveCard(fileText: string, index: number, to: number): string {
  const count = rawCards(fileText).length;
  if (to === index || Math.min(index, to) < 0 || Math.max(index, to) >= count) return fileText;
  const lines = cardLines(fileText, index);
  const edge = cardLines(fileText, to);
  if (lines && edge) {
    let card = fileText.slice(lines[0], lines[1]);
    const rest = fileText.slice(0, lines[0]) + fileText.slice(lines[1]);
    if (!card.endsWith("\n")) card += "\n";
    // Where that card is once this one's lines are gone: this goes before it, or after it if it came later.
    const at = to < index ? edge[0] : edge[1] - (lines[1] - lines[0]);
    const before = rest.slice(0, at);
    return (before.endsWith("\n") || before === "" ? before : `${before}\n`) + card + rest.slice(at);
  }
  const cards = rawCards(fileText);
  cards.splice(to, 0, ...cards.splice(index, 1));
  return editYaml(fileText, [{ path: ["cards"], value: cards }]);
}

/**
 * The cards as they're read (#209), by their places in the file: in its order, a note's pictures under
 * the note's (first) card where that's on the board too.
 */
export function listed(cards: readonly (BoardCard | undefined)[]): { index: number; under: number[] }[] {
  const out: { index: number; under: number[] }[] = [];
  const notes = new Map<string, number[]>();
  cards.forEach((c, index) => {
    if (!c || c.kind === "note-picture") return;
    const under: number[] = [];
    if (c.kind === "note" && !notes.has(c.note)) notes.set(c.note, under);
    out.push({ index, under });
  });
  cards.forEach((c, index) => {
    if (c?.kind !== "note-picture") return;
    const under = notes.get(c.note);
    if (under) under.push(index);
    else out.push({ index, under: [] });
  });
  return out.sort((a, b) => a.index - b.index);
}

/** The cards one after another as they're read: the order Tab goes in on the board. */
export const readingOrder = (cards: readonly (BoardCard | undefined)[]): number[] => listed(cards).flatMap((c) => [c.index, ...c.under]);

/** Where in the file card `index` goes to be one earlier (-1) or later (1) in the list, among its note's pictures if it's one; undefined at the end. */
export function listMove(cards: readonly (BoardCard | undefined)[], index: number, by: -1 | 1): number | undefined {
  const list = listed(cards);
  const among = list.find((c) => c.under.includes(index))?.under ?? list.map((c) => c.index);
  return among[among.indexOf(index) + by];
}

/** A board's file with a card added on top, on a line of its own. */
export function addCard(fileText: string, card: BoardCard): string {
  const count = rawCards(fileText).length;
  const last = count ? cardLines(fileText, count - 1) : undefined;
  if (last) {
    const before = fileText.slice(0, last[1]);
    return (before.endsWith("\n") ? before : `${before}\n`) + cardLine(card) + fileText.slice(last[1]);
  }
  const doc = parseDocument(fileText);
  if (!count && !doc.has("cards")) return `${fileText.endsWith("\n") || fileText === "" ? fileText : `${fileText}\n`}cards:\n${cardLine(card)}`;
  if (!count) return fileText.replace(/^cards:.*$/m, `cards:\n${cardLine(card).trimEnd()}`);
  return editYaml(fileText, [{ path: ["cards", count], value: parseDocument(cardLine(card).replace(/^  - /, "")).toJS() }]);
}

/** Several cards added after the last, in order. */
export const addCards = (fileText: string, cards: readonly BoardCard[]): string => cards.reduce(addCard, fileText);

/** A new note's and entry's card, as the mock-ups draw them (#208); a piece's is a note's size, or half as tall with no picture to show. */
export const NOTE_SIZE: Pair = [252, 300];
export const PIECE_SIZE: Pair = NOTE_SIZE;
export const PLAIN_PIECE_SIZE: Pair = [252, 150];
export const ENTRY_SIZE: Pair = [196, 230];
/** A picture's card when its picture can't be read. */
export const PICTURE_SIZE: Pair = [240, 180];
const GAP = 40;

/** A new picture's card: the picture's own shape, its longest side `longest`. */
export function pictureSize(width: number, height: number, longest = 280): Pair {
  if (!(width > 0 && height > 0)) return PICTURE_SIZE;
  const scale = longest / Math.max(width, height);
  return [Math.max(48, Math.round(width * scale)), Math.max(36, Math.round(height * scale))];
}

/** Where cards put on a board from elsewhere go: to the right of everything on it, level with its top; at the origin on an empty board. */
export function besideAll(cards: readonly (BoardCard | undefined)[]): Pair {
  const on = cards.filter((c): c is BoardCard => !!c);
  if (!on.length) return [0, 0];
  return [Math.max(...on.map((c) => c.at[0] + c.size[0])) + GAP, Math.min(...on.map((c) => c.at[1]))];
}

/**
 * Where a new card of `size` meant for `at` goes: there, or to the right of any card it would hide, so
 * several added one after another aren't a pile. A card hides one it covers half of or more: a map
 * under it isn't hidden, nor is one locked in place to have cards on it.
 */
export function clearOf(cards: readonly (BoardCard | undefined)[], at: Pair, size: Pair): Pair {
  let x = at[0];
  const over = (a: number, long: number, b: number, other: number) => Math.max(0, Math.min(a + long, b + other) - Math.max(a, b));
  const hidden = () => cards.find((c) => c && !c.locked && over(x, size[0], c.at[0], c.size[0]) * over(at[1], size[1], c.at[1], c.size[1]) >= (c.size[0] * c.size[1]) / 2);
  // Each is passed for good, so this ends.
  for (let c = hidden(); c; c = hidden()) x = c.at[0] + c.size[0] + GAP;
  return [x, at[1]];
}

/**
 * A note and some of its pictures laid out from `at`: the note's card (unless `withNote` is false),
 * then its pictures' cards in a column to its right, each tethered to the note on the board.
 */
export function noteCards(note: string, at: Pair, withNote: boolean, pictures: readonly { path: string; size: Pair }[]): BoardCard[] {
  const out: BoardCard[] = withNote ? [{ kind: "note", note, wordsOnly: false, at, size: NOTE_SIZE }] : [];
  const x = withNote ? at[0] + NOTE_SIZE[0] + GAP * 1.5 : at[0];
  let y = at[1];
  for (const p of pictures) {
    out.push({ kind: "note-picture", note, picture: p.path, at: [x, y], size: p.size });
    y += p.size[1] + GAP / 2;
  }
  return out;
}

/** Cards that aren't one of the five kinds: the file breaks the format in a way its schema can't say. */
function malformedCards(book: Book): Finding[] {
  return book.moduleFiles.filter((f) => f.type === BOARD.key).flatMap((f) =>
    cardsOf(f.data).flatMap((raw, i): Finding[] => {
      const card = readCard(raw);
      return "malformed" in card && !card.schema ? [{ file: f.file, pointer: `/cards/${i}`, message: `Card ${i + 1} ${card.malformed}` }] : [];
    }),
  );
}

/** Cards naming a note, an entry or a piece the book doesn't have: shown as missing, until they're taken off. */
function unknownCards(book: Book): Finding[] {
  const notes = new Set(book.notes.map((n) => n.id));
  const entries = new Set(book.entities.map((e) => e.id));
  const pieces = new Set(book.allPieces.map((p) => p.id));
  return boardsOf(book).flatMap((board) => {
    const out: Finding[] = [];
    cardsOf(book.moduleFiles.find((f) => f.file === board.file)!.data).forEach((raw, i) => {
      const card = readCard(raw);
      if ("malformed" in card) return;
      if (card.kind === "entry" && !entries.has(card.entry)) out.push({ file: board.file, pointer: `/cards/${i}/entry`, message: `The board “${board.title}” shows ${card.entry}, which isn't in the book` });
      if (card.kind === "piece" && !pieces.has(card.piece)) out.push({ file: board.file, pointer: `/cards/${i}/piece`, message: `The board “${board.title}” shows ${card.piece}, which isn't in the book` });
      if ((card.kind === "note" || card.kind === "note-picture") && !notes.has(card.note)) out.push({ file: board.file, pointer: `/cards/${i}/note`, message: `The board “${board.title}” shows the note ${card.note}, which isn't in the book` });
    });
    return out;
  });
}

export const moodBoard: BookModule = defineModule({
  id: "mood-board",
  label: "Mood boards",
  files: [BOARD],
  checks: [
    { code: "E_SCHEMA", severity: "error", find: malformedCards },
    { code: "W_BOARD_UNKNOWN", severity: "warning", find: unknownCards },
  ],
});
