import type { LibraryEntry, ShelfDue } from "@writer/client";
import { word, type Day } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState, type MouseEvent } from "react";
import { Link } from "react-router";
import { api, keys } from "../api.ts";
import { useCommands } from "../commands.ts";
import { desktop, useOpenNovel } from "../desktop.ts";
import { cn } from "../ui/cn.ts";
import { dueCount, itemDetails, shelfRows } from "./lists.ts";
import { QuickAdd, type QuickFields } from "./quick-add.tsx";
import { ShelfTickBox, TaskSaid, useShelfTick } from "./tick.tsx";
import { deviceZone, useTaskSaid } from "./use-tasks.ts";

/*
 * What's due now across the shelf (D26, #308): a count on each book's card, and a Today row above
 * the books listing every book's tasks due now, each ticked there into its own book. The row's add
 * line (#368) adds to a book chosen from a short list, or to the only one.
 */

/** A book's kind's words for its tasks, as the engine gives them: the shelf has no kinds of its own. */
const wordsOf = (due: Pick<ShelfDue, "words">) => ({ task: word(due.words.task), now: due.words.now });

/** A book's count for its card, in its kind's words ("2 to do today"); none when nothing's left to tick. */
export const countOf = (due: ShelfDue | undefined) => due && dueCount(due, wordsOf(due));

/** A book's kind's word for its tasks, from the shelf's entry: "Task" unless the kind has its own. */
const taskWord = (entry: Pick<LibraryEntry, "tasks">) => word(entry.tasks ?? { label: "Task", plural: "Tasks" });

/** The count on a book's card, on the foot of its cover. `id` is for the cover's link to be described by it. */
export function DueCount({ count, id }: { count: string; id: string }) {
  return (
    <span id={id} className="pointer-events-none absolute inset-x-1.5 bottom-1.5 mx-auto w-fit rounded-full bg-accent-fill px-2 py-0.5 text-center text-[11px] leading-4 font-semibold text-on-accent shadow">
      {count}
    </span>
  );
}

/**
 * The Today row: the add line, then each book with something due now, its tasks with boxes to tick,
 * their times on this device's clock, and what's overdue or missed. Nothing while the shelf has no
 * books. Its ticks and adds are said in a live region of its own, and each tick is in the palette too.
 */
export function ShelfToday({ books, shelf, today, error }: { books: ShelfDue[] | undefined; shelf: LibraryEntry[]; today: Day; error?: Error | null }) {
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
        (shelf.length > 0 || (books && books.length > 0)) && (
          <section aria-labelledby={id} className="mt-8">
            <h2 id={id} className="mb-3 text-sm font-medium tracking-[0.14em] text-muted uppercase">
              Today
            </h2>
            {shelf.length > 0 && <AddToBook shelf={shelf} today={today} />}
            {books && books.length > 0 && (
              <div className="mt-3 grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]">
                {books.map((b) => (
                  <BookToday key={b.book} due={b} today={today} />
                ))}
              </div>
            )}
          </section>
        )
      )}
    </>
  );
}

/** The add line on the shelf: to the book chosen, the one opened last to start with. */
function AddToBook({ shelf, today }: { shelf: LibraryEntry[]; today: Day }) {
  const queryClient = useQueryClient();
  const say = useTaskSaid((s) => s.say);
  const [chosen, setChosen] = useState<string>();
  const book = shelf.find((b) => b.id === chosen) ?? shelf[0]!;
  const w = taskWord(book);
  const id = useId();
  const add = async (to: LibraryEntry, fields: QuickFields) => {
    try {
      await api.tasks.create(to.id, fields);
      return true;
    } catch (e) {
      say(`Couldn't add the ${taskWord(to).one} “${fields.title}” to ${to.title}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["tasks", "shelf"] }), queryClient.invalidateQueries({ queryKey: keys.tasks(to.id) }), queryClient.invalidateQueries({ queryKey: keys.novel(to.id) })]);
    }
  };
  return (
    <QuickAdd noun={w} today={today} label={`Add ${w.a} to ${book.title}`} addedTo={book.title} add={(fields) => add(book, fields)} className="max-w-2xl">
      {shelf.length > 1 && (
        <span className="flex min-w-0 items-center gap-1.5 text-sm">
          <label htmlFor={id} className="text-muted">
            To
          </label>
          <select id={id} value={book.id} onChange={(e) => setChosen(e.target.value)} className="h-8 max-w-full min-w-0 rounded-md border border-rule bg-raised px-2 text-sm text-ink max-md:h-11">
            {shelf.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
        </span>
      )}
    </QuickAdd>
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
