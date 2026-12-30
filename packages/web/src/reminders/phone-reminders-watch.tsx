import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import type { Task } from "@writer/core";
import { api, queryClient } from "../api.ts";
import { useCommands } from "../commands.ts";
import { useNotice } from "../novel/notice.tsx";
import { phoneReminders, TASKS_CHANGED } from "./phone-reminders.ts";
import { leaveTimers } from "./phone-timers.ts";

/** What a notification opened the app at: a reminder's task, or a timer's page. */
interface Opened {
  book?: string;
  task?: string;
  path?: string;
}

type Allowed = "granted" | "prompt" | "denied";

/** One of the app's reminder operations (`reminders` in packages/mobile/src-tauri). */
async function reminders<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>("reminders", { op, args });
}

/** Whether Writer may show notifications, and with `ask`, Android's prompt first. */
export const notificationsAllowed = (ask: boolean) => reminders<{ state: Allowed }>("notifications", { ask }).then((a) => a.state, () => "granted" as const);

/** Android's settings for Writer's notifications, where they're turned on after a no. */
export const openNotificationSettings = () => void reminders("notificationSettings").catch(() => {});

/** The page asked for notifications once, on this phone: Android's prompt isn't shown again and again. */
const ASKED = "writer.reminders-asked";

/**
 * The ticks Done kept on the phone written into their books, then the next reminders across the
 * shelf handed to the app's alarms. True when there are any.
 */
export async function refreshPhoneReminders(): Promise<boolean> {
  const applied = await api.shelfTasks.applyPending().catch(() => undefined);
  if (applied?.ticked.length) await queryClient.invalidateQueries();
  const now = Date.now();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [shelf, library] = await Promise.all([api.shelfTasks.reminders(zone, { from: now, limit: 200 }), api.library()]);
  // The task's own time, for each book with a reminder: a reminder before it is held at it.
  const tasks = new Map<string, Task[]>();
  for (const book of new Set(shelf.map((r) => r.book))) tasks.set(book, (await api.tasks.list(book).catch(() => undefined))?.tasks ?? []);
  const list = phoneReminders(shelf, library.novels, tasks, now);
  await reminders("setReminders", { reminders: list });
  return list.length > 0;
}

/**
 * Reminders on the phone (#313): the list kept up to date with the tasks, a notification's tap
 * opening its task, and notifications asked for the first time the writer sets a reminder, never
 * at launch. Refused, the writer is told reminders show in Writer only, and where to turn them on.
 * In the palette: reminders on the minute, or within ten minutes.
 */
export function PhoneReminders() {
  const navigate = useNavigate();
  const go = useRef(navigate);
  go.current = navigate;
  const exact = useRef(false);

  useEffect(() => {
    const open = ({ book, task, path }: Opened) => {
      // A timer's page (#497), one of the app's own.
      if (path?.startsWith("/novels/")) void go.current(path);
      else if (book && task) void go.current(`/novels/${encodeURIComponent(book)}/tasks/${encodeURIComponent(task)}`);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (afterChange: boolean) => {
      clearTimeout(timer);
      timer = setTimeout(() => void refreshPhoneReminders().then((any) => void (afterChange && any && askOnce()), () => {}), afterChange ? 800 : 0);
    };
    const changed = () => refresh(true);
    const woke = () => refresh(false);
    const opened = (e: Event) => {
      open((e as CustomEvent<Opened>).detail);
    };
    refresh(false);
    leaveTimers();
    void reminders<Opened | null>("reminderOpened").then((o) => open(o ?? {}), () => {});
    void reminders<{ exact: boolean }>("reminderTiming").then((t) => void (exact.current = t.exact), () => {});
    window.addEventListener(TASKS_CHANGED, changed);
    window.addEventListener("writer-foreground", woke);
    // Done or Snooze pressed in a notification while the app's open: written now.
    window.addEventListener("writer-reminders", woke);
    window.addEventListener("writer-open-task", opened);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(TASKS_CHANGED, changed);
      window.removeEventListener("writer-foreground", woke);
      window.removeEventListener("writer-reminders", woke);
      window.removeEventListener("writer-open-task", opened);
    };
  }, []);

  // Registered once, reading what the app says as it changes: a palette open as the app answers
  // keeps its list (and the option under the writer's finger).
  useCommands(
    () => [
      {
        id: "app.reminders.exact",
        title: "Reminders on the minute",
        group: "App",
        keywords: ["notification", "alarm", "exact", "time"],
        isActive: () => exact.current,
        run: () =>
          void reminders<{ exact: boolean; allowed: boolean }>("reminderTiming", { exact: !exact.current }).then((t) => {
            exact.current = t.exact;
            if (t.exact && !t.allowed) useNotice.getState().show({ message: "Allow Writer to set alarms and reminders in Android's settings, then come back: until then reminders come within ten minutes of their time." });
          }),
      },
    ],
    [],
  );
  return null;
}

/** The first reminder set on this phone: Writer's notifications asked for, in its words, then Android's prompt. */
async function askOnce() {
  const state = await notificationsAllowed(false);
  if (state === "granted") return;
  let asked = false;
  try {
    asked = localStorage.getItem(ASKED) !== null;
  } catch {
    // Asked again next time, then.
  }
  if (asked) return;
  try {
    localStorage.setItem(ASKED, "1");
  } catch {
    // Only so it isn't asked again.
  }
  const refused = () =>
    useNotice.getState().show({
      message: "Reminders show in Writer only. To get them as notifications, turn on Writer's notifications in Android's settings.",
      action: { label: "Open settings", run: openNotificationSettings },
      secondary: { label: "Not now", run: () => {} },
    });
  if (state === "denied") return refused();
  useNotice.getState().show({
    message: "Writer reminds you with a notification, even when it's closed. Allow notifications to get them.",
    action: { label: "Allow notifications", run: () => void notificationsAllowed(true).then((s) => s !== "granted" && refused()) },
    secondary: { label: "Not now", run: () => {} },
  });
}
