/*
 * Reminders on the phone (#313, D26). Android's alarms fire them whether or not the app runs, from a
 * list the page hands over: the next reminders across the shelf, as wall-clock times, not instants,
 * so the app's receiver makes them instants again on the phone's clock after a change of zone. The
 * page sends the list as it starts, when it comes back to the front, and when a task changes; first
 * it writes into their books the ticks a notification's Done kept on the phone while it slept.
 */
import { formatTime, type Task } from "@writer/core";
import type { LibraryEntry, ShelfReminder } from "@writer/client";

/** At most this far ahead (D26): the page refreshes the list long before it runs out. */
export const AHEAD_MS = 60 * 24 * 60 * 60 * 1000;
/** And at most this many. */
export const MOST = 200;

/** One reminder as the app's alarms take it (Reminder in the plugin's Reminders.kt). */
export interface PhoneReminder {
  book: string;
  task: string;
  occurrence: string;
  /** When to remind, on the wall clock (YYYY-MM-DDTHH:MM), in `zone` or the phone's. */
  wall: string;
  zone?: string;
  /** The task's own time that occurrence: a reminder before it is never carried past it by a jump. */
  due?: string;
  /** A snooze: when it ends, as an instant. */
  until?: number;
  title: string;
  bookTitle: string;
  /** The kind's word for a task, as the notification says it: "To do: Morning pages". */
  word: string;
}

/** What a task is called in a book of `kind`: "To do" in a journal or a campaign, "Task" elsewhere. */
export function taskWord(kind: string | undefined): string {
  return kind === "journal" || kind === "campaign" || kind === "recipes" ? "To do" : "Task";
}

/**
 * The shelf's next reminders made the app's list: those within `AHEAD_MS` of `now`, with their
 * book's title and word, and their task's own time from `tasks` (each book's, by ID).
 */
export function phoneReminders(reminders: readonly ShelfReminder[], books: readonly Pick<LibraryEntry, "id" | "title" | "kind">[], tasks: ReadonlyMap<string, readonly Pick<Task, "id" | "at">[]>, now: number): PhoneReminder[] {
  const byId = new Map(books.map((b) => [b.id, b]));
  return reminders
    .filter((r) => r.instant <= now + AHEAD_MS)
    .slice(0, MOST)
    .map((r) => {
      const book = byId.get(r.book);
      const at = tasks.get(r.book)?.find((t) => t.id === r.task)?.at;
      return {
        book: r.book,
        task: r.task,
        occurrence: r.occurrence,
        wall: r.wall,
        ...(r.zone ? { zone: r.zone } : {}),
        ...(at !== undefined ? { due: `${r.occurrence}T${formatTime(at)}` } : {}),
        ...(r.snoozed ? { until: r.instant } : {}),
        title: r.title,
        bookTitle: book?.title ?? "",
        word: taskWord(book?.kind),
      };
    });
}

/** Whether a request the page made changed a task: a new one, a change, a tick, a deletion. */
export function changesTasks(url: string, method: string | undefined): boolean {
  if (!method || method.toUpperCase() === "GET") return false;
  return /\/api\/novels\/[^/]+\/tasks(?:[/?]|$)/.test(new URL(url, "http://x").pathname);
}

/** Said when a task changes, so the phone's reminders follow (packages/web/src/api.ts). */
export const TASKS_CHANGED = "writer-tasks-changed";
