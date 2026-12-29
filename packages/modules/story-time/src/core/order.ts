import type { Book, Piece } from "@writer/core";
import { entryInstant, eventTypes, pieceInstant, type StoryInstant } from "./time.ts";

/*
 * The story order every span is read in (D32): the book's pieces, and its events with a time, by when
 * they happen.
 */

/** Where something sits: dates first, then numbered days no date places among them (as the timeline has them), then a book with no times at all. */
export interface Place {
  scale: 0 | 1 | 2;
  start: number;
}

export const placeOf = (at: StoryInstant): Place => ({ scale: at.dated ? 0 : 1, start: at.start });
export const compare = (a: Place, b: Place) => a.scale - b.scale || a.start - b.start;

/**
 * Where each piece is, in reading order, and how far the story had got before it. An undated piece is
 * at the furthest point reached before it, undated opening pieces at the first time the book gives.
 */
export function piecePlaces(book: Book): { piece: Piece; at?: StoryInstant; place: Place; reached: Place }[] {
  const at = book.pieces.map((p) => pieceInstant(book, p));
  const first = at.find((x) => x !== undefined);
  let furthest: Place = first ? placeOf(first) : { scale: 2, start: 0 };
  return book.pieces.map((piece, i) => {
    const own = at[i];
    const reached = furthest;
    const place = own ? placeOf(own) : reached;
    if (compare(place, reached) > 0) furthest = place;
    return { piece, ...(own ? { at: own } : {}), place, reached };
  });
}

/**
 * The IDs of the book's pieces and events in story order. An undated piece is at the furthest point the
 * story had reached before it, undated opening pieces at the first time the book gives, and pieces at
 * one time are in reading order, after an event that happens then. So a book whose pieces have no
 * times is in reading order, after its events. An event with no time isn't in it.
 */
export function orderInStory(book: Book): string[] {
  const pieces = piecePlaces(book).map(({ piece, place }, i) => ({ id: piece.id, place, tie: i }));
  const types = new Set(eventTypes(book));
  const events = book.entities
    .filter((e) => types.has(e.type) && e.when)
    .flatMap((e) => {
      const when = entryInstant(book, e, types);
      // One known only by its year or its month is before a day in it, as on the timeline.
      return when ? [{ id: e.id, place: placeOf(when), tie: when.known === "year" ? -3 : when.known === "month" ? -2 : -1 }] : [];
    });
  return [...events, ...pieces].sort((a, b) => compare(a.place, b.place) || a.tie - b.tie || a.id.localeCompare(b.id)).map((x) => x.id);
}
