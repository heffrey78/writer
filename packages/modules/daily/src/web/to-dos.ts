import { dayNumber, dayOf, occurrences, standing, type Day, type Task, type TaskTick } from "@writer/core";

/*
 * The calendar's to-dos (#479): which days of a month each is on. Pure, so it's tested on fixed days.
 */

/** A to-do on a day of the calendar. */
export interface DayToDo {
  task: Task;
  day: Day;
  ticked: boolean;
  /** Its day has passed and it's still to do. */
  overdue: boolean;
}

/**
 * The to-dos of a month ("2026-10"), by day, those with a time first, by it. A one-off is on its due
 * day, done or not. A repeating one is on the days it was ticked, the one to do now, and those to
 * come: the days it was missed aren't listed, as the To do page only counts them. One that's
 * cancelled isn't shown, and a series that's ended keeps its ticked days.
 */
export function toDosIn({ tasks, ticks }: { tasks: readonly Task[]; ticks: Readonly<Record<string, readonly TaskTick[]>> }, month: string, today: Day): Map<Day, DayToDo[]> {
  const first = `${month}-01`;
  // The month's last day: the day before the next month's first.
  const last = dayOf(dayNumber(`${dayOf(dayNumber(first) + 31).slice(0, 7)}-01`) - 1);
  const found: DayToDo[] = [];
  for (const task of tasks) {
    if (task.due === undefined || task.status === "dropped") continue;
    if (!task.repeat) {
      const ticked = task.status === "done";
      found.push({ task, day: task.due, ticked, overdue: !ticked && task.due < today });
      continue;
    }
    const written = Object.hasOwn(ticks, task.id) ? ticks[task.id]! : [];
    const ticked = new Set(written.map((t) => t.on));
    // A skipped day is neither done nor to do.
    const done = new Set(written.filter((t) => !t.skipped).map((t) => t.on));
    for (const day of done) found.push({ task, day, ticked: true, overdue: false });
    if (task.status !== "open") continue;
    const now = standing(task.repeat, task.due, today, ticked, task.until).now;
    if (now !== undefined && now < today) found.push({ task, day: now, ticked: false, overdue: true });
    const from = first > today ? first : today;
    if (from > last) continue;
    for (const day of occurrences(task.repeat, task.due, from, last, task.until)) if (!ticked.has(day)) found.push({ task, day, ticked: false, overdue: false });
  }
  const out = new Map<Day, DayToDo[]>();
  const at = (t: DayToDo) => t.task.at ?? Infinity;
  for (const t of found.filter((t) => t.day >= first && t.day <= last).sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)) || a.task.id.localeCompare(b.task.id))) out.set(t.day, [...(out.get(t.day) ?? []), t]);
  return out;
}
