import { typesThatAre } from "./fields.ts";
import { pieceName, type Book } from "./model.ts";
import { storyClock } from "./modules.ts";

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
