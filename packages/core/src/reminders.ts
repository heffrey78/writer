/*
 * A task's time of day and its reminders (D26, #305; the design is docs/architecture/tasks-spike.md).
 *
 * A task's `at` ("09:00") and `remind` ("30 min before", "the day before at 18:00") are wall-clock
 * times with no zone, kept in words like the repeat rule. Working out when a reminder is due has two
 * steps, kept apart on purpose:
 *
 * 1. From the file alone, with no zone and no clock: each occurrence's reminder as a wall-clock
 *    date and time ("2026-12-05T08:30"). It's the same on every device (`reminderWall`).
 * 2. On one device, now: that wall-clock time made an instant in the device's own IANA zone
 *    (`toInstant`). This is the only step a zone enters, and nothing it gives is written to a file.
 *
 * A task may name an IANA zone after its time, for something fixed to another place: `at: "15:00
 * America/New_York"`, a session with players there, or a call. The writer writes the zone; it's never
 * taken from the device, so the file is still the same everywhere. A zoned task's reminders are worked
 * out in its zone, and give the same instants on every device, which shows them in its own time.
 *
 * Step 2 resolves the times a zone's clock skips or repeats as java.time's ZonedDateTime.of does, so
 * that the page and Android's alarm receiver (Kotlin) agree:
 * - a time in a gap (02:30 when the clock jumps from 02:00 to 03:00) moves forward by the gap's
 *   length, to 03:30;
 * - a time that happens twice (01:30 when the clock goes back from 02:00 to 01:00) is the earlier one.
 */

import { dayNumber, dayOf, nextOnOrAfter, type Day, type Rule } from "./recurrence.ts";

/** Minutes after midnight, 0 to 1439. */
export type Time = number;

/** A wall-clock date and time with no zone, as YYYY-MM-DDTHH:MM. */
export type Wall = string;

/**
 * When to remind, in words:
 * - at the time: when the task is due (needs `at`);
 * - 30 min before, 2 hours before: that much before `at`, on the wall clock (needs `at`);
 * - on the day at 08:00, the day before at 18:00, 3 days before at 09:00: a time on a day before the occurrence, or on its own day.
 */
export type Remind = { before: number } | { daysBefore: number; at: Time };

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** A task's `at`: its time of day, and the zone it's fixed to, if the writer named one. */
export interface At {
  time: Time;
  zone?: string;
}

/** Whether `zone` is an IANA zone this device's zone data knows ("America/New_York", "UTC"). */
export function isZone(zone: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * `at:` read: "09:00", or "15:00 America/New_York". The zone is kept as written (IANA names are case
 * sensitive, and an alias such as "US/Eastern" stays an alias), so the app writes back the same bytes.
 */
export function parseAt(text: string): At | undefined {
  // HH:MM, two digits each, as the app writes it: a reminder's time may be "6:00", a task's is the format's.
  const m = /^\s*(\d{2}:\d{2})(?:\s+(\S+))?\s*$/.exec(text);
  if (!m) return undefined;
  const time = parseTime(m[1]!);
  if (time === undefined || (m[2] !== undefined && !isZone(m[2]))) return undefined;
  return m[2] === undefined ? { time } : { time, zone: m[2] };
}

export const formatAt = (at: At) => (at.zone ? `${formatTime(at.time)} ${at.zone}` : formatTime(at.time));

/** "09:00" read, or undefined. */
export function parseTime(text: string): Time | undefined {
  const m = TIME.exec(text.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

export const formatTime = (t: Time) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;

/** A `remind:` read back, lenient as the repeat rule is. Undefined when it can't be read: never a guess. */
export function parseRemind(text: string): Remind | undefined {
  const s = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "at the time") return { before: 0 };
  let m = /^(\d+) (min|mins|minute|minutes|hour|hours) before$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    const minutes = m[2]!.startsWith("h") ? n * 60 : n;
    return n >= 1 && minutes <= 7 * 1440 ? { before: minutes } : undefined;
  }
  m = /^(on the day|the day before|(\d+) days before) at (.+)$/.exec(s);
  if (m) {
    const at = parseTime(m[3]!);
    const days = m[1] === "on the day" ? 0 : m[1] === "the day before" ? 1 : Number(m[2]);
    return at !== undefined && days <= 60 ? { daysBefore: days, at } : undefined;
  }
  return undefined;
}

export function formatRemind(r: Remind): string {
  if ("before" in r) {
    if (r.before === 0) return "at the time";
    return r.before % 60 === 0 ? `${r.before / 60} ${r.before === 60 ? "hour" : "hours"} before` : `${r.before} min before`;
  }
  const day = r.daysBefore === 0 ? "on the day" : r.daysBefore === 1 ? "the day before" : `${r.daysBefore} days before`;
  return `${day} at ${formatTime(r.at)}`;
}

const wall = (day: Day, t: Time): Wall => `${day}T${formatTime(t)}`;
const minutesOf = (w: Wall) => dayNumber(w.slice(0, 10)) * 1440 + (parseTime(w.slice(11))! as number);
const wallOfMinutes = (m: number): Wall => wall(dayOf(Math.floor(m / 1440)), ((m % 1440) + 1440) % 1440);

/** Step 1: an occurrence's reminder on the wall clock, from the file alone. Undefined for a relative reminder on a task without `at`. */
export function reminderWall(occurrence: Day, at: Time | undefined, r: Remind): Wall | undefined {
  if ("before" in r) return at === undefined ? undefined : wallOfMinutes(dayNumber(occurrence) * 1440 + at - r.before);
  return wall(dayOf(dayNumber(occurrence) - r.daysBefore), r.at);
}

// Step 2, the device's zone. Intl is the one source of zone rules here (Node and the webview ship ICU's tz data).
const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string): Intl.DateTimeFormat {
  let f = formats.get(zone);
  if (!f) formats.set(zone, (f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })));
  return f;
}

/** The wall clock in `zone` at an instant (ms since the epoch), as YYYY-MM-DDTHH:MM. */
export function wallOf(instant: number, zone: string): Wall {
  const p = Object.fromEntries(format(zone).formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The zone's offset from UTC at an instant, in ms. */
export function offsetAt(instant: number, zone: string): number {
  const p = Object.fromEntries(format(zone).formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - (instant - (((instant % 1000) + 1000) % 1000));
}

const DAY_MS = 86_400_000;

/** Step 2: a wall-clock time made an instant in `zone`, a gap moved forward by its length, a repeat taken the first time (java.time's rule). */
export function toInstant(w: Wall, zone: string): number {
  const local = minutesOf(w) * 60_000;
  const offsets = new Set([offsetAt(local - DAY_MS, zone), offsetAt(local, zone), offsetAt(local + DAY_MS, zone)]);
  const valid = [...offsets].map((o) => local - o).filter((i) => offsetAt(i, zone) === local - i);
  if (valid.length) return Math.min(...valid);
  // In a gap: read with the offset from before the jump, which lands as far after it as the gap is long.
  return local - offsetAt(local - DAY_MS, zone);
}

/** What a reminder needs of a task. */
export interface Timed {
  status?: "open" | "done" | "dropped";
  due: Day;
  repeat?: Rule;
  until?: Day;
  at?: Time;
  /** The zone the task's times are in, when the writer named one; otherwise the device's. */
  zone?: string;
  remind: Remind[];
}

export interface Reminder {
  /** The occurrence it's for: its day, as a tick would name it. */
  occurrence: Day;
  /** The reminder as the file gives it, the same everywhere. */
  wall: Wall;
  /** When it fires: the same instant on every device for a zoned task; for another, on this device's clock. */
  instant: number;
}

/** How many days before its occurrence a reminder can be. */
const lead = (rs: readonly Remind[]) => Math.max(0, ...rs.map((r) => ("before" in r ? Math.ceil(r.before / 1440) + 1 : r.daysBefore)));

/**
 * The reminders of a task after `now`, in order, worked out in the task's zone if it names one and
 * otherwise in the device's (`deviceZone`), up to `limit` (Android's alarms are
 * handed a few at a time). An occurrence already ticked has none. A reminder set before its
 * occurrence's time never comes after it: "10 min before" a task at 03:05, on the night the clock jumps from 02:00 to
 * 03:00, is 02:55, which moves forward to 03:55; it fires at 03:05 instead.
 */
export function upcoming(task: Timed, ticked: ReadonlySet<Day>, now: number, deviceZone: string, limit = 1): Reminder[] {
  const zone = task.zone ?? deviceZone;
  if (task.status === "done" || task.status === "dropped" || !task.remind.length) return [];
  const today = wallOf(now, zone).slice(0, 10);
  const from = dayOf(dayNumber(today) - lead(task.remind) - 1);
  const out: Reminder[] = [];
  let day: Day | undefined = task.repeat ? nextOnOrAfter(task.repeat, task.due, from, task.until) : task.due >= from ? task.due : undefined;
  for (let steps = 0; day !== undefined && steps < 2000; steps++) {
    // Occurrences come in order, and each one's reminders are at most `lead` days before it.
    if (out.length >= limit && dayNumber(day) - lead(task.remind) - 1 > dayNumber(out[limit - 1]!.wall.slice(0, 10))) break;
    if (!ticked.has(day)) {
      const due = task.at === undefined ? undefined : toInstant(wall(day, task.at), zone);
      for (const r of task.remind) {
        const w = reminderWall(day, task.at, r);
        if (w === undefined) continue;
        // Held at the task's time only when the zone's jump would carry it past: a reminder the writer
        // set after the time ("on the day at 20:00" for a task at 09:00) stays where they put it.
        const instant = due === undefined || w > wall(day, task.at!) ? toInstant(w, zone) : Math.min(toInstant(w, zone), due);
        if (instant > now) out.push({ occurrence: day, wall: w, instant });
      }
      out.sort((a, b) => a.instant - b.instant || a.wall.localeCompare(b.wall));
    }
    day = task.repeat ? nextOnOrAfter(task.repeat, task.due, dayOf(dayNumber(day) + 1), task.until) : undefined;
  }
  return out.slice(0, limit);
}
