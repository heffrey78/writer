import type { TaskFields } from "@writer/client";
import { MANIFEST, todayOf, type Book, type Day } from "@writer/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { api, keys } from "../api.ts";
import { useNotice } from "../novel/notice.tsx";

/** Whether a book keeps tasks (D26): format 3's. A gh-writer novel (formats 1 and 2) keeps its Issues. */
export const keepsTasks = (book: Pick<Book, "manifest">) => book.manifest === MANIFEST;

/** The device's own IANA zone: a task without one is read on its clock. */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Today on this device (D26: the device's date, never written to a file), passed to the engine with
 * each ask. It turns over at midnight, and when the page is shown again after a sleep.
 */
export function useToday(): Day {
  const [today, setToday] = useState(() => todayOf(new Date()));
  useEffect(() => {
    const check = () => setToday(todayOf(new Date()));
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
    const timer = setTimeout(check, midnight + 1000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [today]);
  return today;
}

/** The book's tasks, and what's due on `today` (Now, Next, Any time). */
export function useTaskList(novelId: string, today: Day, { enabled = true } = {}) {
  return useQuery({ queryKey: [...keys.tasks(novelId), "list", today], queryFn: () => api.tasks.list(novelId, today), enabled });
}

/** What's due on `today` in each book on the shelf that keeps tasks (#308): its card's count, and the Today row. */
export function useShelfDue(today: Day) {
  return useQuery({ queryKey: keys.shelfTasks(today), queryFn: () => api.shelfTasks.due(today) });
}

/** One task, its file's hash, its ticks, and where a repeating one stands on `today`. */
export function useTask(novelId: string, id: string, today: Day) {
  return useQuery({ queryKey: [...keys.tasks(novelId), "task", id, today], queryFn: () => api.tasks.get(novelId, id, today), retry: false });
}

/** What's said of a tick, in a live region that's always there (novel-page.tsx): "Ticked “Morning pages”." */
export const useTaskSaid = create<{ said: string; say: (said: string) => void }>((set) => ({ said: "", say: (said) => set({ said }) }));

/**
 * Changes to tasks. Each answers once the engine has written it, or undefined after saying why it
 * couldn't; either way the lists and the book are asked again.
 */
export function useTaskChanges(novelId: string, noun = "task") {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const settled = () => Promise.all([queryClient.invalidateQueries({ queryKey: keys.tasks(novelId) }), queryClient.invalidateQueries({ queryKey: keys.novel(novelId) })]);
  const run = async <T>(what: string, change: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await change();
    } catch (e) {
      show({ message: `Couldn't ${what}: ${e instanceof Error ? e.message : String(e)}` });
      return undefined;
    } finally {
      await settled();
    }
  };
  return {
    create: (fields: TaskFields) => run(`make the ${noun}`, () => api.tasks.create(novelId, fields)),
    update: (id: string, changes: TaskFields, base?: string) => run(`change the ${noun}`, () => api.tasks.update(novelId, id, changes, base)),
    tick: (id: string, on: Day) => run(`tick the ${noun}`, () => api.tasks.tick(novelId, id, { on })),
    untick: (id: string, on?: Day) => run(`untick the ${noun}`, () => api.tasks.untick(novelId, id, on)),
    remove: (id: string, base?: string) => run(`delete the ${noun}`, () => api.tasks.delete(novelId, id, base)),
  };
}
