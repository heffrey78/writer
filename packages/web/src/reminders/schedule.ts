import type { ShelfReminder } from "@writer/client";
import { toInstant, wallOf } from "@writer/core";
import type { ShellReminder } from "../desktop.ts";

/**
 * The desktop's reminders as the shell is handed them (#312, D26): the engine's next reminders across
 * the shelf (already instants in the device's zone, through its clock's jumps, by core's `upcoming`),
 * each with its words. Worked out here so the shell never works out a time itself.
 */

/** A book as a reminder names it: its title, and its kind for the kind's word. */
export interface ReminderBook {
  title: string;
  kind?: string;
}

/** A reminder the page keeps: the engine's, with its book's title and kind. */
export interface PageReminder extends ShelfReminder {
  bookTitle: string;
  kind?: string;
}

/** What each kind calls tasks: "To do" for the Journal and the Campaign, "Tasks" for the others. */
export function taskWord(kind?: string): string {
  return kind === "journal" || kind === "campaign" || kind === "recipes" ? "To do" : "Tasks";
}

const day = (instant: number, zone: string) => wallOf(instant, zone).slice(0, 10);

/**
 * When a reminder's task is, in the device's own time: its time of day ("07:30"), with its day when
 * that isn't today ("tomorrow 07:30", "Sat 5 Dec 07:30"); a task without a time has only its day.
 */
export function whenText(r: Pick<ShelfReminder, "occurrence" | "due">, zone: string, now: number, locale?: string): string {
  const today = day(now, zone);
  const tomorrow = day(Date.parse(`${today}T12:00:00Z`) + 86_400_000, "UTC");
  const on = r.due !== undefined ? day(r.due, zone) : r.occurrence;
  const dayText =
    on === today
      ? "today"
      : on === tomorrow
        ? "tomorrow"
        : new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${on}T12:00:00Z`));
  if (r.due === undefined) return dayText;
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(new Date(r.due));
  return on === today ? time : `${dayText} ${time}`;
}

/** A reminder's notification: "To do: Morning pages", and "A Year at the Estuary · 07:30". */
export function reminderText(r: PageReminder, zone: string, now: number, locale?: string): { title: string; body: string } {
  return { title: `${taskWord(r.kind)}: ${r.title}`, body: `${r.bookTitle} · ${whenText(r, zone, now, locale)}` };
}

/** The same for the same occurrence's reminder at the same time, whichever window works it out. */
export const reminderId = (r: Pick<ShelfReminder, "book" | "task" | "occurrence" | "instant">) => `${r.book}/${r.task}/${r.occurrence}/${r.instant}`;

/** The engine's reminders with their books', for the page to keep; a book no longer on the shelf has none. */
export function withBooks(reminders: readonly ShelfReminder[], books: ReadonlyMap<string, ReminderBook>): PageReminder[] {
  return reminders.flatMap((r) => {
    const book = books.get(r.book);
    return book ? [{ ...r, bookTitle: book.title, ...(book.kind ? { kind: book.kind } : {}) }] : [];
  });
}

/**
 * What the shell is handed: each reminder after `now`, soonest first, with its words in the device's
 * `zone` as they read when it fires ("tomorrow" said the evening before, not when it was handed over).
 */
export function shellSchedule(reminders: readonly PageReminder[], zone: string, now: number, locale?: string): ShellReminder<PageReminder>[] {
  return reminders
    .filter((r) => r.instant > now)
    .sort((a, b) => a.instant - b.instant)
    .map((r) => ({ id: reminderId(r), at: r.instant, ...reminderText(r, zone, r.instant, locale), book: r.book, task: r.task, data: r }));
}

/** Of the reminders since Writer last ran, those that passed while it was closed (not those still to come). */
export function missedWhileClosed<T extends Pick<ShelfReminder, "instant">>(reminders: readonly T[], now: number): T[] {
  return reminders.filter((r) => r.instant <= now);
}

/**
 * When a snooze ends: in 10 minutes, in an hour, or tomorrow at this time on the device's clock (a
 * day of 23 or 25 hours, across a jump of the clock, keeps the time; a time the clock skips moves on by the jump).
 */
export function snoozeUntil(choice: "10m" | "1h" | "tomorrow", now: number, zone: string): number {
  if (choice === "10m") return now + 10 * 60_000;
  if (choice === "1h") return now + 60 * 60_000;
  const wall = wallOf(now, zone);
  const next = day(Date.parse(`${wall.slice(0, 10)}T12:00:00Z`) + 86_400_000, "UTC");
  return toInstant(`${next}T${wall.slice(11)}`, zone) + (now % 60_000);
}
