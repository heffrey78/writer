import type { Day, Task } from "@writer/core";
import { useState } from "react";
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
  const say = useTaskSaid((s) => s.say);
  const [shown, setShown] = useState<boolean>();
  const checked = shown ?? ticked;
  const title = taskTitle(task);
  const toggle = async () => {
    const on = !checked;
    setShown(on);
    const repeats = task.repeat !== undefined;
    const done = on ? await changes.tick(task.id, repeats && day ? day : today) : await changes.untick(task.id, repeats ? day : undefined);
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
