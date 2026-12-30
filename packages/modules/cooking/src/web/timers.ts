import { useMemo } from "react";
import { create } from "zustand";
import { firstWords } from "@writer/core";
import { readTimers, type Timer } from "../core/index.ts";

/*
 * The timers running in a book (#496), kept in the page's storage as the sessions are, and apart from
 * them: a timer goes on when its cooking is finished or started again, until it's stopped. Two
 * windows on one book share them, so one answered in either is answered in both.
 */

const PREFIX = "writer:cooking-timers:";
const useKept = create<{ kept: Record<string, Timer[]> }>(() => ({ kept: {} }));

/** What storage has, or undefined where it's off. */
function stored(novelId: string): Timer[] | undefined {
  try {
    return readTimers(localStorage.getItem(PREFIX + novelId));
  } catch {
    return undefined;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key?.startsWith(PREFIX)) useKept.setState((s) => ({ kept: { ...s.kept, [e.key!.slice(PREFIX.length)]: readTimers(e.newValue) } }));
  });
}

export const timersOf = (novelId: string): Timer[] => useKept.getState().kept[novelId] ?? stored(novelId) ?? [];

/** Change a book's timers: made on what's kept now, which another window may have changed. */
export function changeTimers(novelId: string, to: (now: Timer[]) => Timer[]): void {
  const timers = to(timersOf(novelId));
  useKept.setState((s) => ({ kept: { ...s.kept, [novelId]: timers } }));
  try {
    if (timers.length) localStorage.setItem(PREFIX + novelId, JSON.stringify(timers));
    else localStorage.removeItem(PREFIX + novelId);
  } catch {
    // Storage may be off, or full: they run while the page is open.
  }
}

/** Which it is, by its step: "Step 3: Add the chickpeas, tomatoes…". */
export const stepName = (t: Pick<Timer, "step" | "text">): string => `Step ${t.step}: ${firstWords(t.text)}`;

/** The book's timers, followed as they change. */
export function useTimers(novelId: string): Timer[] {
  const kept = useKept((s) => s.kept[novelId]);
  return useMemo(() => kept ?? stored(novelId) ?? [], [kept, novelId]);
}

export function startTimer(novelId: string, timer: Omit<Timer, "id" | "ends">): void {
  changeTimers(novelId, (now) => [...now, { ...timer, id: crypto.randomUUID(), ends: Date.now() + timer.seconds * 1000 }]);
}
