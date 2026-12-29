import { levelFields, vocabulary, type Book, type Piece, type StoryTime } from "@writer/core";
import { compare, piecePlaces } from "./order.ts";
import { timeOf, WHEN, type StoryInstant } from "./time.ts";

/*
 * An undated scene right after a dated flashback (#475): Writer can't tell whether it's part of it. Until
 * it's said, the scene is read where the story had got to before the flashback (D32), and it's asked
 * about, once: yes dates it, no is kept in its front matter with the flashback it isn't part of, so a
 * scene moved after another one is asked about again.
 */

export interface FlashbackQuestion {
  piece: Piece;
  /** The dated flashback right before it. */
  flashback: Piece;
  /** When the piece happens, if it's part of it: as its front matter would say. */
  when: StoryTime;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/**
 * The time a piece following a flashback straight on has: the flashback's own, or where it ends, for
 * one with a time of day that lasts less than a day, so the two aren't taken to be at the same moment.
 */
export function timeAfter(book: Book, flashback: Piece, here: StoryInstant): StoryTime | undefined {
  const { when, duration } = timeOf(flashback, book);
  if (!when || !duration) return when;
  const own = "at" in when ? /T(\d{2}):(\d{2})/.exec(when.at) : /^(\d{2}):(\d{2})$/.exec(when.time ?? "");
  if (!own || here.end - here.start >= DAY) return when;
  // On a clock of its own, so a day of the story and a date are counted the same way.
  const start = "at" in when ? Date.parse(`${when.at.slice(0, 10)}T00:00:00Z`) : when.day * DAY;
  const end = new Date(start + (Number(own[1]) * 60 + Number(own[2])) * MINUTE + (here.end - here.start));
  const time = end.toISOString().slice(11, 16);
  return "at" in when ? { at: `${end.toISOString().slice(0, 10)}T${time}` } : { day: Math.floor(end.getTime() / DAY), time };
}

/**
 * The undated pieces right after a dated flashback, in reading order, that haven't been said to be
 * part of it or not. None in a kind without a word for a flashback, or whose time is its sections'
 * (a campaign's session).
 */
export function flashbackQuestions(book: Book): FlashbackQuestion[] {
  if (!vocabulary(book.kind).time.flashback || levelFields(book.kind).some((l) => l.field.key === WHEN.key)) return [];
  const places = piecePlaces(book);
  return places.flatMap(({ piece, at }, i) => {
    const before = places[i - 1];
    if (at || !before?.at || compare(before.place, before.reached) >= 0) return [];
    if (piece.fields[WHEN.apartKey] === before.piece.id) return [];
    const when = timeAfter(book, before.piece, before.at);
    return when ? [{ piece, flashback: before.piece, when }] : [];
  });
}
