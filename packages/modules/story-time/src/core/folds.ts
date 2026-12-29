import { storyDate, type Book } from "@writer/core";
import { itemId, itemWords, type TimelineItem } from "./time.ts";
import { lanesOf, type Lane, type LaneMode, type Timeline } from "./timeline.ts";

/*
 * Long stretches of history on the timeline (#472): more than a few events in a row, with no piece
 * between them, are one column until it's opened. A long one opens into shorter ones (its centuries,
 * then their decades, years, months and days), so opening one never puts hundreds of columns on
 * screen. Pieces never fold: the book itself can always be found among its history.
 */

/** As many events in a row as show without folding. */
const LOOSE = 3;
/** As many events, or shorter folds, as one opens into. */
const MOST = 12;

const DAY = 86_400_000;

/** A stretch of events shown as one column. */
export interface Fold {
  /** Its first event's ID, and how deep it is within others where it is: its own while the events around it stay as they are. */
  id: string;
  /** When it covers: "1204 to 1588", "1200s", "Apr to Aug 1590". */
  label: string;
  items: TimelineItem[];
  /** 0 for a stretch between pieces; 1 for one within it, and so on. */
  depth: number;
}

export type Column = { fold?: undefined; item: TimelineItem } | { fold: Fold; item?: undefined };

/** An open fold, over the columns it opened into: from `from`, up to but without `to`. */
export interface OpenFold {
  fold: Fold;
  from: number;
  to: number;
}

const iso = (i: TimelineItem) => new Date(i.at.start).toISOString();

/** When some events cover, as briefly as says it. */
function range(items: readonly TimelineItem[]): string {
  const [a, b] = [items[0]!, items.at(-1)!];
  if (!a.at.dated) {
    const [from, to] = [a, b].map((i) => Math.floor(i.at.start / DAY) + 1);
    return from === to ? `Day ${from}` : `Day ${from} to Day ${to}`;
  }
  const [from, to] = [iso(a), iso(b)];
  const known = (k: "year" | "month") => a.at.known === k || b.at.known === k;
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${from.slice(0, 4)} to ${to.slice(0, 4)}`;
  if (known("year")) return from.slice(0, 4);
  const month = storyDate(to.slice(0, 7));
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${storyDate(from.slice(0, 7)).replace(/ \d+$/, "")} to ${month}`;
  if (known("month")) return month;
  const day = storyDate(to.slice(0, 10));
  return from.slice(0, 10) === to.slice(0, 10) ? day : `${Number(from.slice(8, 10))} to ${day}`;
}

/** The spans a long fold opens into, longest first: how much of a date each shares, and what one is called. */
const SPANS: { shared: number; label: (key: string) => string }[] = [
  { shared: 2, label: (k) => (Number(k) ? `${Number(k)}00s` : "Before 100") },
  // The first decade of a century, said in full: "1200s" is the century.
  { shared: 3, label: (k) => (k.endsWith("0") ? `${k}0 to ${k}9` : `${Number(k)}0s`) },
  { shared: 4, label: storyDate },
  { shared: 7, label: storyDate },
  { shared: 10, label: storyDate },
];

/** As much of an event's date as is shared, and as is known: one dated only by its year is in none of its months. */
const sharedDate = (i: TimelineItem, shared: number) => iso(i).slice(0, Math.min(shared, i.at.known === "year" ? 4 : i.at.known === "month" ? 7 : shared));

/** A long stretch in shorter ones: by the longest span of the calendar that divides it, or in equal parts where none does it well (days of the story, a hundred events of one day). */
function parts(items: TimelineItem[]): { label: string; items: TimelineItem[] }[] {
  for (const { shared, label } of items[0]!.at.dated ? SPANS : []) {
    const out: { key: string; label: string; items: TimelineItem[] }[] = [];
    for (const i of items) {
      const key = sharedDate(i, shared);
      if (out.at(-1)?.key === key) out.at(-1)!.items.push(i);
      else out.push({ key, label: key.length === shared ? label(key) : storyDate(key), items: [i] });
    }
    if (out.length > MOST) break;
    if (out.length > 1) return out;
  }
  const size = Math.ceil(items.length / Math.min(MOST, Math.ceil(items.length / MOST)));
  return Array.from({ length: Math.ceil(items.length / size) }, (_, k) => items.slice(k * size, (k + 1) * size)).map((some) => ({ label: range(some), items: some }));
}

/** What a fold opens into: its events, or shorter folds of them (an event alone in its span, as itself). */
function opened(fold: Fold): Column[] {
  if (fold.items.length <= MOST) return fold.items.map((item) => ({ item }));
  const depth = fold.depth + 1;
  return parts(fold.items).map(({ label, items }) => (items.length === 1 ? { item: items[0]! } : { fold: { id: `${itemId(items[0]!)}.${depth}`, label, items, depth } }));
}

/** The timeline's columns with every stretch folded: its pieces, the events near them, and the folds between. */
function folded(items: readonly TimelineItem[]): Column[] {
  const out: Column[] = [];
  let run: TimelineItem[] = [];
  const flush = () => {
    if (run.length > LOOSE) out.push({ fold: { id: itemId(run[0]!), label: range(run), items: run, depth: 0 } });
    else out.push(...run.map((item) => ({ item })));
    run = [];
  };
  for (const item of items) {
    // Days of the story can't be placed among dates: a fold never covers both.
    if (item.kind === "scene" || (run.length && run[0]!.at.dated !== item.at.dated)) flush();
    if (item.kind === "scene") out.push({ item });
    else run.push(item);
  }
  flush();
  return out;
}

/** A row of a list in story time: something in it, or a fold, open (what it holds comes after it) or not. */
export type FoldedRow = { item: TimelineItem; fold?: undefined } | { fold: Fold; open: boolean; item?: undefined };

/** Things in story time as a list (the outline's), long stretches of events folded as the timeline folds them, those in `open` opened in place. */
export function foldedRows(items: readonly TimelineItem[], open: ReadonlySet<string>): FoldedRow[] {
  const place = (some: Column[]): FoldedRow[] =>
    some.flatMap((c) => (!c.fold ? [{ item: c.item }] : open.has(c.fold.id) ? [{ fold: c.fold, open: true }, ...place(opened(c.fold))] : [{ fold: c.fold, open: false }]));
  return place(folded(items));
}

/** Whether there are too many events without a time to list them all: they're one fold. */
export const foldsUndated = (events: readonly unknown[]) => events.length > LOOSE;

export interface TimelineLayout {
  columns: Column[];
  /** The folds that are open, outer ones before those within them. */
  open: OpenFold[];
  /** Whether anything on the timeline folds, open or not. */
  folds: boolean;
  /** The lanes something shows in: one whose events are all folded comes with them. */
  lanes: Lane[];
  /** Each piece's column, by ID. */
  columnOf: Map<string, number>;
}

/** The timeline as it's drawn, with the folds in `open` opened. */
export function timelineLayout(book: Book, t: Timeline, mode: LaneMode, open: ReadonlySet<string> = new Set()): TimelineLayout {
  const columns: Column[] = [];
  const opens: OpenFold[] = [];
  const place = (some: Column[]) => {
    for (const c of some) {
      if (!c.fold || !open.has(c.fold.id)) {
        columns.push(c);
        continue;
      }
      const o = { fold: c.fold, from: columns.length, to: 0 };
      opens.push(o);
      place(opened(c.fold));
      o.to = columns.length;
    }
  };
  const all = folded(t.items);
  place(all);
  const shown = new Set(columns.flatMap((c) => (c.item ? lanesOf(book, c.item, mode) : [])));
  return {
    columns,
    open: opens,
    folds: all.some((c) => c.fold),
    lanes: t.lanes.filter((l) => shown.has(l.id)),
    columnOf: new Map(columns.flatMap((c, k) => (c.item?.kind === "scene" ? [[c.item.scene.id, k] as const] : []))),
  };
}

/** How many events there are, in their own words where they're all of one kind: "4 off-page events", "14 ages", else "14 events". */
export function eventCount(book: Book, items: readonly TimelineItem[]): string {
  const words = [...new Map(items.map((i) => itemWords(book, i)).map((w) => [w.one, w])).values()];
  return words.length === 1 ? words[0]!.count(items.length) : `${items.length} events`;
}

/** The first and the last thing in a column, for the time between it and its neighbours. */
export const columnEnds = (c: Column): { first: TimelineItem; last: TimelineItem } => (c.item ? { first: c.item, last: c.item } : { first: c.fold.items[0]!, last: c.fold.items.at(-1)! });
