import type { ShelfDue } from "@writer/client";
import { word, type Day } from "@writer/core";
import { useId, type MouseEvent } from "react";
import { Link } from "react-router";
import { useCommands } from "../commands.ts";
import { desktop, useOpenNovel } from "../desktop.ts";
import { cn } from "../ui/cn.ts";
import { dueCount, itemDetails, shelfRows } from "./lists.ts";
import { ShelfTickBox, TaskSaid, useShelfTick } from "./tick.tsx";
import { deviceZone, useTaskSaid } from "./use-tasks.ts";

/*
 * What's due now across the shelf (D26, #308): a count on each book's card, and a Today row above
 * the books listing every book's tasks due now, each ticked there into its own book.
 */

/** A book's kind's words for its tasks, as the engine gives them: the shelf has no kinds of its own. */
const wordsOf = (due: Pick<ShelfDue, "words">) => ({ task: word(due.words.task), now: due.words.now });

/** A book's count for its card, in its kind's words ("2 to do today"); none when nothing's left to tick. */
export const countOf = (due: ShelfDue | undefined) => due && dueCount(due, wordsOf(due));

/** The count on a book's card, on the foot of its cover. `id` is for the cover's link to be described by it. */
export function DueCount({ count, id }: { count: string; id: string }) {
  return (
    <span id={id} className="pointer-events-none absolute inset-x-1.5 bottom-1.5 mx-auto w-fit rounded-full bg-accent-fill px-2 py-0.5 text-center text-[11px] leading-4 font-semibold text-on-accent shadow">
      {count}
    </span>
  );
}

/**
 * The Today row: each book with something due now, its tasks with boxes to tick, their times on this
 * device's clock, and what's overdue or missed. Nothing when nothing's due. Its ticks are said in a
 * live region of its own, and each is in the palette too.
 */
export function ShelfToday({ books, today, error }: { books: ShelfDue[] | undefined; today: Day; error?: Error | null }) {
  const tick = useShelfTick();
  const say = useTaskSaid((s) => s.say);
  useCommands(
    () =>
      (books ?? []).flatMap((b) => {
        const w = wordsOf(b);
        return b.now.map((item) => ({
          id: `shelf.tick.${b.book}.${item.task}.${item.day}`,
          title: `${item.ticked ? "Untick" : "Tick"}: ${item.title} (${b.title})`,
          group: "Today",
          keywords: ["tick", "done", "to do", "task", "habit"],
          run: async () => {
            if (await tick(b.book, item, !item.ticked, today, w.task.one)) say(item.ticked ? `“${item.title}” isn't ticked now.` : `Ticked “${item.title}”.`);
          },
        }));
      }),
    [books, today],
  );
  const id = useId();
  return (
    <>
      <TaskSaid />
      {error ? (
        <p className="mt-6 text-sm text-muted">Couldn't read what's due today: {error.message}</p>
      ) : (
        books &&
        books.length > 0 && (
          <section aria-labelledby={id} className="mt-8">
            <h2 id={id} className="mb-3 text-sm font-medium tracking-[0.14em] text-muted uppercase">
              Today
            </h2>
            <div className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]">
              {books.map((b) => (
                <BookToday key={b.book} due={b} today={today} />
              ))}
            </div>
          </section>
        )
      )}
    </>
  );
}

function BookToday({ due, today }: { due: ShelfDue; today: Day }) {
  const w = wordsOf(due);
  const openNovel = useOpenNovel();
  const id = useId();
  const zone = deviceZone();
  // In the desktop app, a book opens in a window of its own.
  const go = (e: MouseEvent, path: string) => {
    if (!desktop) return;
    e.preventDefault();
    openNovel(due.book, path);
  };
  return (
    <section aria-labelledby={id} className="grid min-w-0 content-start rounded-lg border border-rule bg-raised">
      <h3 id={id} className="flex flex-wrap items-baseline justify-between gap-x-2 px-3 pt-2 pb-1 text-sm">
        <Link to={`/novels/${due.book}/tasks`} onClick={(e) => go(e, "tasks")} className="min-w-0 font-semibold break-words hover:underline">
          {due.title}
        </Link>
        <span className="text-xs text-muted">{w.task.Many}</span>
      </h3>
      <ul aria-label={`${due.title}: ${w.task.many}`} className="grid divide-y divide-rule">
        {shelfRows(due, zone).map(({ item, time }) => {
          const details = itemDetails(item, today);
          return (
            <li key={`${item.task}:${item.day}`} className="flex items-start gap-2.5 px-3 py-2">
              <ShelfTickBox book={due.book} item={item} today={today} noun={w.task.one} className="mt-0.5" />
              <div className="grid min-w-0 flex-1 gap-0.5 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {time && <span className="text-xs text-muted tabular-nums">{time}</span>}
                  <Link to={`/novels/${due.book}/tasks/${item.task}`} onClick={(e) => go(e, `tasks/${item.task}`)} className={cn("min-w-0 break-words hover:underline", item.ticked && "text-muted line-through")}>
                    {item.title}
                  </Link>
                </div>
                {details.length > 0 && <p className={cn("text-xs", item.overdue ? "text-warn" : "text-muted")}>{details.join(" · ")}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
