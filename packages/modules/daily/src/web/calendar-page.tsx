import { countWords, vocabulary, type Book } from "@writer/core";
import { ChevronLeft, ChevronRight, Square, SquareCheck, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Link } from "react-router";
import { useNarrow } from "@writer/web/narrow.ts";
import { taskTitle, timeOf } from "@writer/web/tasks/lists.ts";
import { TickBox } from "@writer/web/tasks/tick.tsx";
import { deviceZone, useToday } from "@writer/web/tasks/use-tasks.ts";
import { Button } from "@writer/web/ui/button.tsx";
import { cn } from "@writer/web/ui/cn.ts";
import { PAGE } from "@writer/web/ui/page.ts";
import { useViewParams } from "@writer/web/ui/view-params.ts";
import { entriesIn, isDay, type Day } from "../core/index.ts";
import { toDosIn, type DayToDo } from "./to-dos.ts";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const number = new Intl.NumberFormat();
/** The most to-dos a day shows by name on a wide screen: with more, the rest are in the day's list. */
const SHOWN = 3;
const dayName = (day: Day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "2026-10" moved by `by` months. */
function shift(month: string, by: number): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

/**
 * The calendar (#38): a month of days, Monday first, each with its entries and their words, today
 * marked and, without one, a way to write it. Its to-dos are on their days too (#479): by name, with
 * their boxes, where there's room, and on a phone as a count; a press on the count, or on "2 more",
 * lists the day's under the calendar. Earlier and later months by their buttons; the month and the
 * day shown are in the address (?month=2026-10&day=2026-10-16).
 */
export function CalendarPage({ novelId, novel }: { novelId: string; novel: Book }) {
  const [params, setParams] = useViewParams();
  const now = useToday();
  const narrow = useNarrow();
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "") ? params.get("month")! : now.slice(0, 7);
  const w = vocabulary(novel.kind);
  const entries = entriesIn(novel, month);
  const first = new Date(`${month}-01T00:00:00Z`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  // Monday first: the blank days before the 1st.
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (Day | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const name = first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const written = [...entries.values()].flat();
  const go = (to: string) => setParams({ month: to === now.slice(0, 7) ? undefined : to, day: undefined });
  const toDos = toDosIn(novel, month, now);
  const left = [...toDos.values()].flat().filter((t) => !t.ticked).length;
  // The day whose to-dos are listed under the calendar.
  const asked = params.get("day");
  const listed = isDay(asked) && toDos.has(asked) ? asked : undefined;
  const listId = useId();
  // Opened by a press, the list takes the focus; closed, the press's button has it back.
  const opener = useRef<HTMLButtonElement | null>(null);
  const toggle = (day: Day, button: HTMLButtonElement) => {
    opener.current = button;
    setParams({ day: listed === day ? undefined : day });
  };
  const close = () => {
    setParams({ day: undefined });
    opener.current?.focus();
  };

  return (
    <div className={cn(PAGE, "grid content-start gap-4")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Calendar</h1>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => go(shift(month, -1))} aria-label="Earlier month">
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span className="min-w-36 text-center font-medium">{name}</span>
          <Button size="sm" variant="ghost" onClick={() => go(shift(month, 1))} aria-label="Later month">
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          {month !== now.slice(0, 7) && (
            <Button size="sm" onClick={() => go(now.slice(0, 7))}>
              This month
            </Button>
          )}
        </div>
      </div>
      <p role="status" className="text-sm text-muted">
        {written.length ? `${w.piece.count(written.length)}, ${number.format(written.reduce((n, p) => n + countWords(p.body), 0))} words` : `No ${w.piece.many} this month.`}
        {left > 0 && ` · ${w.task.count(left)}`}
      </p>
      <table className="w-full table-fixed border-collapse text-sm">
        <caption className="sr-only">{`${w.piece.Many} in ${name}`}</caption>
        <thead>
          <tr>
            {WEEKDAYS.map((d) => (
              <th key={d} scope="col" className="pb-1 text-left text-xs font-medium text-muted">
                <abbr title={d} className="no-underline">
                  {d.slice(0, 3)}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((day, j) =>
                day ? (
                  <td key={day} className={cn("h-20 border border-rule p-1.5 align-top", day === now && "bg-accent-soft")}>
                    <span className={cn("text-xs", day === now ? "font-semibold" : "text-muted")}>
                      {Number(day.slice(8))}
                      {day === now && <span className="sr-only"> (today)</span>}
                    </span>
                    <ul className="grid gap-0.5">
                      {(entries.get(day) ?? []).map((p) => (
                        <li key={p.id} className="truncate">
                          <Link to={`/novels/${novelId}/scene/${p.id}`} className="text-accent underline-offset-2 hover:underline" title={p.title}>
                            {p.title}
                          </Link>{" "}
                          <span className="text-xs text-muted">{number.format(countWords(p.body))}</span>
                        </li>
                      ))}
                    </ul>
                    <DayToDos novelId={novelId} noun={w.task.one} toDos={toDos.get(day) ?? []} today={now} count={w.task.count} narrow={narrow} open={listed === day} listId={listId} onToggle={(b) => toggle(day, b)} />
                    {day === now && !entries.has(day) && (
                      <Link to={`/novels/${novelId}/today`} className="text-xs text-accent underline-offset-2 hover:underline">
                        Write today's {w.piece.one}
                      </Link>
                    )}
                  </td>
                ) : (
                  <td key={`blank-${i}-${j}`} className="h-20 border border-rule bg-paper" aria-hidden />
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {listed && <DayList key={listed} id={listId} novelId={novelId} heading={`${w.task.Many}: ${dayName(listed)}`} noun={w.task.one} toDos={toDos.get(listed)!} today={now} focus={!!opener.current} onClose={close} />}
    </div>
  );
}

/** A day's to-dos in its cell: up to three by name where there's room, and the rest, or on a phone all, as a count that lists them. */
function DayToDos({ novelId, noun, toDos, today, count, narrow, open, listId, onToggle }: { novelId: string; noun: string; toDos: DayToDo[]; today: Day; count: (n: number) => string; narrow: boolean; open: boolean; listId: string; onToggle: (button: HTMLButtonElement) => void }) {
  if (!toDos.length) return null;
  const shown = narrow ? [] : toDos.slice(0, toDos.length > SHOWN ? SHOWN - 1 : SHOWN);
  const rest = toDos.length - shown.length;
  const { day } = toDos[0]!;
  // On a phone, how many are left; with none, how many were ticked.
  const left = toDos.filter((t) => !t.ticked).length;
  return (
    <>
      {shown.length > 0 && (
        <ul className="mt-0.5 grid gap-0.5">
          {shown.map((t) => (
            <li key={t.task.id} className="flex min-w-0 items-center gap-1">
              <ToDo novelId={novelId} toDo={t} today={today} noun={noun} className="truncate text-xs" box="size-3.5" />
            </li>
          ))}
        </ul>
      )}
      {rest > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`${narrow ? (left ? count(left) : `${rest} ticked`) : `${rest} more ${noun}${rest === 1 ? "" : "s"}`} on ${dayName(day)}`}
          onClick={(e) => onToggle(e.currentTarget)}
          className={cn("inline-flex cursor-pointer items-center gap-1 rounded text-xs hover:bg-panel", narrow ? "h-11 w-full justify-center" : "mt-0.5 px-1 py-0.5 text-muted", narrow && !left && "text-muted", open && "bg-accent-soft text-accent")}
        >
          {narrow && (left ? <Square className="size-3.5" aria-hidden /> : <SquareCheck className="size-3.5" aria-hidden />)}
          {narrow ? left || rest : `${rest} more`}
        </button>
      )}
    </>
  );
}

/** A day's to-dos under the calendar, each with its box and its time. */
function DayList({ id, novelId, heading, noun, toDos, today, focus, onClose }: { id: string; novelId: string; heading: string; noun: string; toDos: DayToDo[]; today: Day; focus: boolean; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) title.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="grid gap-2" onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.preventDefault(), onClose())}>
      <div className="flex items-center justify-between gap-2">
        <h2 ref={title} id={`${id}-heading`} tabIndex={-1} className="font-semibold outline-none">
          {heading}
        </h2>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close the day's list" className="max-md:h-11 max-md:w-11">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <ul className="grid divide-y divide-rule rounded-lg border border-rule bg-raised">
        {toDos.map((t) => {
          const time = timeOf(t.task, t.day, deviceZone());
          return (
            <li key={t.task.id} className="flex min-h-11 items-center gap-3 px-4 py-2">
              <ToDo novelId={novelId} toDo={t} today={today} noun={noun} className="font-medium" />
              {time && <span className="ml-auto text-sm text-muted tabular-nums">{time.label}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Its box, for its day, and its title, to its page. */
function ToDo({ novelId, toDo: { task, day, ticked, overdue }, today, noun, className, box }: { novelId: string; toDo: DayToDo; today: Day; noun: string; className: string; box?: string }) {
  return (
    <>
      <TickBox novelId={novelId} task={task} day={day} ticked={ticked} today={today} noun={noun} {...(box ? { className: box } : {})} />
      <Link to={`/novels/${novelId}/tasks/${task.id}`} title={taskTitle(task)} className={cn("min-w-0 underline-offset-2 hover:underline", className, ticked ? "text-muted line-through" : overdue && "text-warn")}>
        {taskTitle(task)}
        {overdue && <span className="sr-only"> (overdue)</span>}
      </Link>
    </>
  );
}
