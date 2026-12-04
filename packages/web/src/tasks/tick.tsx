import type { ShelfItem } from "@writer/client";
import type { Day, Task } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, keys } from "../api.ts";
import { cn } from "../ui/cn.ts";
import { taskTitle } from "./lists.ts";
import { useTaskChanges, useTaskSaid } from "./use-tasks.ts";

/**
 * A task's box (D26): ticked with Space or a click, and said in the live region. For a repeating task
 * it ticks the occurrence on `day`; for a one-off it marks the task done today. The box shows the
 * change at once, before the engine has answered.
 */
export function TickBox({
  novelId,
  task,
  day,
  ticked,
  today,
  noun,
  label,
  className,
}: {
  novelId: string;
  task: Task;
  day: Day | undefined;
  ticked: boolean;
  today: Day;
  noun: string;
  /** What the box is called: the task's title unless said. */
  label?: string;
  className?: string;
}) {
  const changes = useTaskChanges(novelId, noun);
  const repeats = task.repeat !== undefined;
  const change = async (on: boolean) => !!(on ? await changes.tick(task.id, repeats && day ? day : today) : await changes.untick(task.id, repeats ? day : undefined));
  return <Box title={taskTitle(task)} ticked={ticked} change={change} label={label} className={className} />;
}

/**
 * A box on the shelf's Today row (#308): the same, for a task in a book that isn't open, which the
 * shelf knows only by what's due. A failure is said in the live region.
 */
export function ShelfTickBox({ book, item, today, noun, label, className }: { book: string; item: ShelfItem; today: Day; noun: string; label?: string; className?: string }) {
  const tick = useShelfTick();
  return <Box title={item.title} ticked={!!item.ticked} change={(on) => tick(book, item, on, today, noun)} label={label} className={className} />;
}

/** Tick or untick a task due now in a book on the shelf: true once it's written, else false after saying why. */
export function useShelfTick() {
  const queryClient = useQueryClient();
  const say = useTaskSaid((s) => s.say);
  return async (book: string, item: ShelfItem, on: boolean, today: Day, noun: string): Promise<boolean> => {
    try {
      if (on) await api.tasks.tick(book, item.task, { on: item.repeats ? item.day : today });
      else await api.tasks.untick(book, item.task, item.repeats ? item.day : undefined);
      return true;
    } catch (e) {
      say(`Couldn't ${on ? "tick" : "untick"} the ${noun} “${item.title}”: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["tasks", "shelf"] }), queryClient.invalidateQueries({ queryKey: keys.tasks(book) }), queryClient.invalidateQueries({ queryKey: keys.novel(book) })]);
    }
  };
}

/** The box itself: it shows the change at once, says it once it's written, and goes back if it wasn't. */
function Box({ title, ticked, change, label, className }: { title: string; ticked: boolean; change: (on: boolean) => Promise<boolean>; label?: string | undefined; className?: string | undefined }) {
  const say = useTaskSaid((s) => s.say);
  const [shown, setShown] = useState<boolean>();
  const checked = shown ?? ticked;
  const toggle = async () => {
    const on = !checked;
    setShown(on);
    const done = await change(on);
    setShown(undefined);
    if (done) say(on ? `Ticked “${title}”.` : `“${title}” isn't ticked now.`);
  };
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={() => void toggle()}
      aria-label={label ?? title}
      className={cn("size-4 shrink-0 cursor-pointer accent-accent", className)}
    />
  );
}

/** The live region ticks are said in: one, always there, so a screen reader hears each. */
export function TaskSaid() {
  const said = useTaskSaid((s) => s.said);
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {said}
    </div>
  );
}
