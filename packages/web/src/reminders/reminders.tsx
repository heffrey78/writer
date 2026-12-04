import { todayOf } from "@writer/core";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { api } from "../api.ts";
import { useCommands } from "../commands.ts";
import { desktop, deviceZone, onShellCommand, remindersMissedSince, scheduleReminders, setTray, traySetting, useOpenNovel, type TrayState } from "../desktop.ts";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";
import { missedWhileClosed, reminderId, reminderText, shellSchedule, snoozeUntil, withBooks, type PageReminder } from "./schedule.ts";

/**
 * Reminders in the desktop app (#312, D26). The shell fires them as the system's notifications; this
 * page hands it the next ones and keeps them current: at launch, every minute (so a task changed in
 * any window is reminded of on time), on waking, and when the device's zone or offset changes. With
 * the app in front, a reminder also shows here as a banner, read out politely and never taking the
 * focus; Esc puts it away. What passed while Writer was closed is listed once, in a note. *Reminders…*
 * in the palette lists what's due, each with Done and Snooze. The web build has none of this.
 */

/** How many reminders the shell is handed at once: well past the next refresh. */
const HANDED = 200;
/** How often the page hands them over again; a longer gap between two looks means the computer slept. */
const EVERY_MS = 60_000;
/** Windows share their origin: one that handed them over this lately spares the others. */
const SHARED_KEY = "writer.reminders.handed";

type Snooze = "10m" | "1h" | "tomorrow";
export const SNOOZES: { choice: Snooze; label: string }[] = [
  { choice: "10m", label: "Snooze 10 minutes" },
  { choice: "1h", label: "Snooze 1 hour" },
  { choice: "tomorrow", label: "Snooze till tomorrow" },
];

interface RemindersState {
  /** Fired or missed and not yet done, snoozed or put away: what Reminders… lists as due. */
  due: PageReminder[];
  /** The next ones, as last handed to the shell. */
  next: PageReminder[];
  /** The one the banner shows. */
  banner: PageReminder | null;
  /** Those that passed while Writer was closed, for the note at launch. */
  missed: PageReminder[];
  /** What the live region last said ("Done: Morning pages"). */
  said: string;
  dialog: boolean;
  zone: string;
}

export const useReminders = create<RemindersState>(() => ({ due: [], next: [], banner: null, missed: [], said: "", dialog: false, zone: pageZone() }));

function pageZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

const addDue = (due: PageReminder[], more: PageReminder[]) => [...due.filter((d) => !more.some((m) => reminderId(m) === reminderId(d))), ...more];
const without = (list: PageReminder[], r: PageReminder) => list.filter((d) => reminderId(d) !== reminderId(r));

async function books(): Promise<Map<string, { title: string; kind?: string }>> {
  const { novels } = await api.library();
  return new Map(novels.map((n) => [n.id, { title: n.title, ...(n.kind ? { kind: n.kind } : {}) }]));
}

/** Work out the shelf's next reminders and hand them to the shell. */
export async function refreshReminders(): Promise<void> {
  const zone = (await deviceZone()) ?? pageZone();
  const now = Date.now();
  const [reminders, shelf] = await Promise.all([api.shelfTasks.reminders(zone, { from: now, limit: HANDED }), books()]);
  const next = withBooks(reminders, shelf);
  useReminders.setState({ next, zone });
  try {
    localStorage.setItem(SHARED_KEY, String(now));
  } catch {
    // Private storage: each window hands them over itself.
  }
  await scheduleReminders(shellSchedule(next, zone, now));
}

function handedLately(now: number): boolean {
  try {
    return now - Number(localStorage.getItem(SHARED_KEY) ?? 0) < EVERY_MS - 5_000;
  } catch {
    return false;
  }
}

/** Done: the occurrence ticked (a one-off task done today), and its snooze let go. */
export async function doneWith(r: PageReminder): Promise<void> {
  await (r.repeats ? api.tasks.tick(r.book, r.task, { on: r.occurrence }) : api.tasks.tick(r.book, r.task, { on: todayOf(new Date()) }));
  if (r.snoozed) await api.shelfTasks.unsnooze({ book: r.book, task: r.task, on: r.occurrence });
  settled(r, `Done: ${r.title}`);
}

/** Snooze, kept on this device only. */
export async function snooze(r: PageReminder, choice: Snooze): Promise<void> {
  const until = snoozeUntil(choice, Date.now(), useReminders.getState().zone);
  await api.shelfTasks.snooze({ book: r.book, task: r.task, on: r.occurrence, until });
  const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", timeZone: useReminders.getState().zone }).format(new Date(until));
  settled(r, `Snoozed till ${choice === "tomorrow" ? "tomorrow " : ""}${time}: ${r.title}`);
}

function settled(r: PageReminder, said: string) {
  useReminders.setState((s) => ({ due: without(s.due, r), missed: without(s.missed, r), banner: s.banner && reminderId(s.banner) === reminderId(r) ? null : s.banner, said }));
  void refreshReminders().catch(() => {});
}

/** What the shell tells the page about reminders (reminders.rs): fired, the writer's Open, Done or Snooze on one, or those slept through. */
interface ReminderCommand {
  action: "fired" | "open" | "done" | "snooze" | "missed";
  reminders: PageReminder[];
}

function inFront() {
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Hand the shell the reminders, and keep them current, while this page is open in the desktop app. */
function useSchedule() {
  useEffect(() => {
    if (!desktop) return;
    let last = Date.now();
    let offset = new Date().getTimezoneOffset();
    let zone = pageZone();
    const refresh = () => void refreshReminders().catch(() => {});
    refresh();
    // Once a launch, whatever passed while Writer was closed, in one note.
    void remindersMissedSince().then(async (since) => {
      if (since === null) return;
      const zone = (await deviceZone()) ?? pageZone();
      const now = Date.now();
      const [reminders, shelf] = await Promise.all([api.shelfTasks.reminders(zone, { from: since, limit: HANDED }), books()]);
      const missed = missedWhileClosed(withBooks(reminders, shelf), now);
      if (missed.length) useReminders.setState((s) => ({ missed, due: addDue(s.due, missed) }));
    });
    const tick = setInterval(() => {
      const now = Date.now();
      const woke = now - last > 2 * EVERY_MS;
      const moved = new Date().getTimezoneOffset() !== offset || pageZone() !== zone;
      last = now;
      offset = new Date().getTimezoneOffset();
      zone = pageZone();
      if (woke || moved || !handedLately(now)) refresh();
    }, EVERY_MS);
    const shown = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", shown);
    };
  }, []);
}

/** The shell's reminder commands, run here. */
function useShellReminders() {
  useEffect(
    () =>
      onShellCommand("reminder", (arg) => {
        if (!arg) return;
        const { action, reminders } = JSON.parse(arg) as ReminderCommand;
        const [first] = reminders;
        if (!first) return;
        if (action === "done") return void doneWith(first).catch((e: Error) => useReminders.setState({ banner: first, said: `Couldn't mark it done: ${e.message}` }));
        if (action === "snooze") return void snooze(first, "10m").catch((e: Error) => useReminders.setState({ banner: first, said: `Couldn't snooze it: ${e.message}` }));
        if (action === "missed") return void useReminders.setState((s) => ({ due: addDue(s.due, reminders) }));
        // Fired, or opened from its notification: due, and the banner shows it where the app is in front.
        useReminders.setState((s) => ({ due: addDue(s.due, [first]), ...(action === "open" || inFront() ? { banner: first, said: bannerText(first, s.zone) } : {}) }));
      }),
    [],
  );
}

function bannerText(r: PageReminder, zone: string): string {
  const { title, body } = reminderText(r, zone, Date.now());
  return `${title} · ${body}`;
}

/** The tray setting, and the palette's command for it. */
function useTrayCommand() {
  const [tray, setState] = useState<TrayState | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  useEffect(() => {
    if (desktop) void traySetting().then(setState);
  }, []);
  useCommands(
    () =>
      tray
        ? [
            {
              id: "app.tray",
              title: "Keep Writer running in the tray",
              group: "App",
              keywords: ["background", "reminders", "close", "system tray"],
              isActive: () => tray.on,
              run: () => {
                if (!tray.available) return setWhy(tray.why ?? "This desktop can't show Writer in the tray.");
                void setTray(!tray.on).then((state) => {
                  setState(state);
                  if (state && !state.available) setWhy(state.why ?? null);
                });
              },
            },
          ]
        : [],
    [tray],
  );
  return why && (
    <Modal title="Keep Writer running in the tray" onClose={() => setWhy(null)}>
      <p className="text-sm">{why}</p>
      <p className="text-sm text-muted">Until then, closing Writer's last window quits it, and reminders come only while it's open.</p>
      <Button className="justify-self-end" onClick={() => setWhy(null)} data-autofocus>
        OK
      </Button>
    </Modal>
  );
}

/** A reminder's Done, its snoozes, and Open: Done and Snooze first. */
function Actions({ r, onOpen }: { r: PageReminder; onOpen: () => void }) {
  const fail = (what: string) => (e: Error) => useReminders.setState({ said: `Couldn't ${what}: ${e.message}` });
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" variant="primary" onClick={() => void doneWith(r).catch(fail("mark it done"))}>
        Done
      </Button>
      {SNOOZES.map((s) => (
        <Button key={s.choice} size="sm" onClick={() => void snooze(r, s.choice).catch(fail("snooze it"))}>
          {s.label}
        </Button>
      ))}
      <Button size="sm" variant="ghost" onClick={onOpen}>
        Open
      </Button>
    </div>
  );
}

/** Reminders in the desktop app: the shell's schedule, the banner, the note at launch, and Reminders…. */
export function Reminders() {
  useSchedule();
  useShellReminders();
  const tray = useTrayCommand();
  const { banner, missed, said, dialog, due, next, zone } = useReminders();
  const openNovel = useOpenNovel();
  const open = (r: PageReminder) => openNovel(r.book, `tasks/${r.task}`);
  useCommands(
    () => (desktop ? [{ id: "app.reminders", title: "Reminders…", group: "App", keywords: ["due", "to do", "tasks", "snooze", "notifications"], run: () => useReminders.setState({ dialog: true }) }] : []),
    [],
  );
  // Esc puts the banner and the note away first, before what has the focus (the editor) hears it,
  // unless a dialog or menu is open over the page.
  useEffect(() => {
    if (!banner && !missed.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[role=dialog],[role=menu]")) return;
      e.preventDefault();
      e.stopPropagation();
      useReminders.setState(banner ? { banner: null } : { missed: [] });
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [banner, missed]);
  if (!desktop) return null;
  const today = next.filter((r) => r.instant - Date.now() < 24 * 60 * 60_000 && !due.some((d) => reminderId(d) === reminderId(r)));
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 top-2 z-30 flex flex-col items-center gap-2 px-4">
        {banner && (
          <section aria-label="Reminder" className="pointer-events-auto grid w-full max-w-xl gap-2 rounded-lg border border-rule bg-raised p-3 text-ink shadow-lg">
            <p className="text-sm font-medium">{bannerText(banner, zone)}</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Actions r={banner} onOpen={() => open(banner)} />
              <Button size="sm" variant="ghost" aria-label="Put the reminder away" onClick={() => useReminders.setState({ banner: null })}>
                Dismiss
              </Button>
            </div>
          </section>
        )}
        {!banner && missed.length > 0 && (
          <section aria-label="Missed reminders" className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center justify-between gap-2 rounded-lg border border-rule bg-raised p-3 text-ink shadow-lg">
            <p className="text-sm">
              While Writer was closed: {missed.length} reminder{missed.length === 1 ? "" : "s"}
            </p>
            <div className="flex gap-1.5">
              <Button size="sm" onClick={() => useReminders.setState({ dialog: true, missed: [] })}>
                Show them
              </Button>
              <Button size="sm" variant="ghost" onClick={() => useReminders.setState({ missed: [] })}>
                Dismiss
              </Button>
            </div>
          </section>
        )}
      </div>
      {/* Read out politely, and never moving the focus. */}
      <p aria-live="polite" className="sr-only">
        {banner ? said : missed.length ? `While Writer was closed: ${missed.length} reminder${missed.length === 1 ? "" : "s"}` : said}
      </p>
      {dialog && (
        <Modal title="Reminders" onClose={() => useReminders.setState({ dialog: false })} className="max-w-xl">
          <section aria-labelledby="reminders-due" className="grid gap-2">
            <h3 id="reminders-due" className="font-semibold">
              Due
            </h3>
            {due.length === 0 ? (
              <p className="text-sm text-muted">Nothing's due. Reminders show here once their time comes.</p>
            ) : (
              <ul className="grid gap-3">
                {due.map((r) => (
                  <li key={reminderId(r)} className="grid gap-1.5">
                    <span className="text-sm">{bannerText(r, zone)}</span>
                    <Actions
                      r={r}
                      onOpen={() => {
                        useReminders.setState({ dialog: false });
                        open(r);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="reminders-next" className="grid gap-2">
            <h3 id="reminders-next" className="font-semibold">
              In the next day
            </h3>
            {today.length === 0 ? (
              <p className="text-sm text-muted">No reminders in the next day.</p>
            ) : (
              <ul className="grid gap-1 text-sm">
                {today.map((r) => (
                  <li key={reminderId(r)}>{bannerText(r, zone)}</li>
                ))}
              </ul>
            )}
          </section>
          <p className="text-sm text-muted" aria-live="polite">
            {said}
          </p>
        </Modal>
      )}
      {tray}
    </>
  );
}
