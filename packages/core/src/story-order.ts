import { typesThatAre } from "./fields.ts";
import { pieceName, type Book } from "./model.ts";
import { storyClock } from "./modules.ts";
import { vocabulary } from "./vocabulary.ts";

/*
 * One story order of the book's pieces and events (D32): what every `since` and `until` is read,
 * compared and checked by. The book's story clock (a module's, D14) gives it, by when each happens; a
 * book whose modules keep no time reads in reading order, as does one with no times written.
 */

/** A book, or as much of one as a caller has: without its kind there's no clock, and it's read in reading order. */
export type OrderedBook = Pick<Book, "pieces"> & Partial<Book>;

const orders = new WeakMap<object, ReadonlyMap<string, number>>();

/** Each piece's and each event's place in story order, by ID, worked out once per book. An event with no time has none. */
export function storyOrder(book: OrderedBook): ReadonlyMap<string, number> {
  const known = orders.get(book);
  if (known) return known;
  const ids = (book.kind && book.entities ? storyClock(book as Book)?.order?.(book as Book) : undefined) ?? book.pieces.map((p) => p.id);
  const order = new Map(ids.map((id, i) => [id, i]));
  orders.set(book, order);
  return order;
}

/** What a span may start or end at (D32), by type: a piece, or an entry that's an event. */
export const boundTypes = (book: Book): string[] => [book.kind.piece.key, ...typesThatAre(book, "happening")];

/** What a span starts or ends at, by name: its piece's, as pieceName says it, or its event's. */
export function boundName(book: Book, id: string): string {
  const piece = book.allPieces.find((p) => p.id === id);
  return piece ? pieceName(book, piece) : (book.entities.find((e) => e.id === id)?.name ?? id);
}

const straight = new WeakMap<object, boolean>();

/** Whether the book's pieces happen in the order they're read: then a span holds just where its start and end say. */
function readsStraight(book: Book, order: ReadonlyMap<string, number>): boolean {
  let known = straight.get(book);
  if (known === undefined) {
    known = book.pieces.every((p, i) => i === 0 || order.get(book.pieces[i - 1]!.id)! < order.get(p.id)!);
    straight.set(book, known);
  }
  return known;
}

/** The most runs of pieces named before the rest are counted. */
const NAMED = 3;

/**
 * Where a span doesn't hold though its start and end, read in the book's order, say it does, and where it
 * holds though they don't (D32): ", but not in “The Flood”" of what a flashback is from before, ", also in
 * “The Flood”" of what had ended by then. To be said after its start and end; nothing for a span the
 * flashbacks leave as it reads. A bound that isn't in story order is ignored, as linksAt ignores it.
 */
export function spanAside(book: Book, span: { since?: string | undefined; until?: string | undefined }, quote = (name: string) => `“${name}”`): string {
  if (!span.since && !span.until) return "";
  const order = storyOrder(book);
  if (readsStraight(book, order)) return "";
  const at = book.pieces.map((p) => order.get(p.id)!);
  /** Where a bound comes in reading order: its piece's place, or an event's before the first piece that isn't before it. */
  const read = (id: string) => {
    const piece = book.pieces.findIndex((p) => p.id === id);
    if (piece >= 0) return piece;
    const next = at.findIndex((x) => x >= order.get(id)!);
    return next < 0 ? at.length : next;
  };
  const since = span.since && order.has(span.since) ? span.since : undefined;
  const until = span.until && order.has(span.until) ? span.until : undefined;
  const from = since ? read(since) : 0;
  const to = until ? read(until) : at.length;
  const holds = (i: number) => (!since || order.get(since)! <= at[i]!) && (!until || at[i]! < order.get(until)!);
  const reads = (i: number) => i >= from && i < to;
  const runs = (there: (i: number) => boolean) => {
    const out: { start: number; end: number }[] = [];
    for (let i = 0; i < at.length; i++) {
      if (!there(i)) continue;
      const last = out.at(-1);
      if (last?.end === i - 1) last.end = i;
      else out.push({ start: i, end: i });
    }
    const name = (i: number) => quote(pieceName(book, book.pieces[i]!));
    const said = out.slice(0, NAMED).map((r) => (r.start === r.end ? name(r.start) : `${name(r.start)} to ${name(r.end)}`));
    const more = out.slice(NAMED).reduce((n, r) => n + r.end - r.start + 1, 0);
    if (more) said.push(`${more} more ${more === 1 ? vocabulary(book.kind).piece.one : vocabulary(book.kind).piece.many}`);
    return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : (said[0] ?? "");
  };
  const not = runs((i) => reads(i) && !holds(i));
  const also = runs((i) => !reads(i) && holds(i));
  return `${not && `, but not in ${not}`}${also && `, also in ${also}`}`;
}
