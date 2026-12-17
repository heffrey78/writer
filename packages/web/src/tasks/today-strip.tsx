import { vocabulary, type Book } from "@writer/core";
import { useId, useMemo } from "react";
import { Link } from "react-router";
import { useCommands } from "../commands.ts";
import { cn } from "../ui/cn.ts";
import { itemDetails, listsOf, taskTitle } from "./lists.ts";
import { QuickAdd } from "./quick-add.tsx";
import { TickBox } from "./tick.tsx";
import { deviceZone, useTaskChanges, useTaskList, useTaskSaid, useToday } from "./use-tasks.ts";

/**
 * What's due now in a book, as a strip over the page it opens on (D26, #308): a journal's habits,
 * ticked above today's entry, and the add line (#368), so a to-do is caught where the day is written.
 * Each is ticked with Space or from the palette, and said in the book's live region.
 */
export function TodayStrip({ novelId, novel }: { novelId: string; novel: Book }) {
  const today = useToday();
  const list = useTaskList(novelId, today);
  const w = vocabulary(novel.kind);
  const changes = useTaskChanges(novelId, w.task.one);
  const say = useTaskSaid((s) => s.say);
  const id = useId();
  const now = useMemo(() => (list.data ? listsOf(list.data, deviceZone()).now : []), [list.data]);
  useCommands(
    () =>
      now.map(({ task, item }) => {
        const ticked = !!item?.ticked;
        const day = task.repeat && item ? item.day : today;
        const title = taskTitle(task);
        return {
          id: `tasks.tick.${task.id}.${item?.day ?? ""}`,
          title: `${ticked ? "Untick" : "Tick"}: ${title}`,
          group: w.now,
          keywords: ["tick", "done", "to do", "task", "habit"],
          run: async () => {
            const done = ticked ? await changes.untick(task.id, task.repeat ? item?.day : undefined) : await changes.tick(task.id, day);
            if (done) say(ticked ? `“${title}” isn't ticked now.` : `Ticked “${title}”.`);
          },
        };
      }),
    [now, today, w],
  );
  return (
    <section aria-labelledby={id} className="grid gap-1 rounded-lg border border-rule bg-raised px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id={id} className="text-sm font-semibold">
          {w.now}
        </h2>
        <Link to={`/novels/${novelId}/tasks`} className="text-xs text-accent underline-offset-2 hover:underline">
          All {w.task.many}
        </Link>
      </div>
      <QuickAdd noun={w.task} today={today} add={async (fields) => !!(await changes.create(fields))} onEscape={() => document.getElementById("main")?.focus()} className="py-1" />
      {now.length > 0 && (
        <ul aria-labelledby={id} className="grid gap-0.5">
          {now.map(({ key, task, item, time }) => {
            const ticked = item ? !!item.ticked : task.status === "done";
            const details = itemDetails(item, today);
            return (
              <li key={key} className="flex items-start gap-2.5 py-1 text-sm">
                <TickBox novelId={novelId} task={task} day={item?.day} ticked={ticked} today={today} noun={w.task.one} className="mt-0.5" />
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                  {time && <span className="text-xs text-muted tabular-nums">{time}</span>}
                  <Link to={`/novels/${novelId}/tasks/${task.id}`} className={cn("min-w-0 break-words hover:underline", ticked && "text-muted line-through")}>
                    {taskTitle(task)}
                  </Link>
                  {details.length > 0 && <span className={cn("text-xs", item?.overdue ? "text-warn" : "text-muted")}>{details.join(" · ")}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
