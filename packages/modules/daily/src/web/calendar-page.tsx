import { countWords, vocabulary, type Book, type Word } from "@writer/core";
import { entryWords, eventTypes } from "@writer/module-story-time/core";
import { ArrowRight, CalendarCheck, ChevronLeft, ChevronRight, Plus, Square, SquareCheck, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useNarrow } from "@writer/web/narrow.ts";
import { useNotice } from "@writer/web/novel/notice.tsx";
import { readableDuration } from "@writer/web/novel/scene-details.tsx";
import { taskTitle, timeOf } from "@writer/web/tasks/lists.ts";
import { TickBox } from "@writer/web/tasks/tick.tsx";
import { deviceZone, useToday } from "@writer/web/tasks/use-tasks.ts";
import { Button } from "@writer/web/ui/button.tsx";
import { cn } from "@writer/web/ui/cn.ts";
import { markFocus, type FocusMark } from "@writer/web/ui/focus.ts";
import { PAGE } from "@writer/web/ui/page.ts";
import { useViewParams } from "@writer/web/ui/view-params.ts";
import { entriesIn, isDay, type Day } from "../core/index.ts";
import { AddEvent } from "./add-event.tsx";
import { eventsIn, type DayEvent } from "./events.ts";
import { toDosIn, type DayToDo } from "./to-dos.ts";
import { UndatedEvents } from "./undated-events.tsx";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const number = new Intl.NumberFormat();
/** The most events, and the most to-dos, a day shows by name on a wide screen: with more, the rest are in the day's list. */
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
 * their boxes, where there's room, and on a phone as a count. So are its events (#535), on every day
 * each covers; one known only to be in the month is in a line above. A press on "2 more", or on any
 * day on a phone, lists the day's under the calendar. An event is added by a day's +, on a phone from
 * the day's list, or from the palette (?add=today). Earlier and later months by their buttons; the
 * month and the day shown are in the address (?month=2026-10&day=2026-10-16). Events with no day are
 * counted above, and given one there (`undated-events.tsx`).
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
  const events = eventsIn(novel, month);
  // An event in this book's word for one: its first type's, where the writer has made others.
  const types = eventTypes(novel);
  const event = types.length ? entryWords(novel, types[0]!) : undefined;
  // The day whose events and to-dos are listed under the calendar.
  const asked = params.get("day");
  const listed = isDay(asked) && asked.startsWith(`${month}-`) ? asked : undefined;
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
  const title = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();
  const show = useNotice((n) => n.show);
  // The day an event is being added to: one pressed, or today, asked for from the palette.
  const [pressed, setPressed] = useState<{ day: Day; from: FocusMark }>();
  const adding = event && (pressed?.day ?? (params.get("add") ? now : undefined));
  const addOn = (day: Day) => setPressed({ day, from: markFocus() });
  const stopAdding = (changes: Record<string, string | undefined> = {}) => {
    setPressed(undefined);
    setParams({ add: undefined, ...changes });
  };
  const said = ({ id, name, day }: { id: string; name: string; day: Day }, action: { label: string; run: () => void } = { label: "Open", run: () => void navigate(`/novels/${novelId}/bible/${id}`) }) =>
    show({ message: `“${name}” is on the calendar, on ${dayName(day)}${day.slice(0, 4) === now.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}.`, action });
  const added = ({ id, name, day }: { id: string; name: string; day: Day }) => {
    // Put in another month, it's that month that's shown.
    const to = day.slice(0, 7);
    stopAdding(to === month ? {} : { month: to === now.slice(0, 7) ? undefined : to, day: undefined });
    said({ id, name, day });
  };
  // One that had no day: the writer stays where they are, with the rest to go through, and can go to its month.
  const dated = (e: { id: string; name: string; day: Day }) => said(e, e.day.slice(0, 7) === month ? undefined : { label: "Show", run: () => go(e.day.slice(0, 7)) });

  return (
    <div className={cn(PAGE, "grid content-start gap-4")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 ref={title} tabIndex={-1} className="text-xl font-semibold outline-none">
          Calendar
        </h1>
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
        {event && events.count > 0 && ` · ${event.count(events.count)}`}
        {left > 0 && ` · ${w.task.count(left)}`}
      </p>
      {event && <UndatedEvents novelId={novelId} novel={novel} event={event} onDated={dated} onLast={() => title.current?.focus()} />}
      {events.sometime.length > 0 && (
        <p className="text-sm">
          <span className="text-muted">Some time in {name.split(" ")[0]}: </span>
          {events.sometime.map((e, i) => (
            <span key={e.id}>
              {i > 0 && ", "}
              <Link to={`/novels/${novelId}/bible/${e.id}`} className="text-accent underline-offset-2 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center">
                {e.name}
              </Link>
            </span>
          ))}
        </p>
      )}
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
                  <td key={day} className={cn("h-20 border border-rule align-top", narrow ? "p-0.5" : "p-1.5", day === now && "bg-accent-soft")}>
                    {narrow ? (
                      <DayButton day={day} today={day === now} events={events.days.get(day) ?? []} toDos={toDos.get(day) ?? []} event={event} count={w.task.count} open={listed === day} listId={listId} onToggle={(b) => toggle(day, b)} />
                    ) : (
                      <div className="flex items-center justify-between gap-1">
                        <span className={cn("text-xs", day === now ? "font-semibold" : "text-muted")}>
                          {Number(day.slice(8))}
                          {day === now && <span className="sr-only"> (today)</span>}
                        </span>
                        {event && (
                          <button
                            type="button"
                            aria-label={`Add ${event.a} on ${dayName(day)}`}
                            title={`Add ${event.a}`}
                            onClick={() => addOn(day)}
                            className="-my-0.5 -mr-0.5 inline-flex size-6 cursor-pointer items-center justify-center rounded text-muted hover:bg-panel hover:text-ink pointer-coarse:size-11"
                          >
                            <Plus className="size-3.5" aria-hidden />
                          </button>
                        )}
                      </div>
                    )}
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
                    {!narrow && event && <DayEvents novelId={novelId} event={event} events={events.days.get(day) ?? []} open={listed === day} listId={listId} onToggle={(b) => toggle(day, b)} />}
                    {!narrow && <DayToDos novelId={novelId} noun={w.task.one} toDos={toDos.get(day) ?? []} today={now} open={listed === day} listId={listId} onToggle={(b) => toggle(day, b)} />}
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
      {listed && (
        <DayList
          key={listed}
          id={listId}
          novelId={novelId}
          heading={dayName(listed)}
          event={event}
          events={events.days.get(listed) ?? []}
          task={w.task}
          toDos={toDos.get(listed) ?? []}
          today={now}
          focus={!!opener.current}
          onAdd={() => addOn(listed)}
          onClose={close}
        />
      )}
      {adding && <AddEvent novelId={novelId} novel={novel} day={adding} returnTo={pressed?.from} onAdded={added} onClose={() => stopAdding()} />}
    </div>
  );
}

/** On a phone, a day's number and how many events and to-dos it has: a press lists them, and is where one's added. */
function DayButton({ day, today, events, toDos, event, count, open, listId, onToggle }: { day: Day; today: boolean; events: DayEvent[]; toDos: DayToDo[]; event: Word | undefined; count: (n: number) => string; open: boolean; listId: string; onToggle: (button: HTMLButtonElement) => void }) {
  // How many are left; with none, how many were ticked.
  const left = toDos.filter((t) => !t.ticked).length;
  const has = [...(event && events.length ? [event.count(events.length)] : []), ...(toDos.length ? [left ? count(left) : `${toDos.length} ticked`] : [])].join(", ");
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-label={`${has ? `${has} on ` : ""}${dayName(day)}${today ? " (today)" : ""}`}
      onClick={(e) => onToggle(e.currentTarget)}
      className={cn("grid min-h-11 w-full cursor-pointer content-start justify-items-start gap-0.5 rounded px-1 py-0.5 text-xs hover:bg-panel", open && "bg-accent-soft text-accent")}
    >
      <span className={cn(today ? "font-semibold" : !open && "text-muted")}>{Number(day.slice(8))}</span>
      {has && (
        <span className="flex flex-wrap items-center gap-x-1.5">
          {events.length > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <CalendarCheck className="size-3" aria-hidden />
              {events.length}
            </span>
          )}
          {toDos.length > 0 && (
            <span className={cn("inline-flex items-center gap-0.5", !left && !open && "text-muted")}>
              {left ? <Square className="size-3" aria-hidden /> : <SquareCheck className="size-3" aria-hidden />}
              {left || toDos.length}
            </span>
          )}
        </span>
      )}
    </button>
  );
}

/** A day's first few of something in its cell, and the rest as a count that lists the day's. */
const firstOf = <T,>(all: T[]): T[] => all.slice(0, all.length > SHOWN ? SHOWN - 1 : SHOWN);

function MoreButton({ label, open, listId, onToggle, children }: { label: string; open: boolean; listId: string; onToggle: (button: HTMLButtonElement) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-label={label}
      onClick={(e) => onToggle(e.currentTarget)}
      className={cn("mt-0.5 inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-xs hover:bg-panel", open ? "bg-accent-soft text-accent" : "text-muted")}
    >
      {children}
    </button>
  );
}

/** A day's events in its cell: up to three by name, and the rest as a count that lists them. */
function DayEvents({ novelId, event, events, open, listId, onToggle }: { novelId: string; event: Word; events: DayEvent[]; open: boolean; listId: string; onToggle: (button: HTMLButtonElement) => void }) {
  if (!events.length) return null;
  const shown = firstOf(events);
  const rest = events.length - shown.length;
  const more = `${rest} more ${rest === 1 ? event.one : event.many}`;
  return (
    <>
      <ul className="mt-0.5 grid gap-0.5">
        {shown.map((e) => (
          <li key={e.entry.id} className="flex min-w-0 items-center gap-1 border-l-2 border-accent pl-1 text-xs">
            <EventLink novelId={novelId} on={e} className="truncate" />
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <MoreButton label={`${more} on ${dayName(events[0]!.day)}`} open={open} listId={listId} onToggle={onToggle}>
          {more}
        </MoreButton>
      )}
    </>
  );
}

/** A day's to-dos in its cell: up to three by name, and the rest as a count that lists them. */
function DayToDos({ novelId, noun, toDos, today, open, listId, onToggle }: { novelId: string; noun: string; toDos: DayToDo[]; today: Day; open: boolean; listId: string; onToggle: (button: HTMLButtonElement) => void }) {
  if (!toDos.length) return null;
  const shown = firstOf(toDos);
  const rest = toDos.length - shown.length;
  return (
    <>
      <ul className="mt-0.5 grid gap-0.5">
        {shown.map((t) => (
          <li key={t.task.id} className="flex min-w-0 items-center gap-1">
            <ToDo novelId={novelId} toDo={t} today={today} noun={noun} className="truncate text-xs" box="size-3.5" />
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <MoreButton label={`${rest} more ${noun}${rest === 1 ? "" : "s"} on ${dayName(toDos[0]!.day)}`} open={open} listId={listId} onToggle={onToggle}>
          {rest} more
        </MoreButton>
      )}
    </>
  );
}

/** A day's events and to-dos under the calendar: each event with its time and how long, each to-do with its box and its time; and a way to add an event. */
function DayList({
  id,
  novelId,
  heading,
  event,
  events,
  task,
  toDos,
  today,
  focus,
  onAdd,
  onClose,
}: {
  id: string;
  novelId: string;
  heading: string;
  event: Word | undefined;
  events: DayEvent[];
  task: Word;
  toDos: DayToDo[];
  today: Day;
  focus: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) title.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = "grid divide-y divide-rule rounded-lg border border-rule bg-raised";
  const row = "flex min-h-11 items-center gap-3 px-4 py-2";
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
      {event && events.length > 0 && (
        <>
          <h3 className="text-sm text-muted">{event.Many}</h3>
          <ul aria-label={event.Many} className={rows}>
            {events.map((e) => (
              <li key={e.entry.id} className={row}>
                <EventLink novelId={novelId} on={e} className="font-medium" plain />
                <span className="ml-auto text-right text-sm text-muted tabular-nums">{eventTime(e)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {toDos.length > 0 && (
        <>
          <h3 className="text-sm text-muted">{task.Many}</h3>
          <ul aria-label={task.Many} className={rows}>
            {toDos.map((t) => {
              const time = timeOf(t.task, t.day, deviceZone());
              return (
                <li key={t.task.id} className={row}>
                  <ToDo novelId={novelId} toDo={t} today={today} noun={task.one} className="font-medium" />
                  {time && <span className="ml-auto text-sm text-muted tabular-nums">{time.label}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {!events.length && !toDos.length && <p className="text-sm text-muted">Nothing planned.</p>}
      {event && (
        <Button onClick={onAdd} className="justify-self-start gap-1.5 max-md:h-11">
          <Plus className="size-4" aria-hidden />
          Add {event.a}
        </Button>
      )}
    </section>
  );
}

/** When an event is, in its day's list: "18:30 · 2 h", or the days one of several runs over. */
function eventTime({ entry, first, last, time }: DayEvent): string {
  const short = (day: Day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  if (first !== last) return `${short(first)}${time ? `, ${time}` : ""} to ${short(last)}`;
  return [time, entry.duration && readableDuration(entry.duration)].filter(Boolean).join(" · ");
}

/** An event's name, to its page, after the time it starts, or on a later day an arrow: it's still going on. `plain`: the name alone. */
function EventLink({ novelId, on: { entry, day, first, time }, className, plain }: { novelId: string; on: DayEvent; className: string; plain?: boolean }) {
  const later = first < day;
  return (
    <>
      {later && <ArrowRight className="size-3 shrink-0 text-muted" aria-hidden />}
      {!plain && !later && time && <span className="shrink-0 text-muted tabular-nums">{time}</span>}
      <Link to={`/novels/${novelId}/bible/${entry.id}`} title={entry.name} className={cn("min-w-0 underline-offset-2 hover:underline", className)}>
        {entry.name}
        {later && <span className="sr-only"> (continues)</span>}
      </Link>
    </>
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
