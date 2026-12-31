import { dateKnown, dayNumber, dayOf, type Book, type Day, type Entity } from "@writer/core";
import { durationMs, entryInstant, eventTypes } from "@writer/module-story-time/core";

/*
 * The calendar's events (#535): which days of a month each is on. Pure, so it's tested on fixed days.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** An event on a day of the calendar. */
export interface DayEvent {
  entry: Entity;
  day: Day;
  /** The days it starts and ends on: the same for one that's over in a day. */
  first: Day;
  last: Day;
  /** The time it starts, "18:30", on its first day, where it has one. */
  time?: string;
}

export interface MonthEvents {
  days: Map<Day, DayEvent[]>;
  /** Those known only to be in the month (D31), so on no day of it. */
  sometime: Entity[];
  /** How many there are, each once. */
  count: number;
}

/** The days an event covers, and the time it starts; undefined for one with no day (no time, or only a year or a month). */
function span(book: Book, entry: Entity, types: ReadonlySet<string>): Omit<DayEvent, "entry" | "day"> | undefined {
  const at = entryInstant(book, entry, types);
  if (!at?.dated || at.known) return undefined;
  const first = dayOf(Math.floor(at.start / DAY));
  const length = durationMs(entry.duration) ?? 0;
  // One of whole days is on that many, whatever time it starts; one of hours is on the days it touches.
  const whole = length > 0 && !entry.duration!.includes("T");
  const end = whole ? Math.floor(at.start / DAY) + length / DAY - 1 : Math.floor((length ? at.start + length - 1 : at.start) / DAY);
  const { when } = entry;
  const timed = when && ("at" in when ? when.at.includes("T") : when.time !== undefined);
  return { first, last: dayOf(end), ...(timed ? { time: new Date(at.start).toISOString().slice(11, 16) } : {}) };
}

/**
 * The events of a month ("2026-10"), on every day each covers: a day's begun earlier or without a time
 * first, then by time. One known only by its month is apart, and one only by its year isn't in it.
 */
export function eventsIn(book: Book, month: string): MonthEvents {
  const types = new Set(eventTypes(book));
  const from = dayNumber(`${month}-01`);
  // The month's last day: the day before the next month's first.
  const to = dayNumber(`${dayOf(from + 31).slice(0, 7)}-01`) - 1;
  const found: DayEvent[] = [];
  const sometime: Entity[] = [];
  let count = 0;
  for (const entry of book.entities) {
    if (!types.has(entry.type) || !entry.when) continue;
    if ("at" in entry.when && dateKnown(entry.when.at) === "month") {
      if (entry.when.at === month) sometime.push(entry);
      continue;
    }
    const on = span(book, entry, types);
    if (!on) continue;
    const start = Math.max(from, dayNumber(on.first));
    const end = Math.min(to, dayNumber(on.last));
    if (start <= end) count++;
    for (let n = start; n <= end; n++) found.push({ entry, day: dayOf(n), ...on });
  }
  const rank = (e: DayEvent) => (e.first < e.day ? "0" : e.time ? `2${e.time}` : "1");
  found.sort((a, b) => a.day.localeCompare(b.day) || rank(a).localeCompare(rank(b)) || a.first.localeCompare(b.first) || a.entry.name.localeCompare(b.entry.name));
  const days = new Map<Day, DayEvent[]>();
  for (const e of found) days.set(e.day, [...(days.get(e.day) ?? []), e]);
  return { days, sometime: sometime.sort((a, b) => a.name.localeCompare(b.name)), count: count + sometime.length };
}
