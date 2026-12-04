import type { AgendaItem, ShelfDue, ShelfItem, TaskList } from "@writer/client";
import { dayNumber, firstWords, formatRule, formatTime, toInstant, wallOf, type Day, type Task, type Vocabulary } from "@writer/core";

/*
 * The Tasks page's lists (D26, #307), worked out from what the engine answers for the device's
 * `today`: Now, Next (the next seven days, by day) and Any time. Pure, so they're tested on fixed days.
 */

/** A task in a list: one occurrence of it (Now and Next), or the task itself (Any time). */
export interface Row {
  task: Task;
  /** Its occurrence (or a one-off's due day) in Now and Next; none in Any time. */
  item?: AgendaItem;
  key: string;
  /** Its time of day as the list shows it: "07:30", or "19:00 New York (01:00 here)" for a task fixed to another zone. */
  time?: string;
  /** Where its time falls on the device's clock, in minutes after its occurrence's midnight: Now orders by it. */
  minutes?: number;
}

export interface Lists {
  now: Row[];
  /** By day, the earliest first. */
  next: { day: Day; rows: Row[] }[];
  anyTime: Row[];
}

/** What a task is called in a list: its title, or its first words, as a note's. */
export const taskTitle = (task: Pick<Task, "title" | "body">, untitled = "Untitled") => task.title?.trim() || firstWords(task.body) || untitled;

/** A zone's place, as its city: "America/New_York" is "New York", "UTC" stays itself. */
export const placeOf = (zone: string) => (zone.split("/").at(-1) ?? zone).replace(/_/g, " ");

/**
 * When a task's occurrence on `day` is, on the clock it's read by. A task with no zone is at its time
 * wherever the device is ("07:30"). A task fixed to a zone shows its time there and the device's
 * own: "19:00 New York (01:00 here)", with the day when it's another one here.
 */
export function timeOf(task: Pick<Task, "at" | "zone">, day: Day, deviceZone: string): { label: string; minutes: number } | undefined {
  if (task.at === undefined) return undefined;
  const at = formatTime(task.at);
  if (!task.zone) return { label: at, minutes: task.at };
  const instant = toInstant(`${day}T${at}`, task.zone);
  const here = wallOf(instant, deviceZone);
  const minutes = (dayNumber(here.slice(0, 10)) - dayNumber(day)) * 1440 + Number(here.slice(11, 13)) * 60 + Number(here.slice(14, 16));
  const place = placeOf(task.zone);
  if (here === `${day}T${at}`) return { label: `${at} ${place}`, minutes };
  const shift = here.slice(0, 10) === day ? "" : here.slice(0, 10) > day ? ", the next day" : ", the day before";
  return { label: `${at} ${place} (${here.slice(11)} here${shift})`, minutes };
}

/** Now, Next and Any time on the device: Now ordered by time of day, those without one after. */
export function listsOf(list: Pick<TaskList, "tasks" | "agenda">, deviceZone: string): Lists {
  const byId = new Map(list.tasks.map((t) => [t.id, t]));
  const row = (item: AgendaItem): Row[] => {
    const task = byId.get(item.task);
    if (!task) return [];
    const time = timeOf(task, item.day, deviceZone);
    return [{ task, item, key: `${item.task}:${item.day}`, ...(time ? { time: time.label, minutes: time.minutes } : {}) }];
  };
  const byTime = (a: Row, b: Row) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity) || a.item!.day.localeCompare(b.item!.day);
  const now = list.agenda.now.flatMap(row).sort(byTime);
  const next: Lists["next"] = [];
  for (const r of list.agenda.next.flatMap(row)) {
    const day = r.item!.day;
    const group = next.at(-1)?.day === day ? next.at(-1)! : (next[next.length] = { day, rows: [] });
    group.rows.push(r);
  }
  for (const g of next) g.rows.sort(byTime);
  const anyTime = list.agenda.anyTime.flatMap((id) => {
    const task = byId.get(id);
    return task ? [{ task, key: id }] : [];
  });
  return { now, next, anyTime };
}

const longDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const utc = (day: Day) => Date.parse(`${day}T00:00:00Z`);

/** A day as a heading in Next: "Tomorrow", else "Friday 5 December". */
export function dayHeading(day: Day, today: Day): string {
  return dayNumber(day) === dayNumber(today) + 1 ? "Tomorrow" : longDay.format(utc(day));
}

/** A day beside a task: "today", "yesterday", "tomorrow", else "Fri 5 Dec". */
export function dayWords(day: Day, today: Day): string {
  const d = dayNumber(day) - dayNumber(today);
  return d === 0 ? "today" : d === -1 ? "yesterday" : d === 1 ? "tomorrow" : shortDay.format(utc(day));
}

/** What's to know of an occurrence in a list: overdue since when, the occurrences missed, skipped. */
export function itemDetails(item: AgendaItem | undefined, today: Day): string[] {
  return [...(item?.overdue ? [`Overdue: due ${dayWords(item.day, today)}`] : []), ...(item?.missed ? [`${item.missed} missed`] : []), ...(item?.skipped ? ["Skipped"] : [])];
}

/** What a row says under its title: overdue since when, the occurrences missed, how it repeats. */
export function rowDetails(r: Row, today: Day): string[] {
  return [...itemDetails(r.item, today), ...(r.task.repeat ? [`Repeats ${formatRule(r.task.repeat)}`] : [])];
}

/*
 * The shelf (D26, #308): each book's count for now on its card, and the Today row, from what the
 * engine answers across the library for the device's `today`.
 */

/** A book's count on its card, in its kind's words: "2 to do today", "1 task now"; none when nothing's left to tick. */
export function dueCount(due: Pick<ShelfDue, "now"> | undefined, w: Pick<Vocabulary, "task" | "now">): string | undefined {
  const open = due?.now.filter((i) => !i.ticked).length ?? 0;
  return open ? `${w.task.count(open)} ${w.now.charAt(0).toLowerCase()}${w.now.slice(1)}` : undefined;
}

/** A book's tasks due now on the shelf, with their times on the device's clock: those with one first, by it. */
export function shelfRows(due: Pick<ShelfDue, "now">, deviceZone: string): { item: ShelfItem; time?: string }[] {
  return due.now
    .map((item) => ({ item, at: timeOf(item, item.day, deviceZone) }))
    .sort((a, b) => (a.at?.minutes ?? Infinity) - (b.at?.minutes ?? Infinity) || a.item.day.localeCompare(b.item.day) || a.item.title.localeCompare(b.item.title))
    .map(({ item, at }) => ({ item, ...(at ? { time: at.label } : {}) }));
}
