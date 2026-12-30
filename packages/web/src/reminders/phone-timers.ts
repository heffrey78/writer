import { onAndroid } from "../platform.ts";

/*
 * Timers on the phone (#497): a page's running timers handed to the Android app, whose alarms ring
 * them with the phone locked, or Writer behind or closed. The page rings its own while the app's in
 * front. Elsewhere there's nothing to hand them to.
 */

/** A running timer as the app takes it (PageTimer in the plugin's Timers.kt). */
export interface PhoneTimer {
  id: string;
  /** When it ends, in milliseconds since 1970. */
  ends: number;
  /** What the notification says: which it is, then what it's part of. */
  title: string;
  text: string;
  /** The page a tap opens: "/novels/…". */
  path: string;
}

/** One answered in its notification, that the page hasn't taken yet: stopped, or ending later. */
export interface TimerAnswer {
  id: string;
  ends?: number;
}

export interface TimersHanded {
  /** Whether Android lets Writer's alarms come on time, and its notifications show. */
  exact: boolean;
  notifications: boolean;
  answers: TimerAnswer[];
}

async function invoke<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>("reminders", { op, args });
}

/** One at a time, in the order they're asked: a list handed over late would replace a newer one. */
let last: Promise<unknown> = Promise.resolve();
const inTurn = <T>(ask: () => Promise<T>): Promise<T> => {
  const next = last.then(ask);
  last = next.catch(() => {});
  return next;
};

/** Hand over a book's running timers, in place of its last. Undefined where there's no phone to ring them. */
export const handTimers = (book: string, timers: PhoneTimer[]): Promise<TimersHanded | undefined> => (onAndroid ? inTurn(() => invoke<TimersHanded>("setTimers", { book, timers })) : Promise.resolve(undefined));

/** The book's page is left (or, with no book, the app has just started without one): from now its timers ring from their alarms, in front too. */
export const leaveTimers = (book?: string): void => {
  if (onAndroid) void inTurn(() => invoke("timersLeft", book === undefined ? {} : { book })).catch(() => {});
};

/**
 * Ask Android to let timers ring without the page: Writer's notifications first, by its prompt or,
 * after a no, its settings; then its alarms, by Android's setting for them. What's allowed is heard
 * when the page is next in front.
 */
export async function allowTimers(allowed: { exact: boolean; notifications: boolean }): Promise<void> {
  if (!allowed.notifications) {
    const { state } = await invoke<{ state: string }>("notifications", { ask: false });
    // Refused before, or allowed with the timers' own channel turned off: only the settings can change it.
    if (state !== "prompt") return invoke("notificationSettings");
    if ((await invoke<{ state: string }>("notifications", { ask: true })).state !== "granted") return;
  }
  if (!allowed.exact) await invoke("timerSettings");
}
