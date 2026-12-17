import { parse } from "yaml";
import { editFrontMatter } from "./edit.ts";
import type { BookKind } from "./kinds.ts";
import type { Book, Task, TaskStatus, TaskTick } from "./model.ts";
import { parseMarkdown } from "./parse.ts";
import { dayNumber, dayOf, parseRule, weekdayIndex, type Day, type Rule } from "./recurrence.ts";
import { parseAt, parseRemind, type Remind, type Timed } from "./reminders.ts";
import { checkSchema } from "./schemas.ts";
import type { Diagnostic } from "./types.ts";

/*
 * Tasks (D26, #305): work kept in the book. A task is one Markdown file in tasks/, as a note is in
 * notes/: front matter, then what the task is about, in prose that may mention entries. The app changes
 * a field the way editFrontMatter changes any front matter (only that field's bytes), and never
 * rewrites a task as its occurrences pass.
 *
 * Ticking an occurrence of a repeating task appends one line to tasks/_done.yaml, which the book's
 * .gitattributes marks merge=union, as D19's judgement files are: two devices ticking different days
 * merge without a conflict, and the task's own file isn't touched.
 */

export const TASKS_FOLDER = "tasks";
export const DONE_FILE = "tasks/_done.yaml";
/** What the log says about itself on its first line, for whoever reads it without the app. */
export const DONE_HEADER = "# Occurrences of repeating tasks, ticked. One per line; kept by Writer.\n";
/** The line a book's .gitattributes needs so two devices' ticks merge line by line. */
export const DONE_UNION_LINE = `${DONE_FILE} merge=union`;
export const TASK_STATUSES = ["open", "done", "dropped"] as const;

const TASK_ID = /^task_[0-9a-hjkmnp-tv-z]{6}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `v` is a day of the calendar, YYYY-MM-DD. */
export function isDay(v: unknown): v is Day {
  if (typeof v !== "string" || !DATE.test(v)) return false;
  try {
    dayNumber(v);
    return true;
  } catch {
    return false;
  }
}

/**
 * A task's file read: its fields, and what's wrong with it. The schema reports a value of the wrong
 * type; the rest is reported here as E_SCHEMA (a day not on the calendar, a rule, a time or a
 * reminder Writer can't read, a repeat or a time without its due day, a "before" reminder without a
 * time), and the field is left out, so the task still loads. Undefined when the file can't be read
 * at all, or has no ID.
 */
export function readTask(text: string, file: string, kind?: BookKind): { task?: Task; diagnostics: Diagnostic[] } {
  const md = parseMarkdown(text, file);
  if (md.diagnostics.length) return { diagnostics: md.diagnostics };
  const diagnostics = checkSchema("task", md.data, file, kind);
  const d = isObject(md.data) ? md.data : {};
  if (typeof d["id"] !== "string") return { diagnostics };
  const problem = (pointer: string, message: string) => diagnostics.push({ severity: "error", code: "E_SCHEMA", file, pointer, message });

  // Days: one the schema let through (YYYY-MM-DD) but the calendar hasn't, such as 2026-02-30.
  const day = (key: "due" | "until" | "done"): Day | undefined => {
    const v = d[key];
    if (typeof v === "string" && DATE.test(v) && !isDay(v)) problem(`/${key}`, `${key} is ${v}, which isn't a day of the calendar`);
    return isDay(v) ? v : undefined;
  };
  const due = day("due"), until = day("until"), done = day("done");

  let repeat: Rule | undefined;
  if (typeof d["repeat"] === "string") {
    repeat = parseRule(d["repeat"]);
    if (!repeat) problem("/repeat", `repeat is “${d["repeat"]}”, which isn't a rule Writer reads (daily, every 3 days, weekly, on mon, thu, every 2 weeks on fri, monthly, every 3 months)`);
    else if (due === undefined) {
      problem("/repeat", "A repeating task needs its due day: the day its series starts");
      repeat = undefined;
    }
  }

  let at: Task["at"];
  let zone: string | undefined;
  if (typeof d["at"] === "string") {
    const read = parseAt(d["at"]);
    if (!read) problem("/at", `at is “${d["at"]}”, which isn't a time of day (HH:MM), with a time zone after it if the task is fixed to another place (“15:00 America/New_York”)`);
    else if (due === undefined) problem("/at", "A task's time needs its due day");
    else {
      at = read.time;
      zone = read.zone;
    }
  }

  let remind: Remind[] | undefined;
  const written = typeof d["remind"] === "string" ? [d["remind"]] : Array.isArray(d["remind"]) ? d["remind"] : [];
  if (written.length) {
    const many = Array.isArray(d["remind"]);
    const read: Remind[] = [];
    written.forEach((r: unknown, i) => {
      if (typeof r !== "string") return;
      const pointer = many ? `/remind/${i}` : "/remind";
      const one = parseRemind(r);
      if (!one) problem(pointer, `“${r}” isn't a reminder Writer reads (at the time, 30 min before, on the day at 08:00, the day before at 18:00)`);
      else if ("before" in one && at === undefined) problem(pointer, `“${r}” counts from the task's time, and the task has none (at)`);
      else read.push(one);
    });
    if (due === undefined) problem("/remind", "A reminder needs the task's due day");
    else if (read.length) remind = read;
  }

  const status = TASK_STATUSES.find((s) => s === d["status"]) ?? "open";
  const str = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : undefined);
  const title = str("title"), kindKey = str("kind"), piece = str("piece"), quote = str("quote"), created = str("created");
  const task: Task = {
    id: d["id"],
    status: status as TaskStatus,
    ...(title !== undefined ? { title } : {}),
    ...(due !== undefined ? { due } : {}),
    ...(repeat ? { repeat } : {}),
    ...(until !== undefined ? { until } : {}),
    ...(at !== undefined ? { at } : {}),
    ...(zone !== undefined ? { zone } : {}),
    ...(remind ? { remind } : {}),
    ...(done !== undefined ? { done } : {}),
    ...(kindKey !== undefined ? { kind: kindKey } : {}),
    ...(piece !== undefined ? { piece } : {}),
    ...(quote !== undefined ? { quote } : {}),
    entries: Array.isArray(d["entries"]) ? d["entries"].filter((x): x is string => typeof x === "string") : [],
    ...(created !== undefined ? { created } : {}),
    body: md.body,
    bodyLine: md.bodyLine,
    file,
  };
  return { task, diagnostics };
}

/** What a task's reminders need of it (`upcoming`'s), or undefined for a task with no due day. */
export function timedOf(task: Task): Timed | undefined {
  if (task.due === undefined) return undefined;
  return {
    status: task.status,
    due: task.due,
    ...(task.repeat ? { repeat: task.repeat } : {}),
    ...(task.until !== undefined ? { until: task.until } : {}),
    ...(task.at !== undefined ? { at: task.at } : {}),
    ...(task.zone !== undefined ? { zone: task.zone } : {}),
    remind: task.remind ?? [],
  };
}

/** Tick a one-off task done on `day`, or open it again (undefined): two fields, every other byte kept. */
export function setDone(text: string, day: Day | undefined): string {
  return editFrontMatter(text, day === undefined ? [{ path: ["status"], value: "open" }, { path: ["done"], remove: true }] : [{ path: ["status"], value: "done" }, { path: ["done"], value: day }]);
}

/** The words for a weekday a quick add reads, by its index (0 for Monday). */
const WEEKDAY_WORDS: readonly (readonly string[])[] = [
  ["monday", "mon"],
  ["tuesday", "tue", "tues"],
  ["wednesday", "wed"],
  ["thursday", "thu", "thur", "thurs"],
  ["friday", "fri"],
  ["saturday", "sat"],
  ["sunday", "sun"],
];

/**
 * A quick add's title read for a due day at its end (#367): "Post the letters tomorrow" is "Post the
 * letters", due tomorrow. The words are today, tomorrow and a weekday (Monday or mon, any case), the
 * weekday's "on" taken too; a weekday is the next one after today, a week on when it's today's.
 * `today` is the device's date, passed in: nothing here reads a clock or a time zone. A title
 * without one at its end, or that is nothing else, comes back as it is, without a due day.
 */
export function dayWord(title: string, today: Day): { title: string; due?: Day; word?: string } {
  const m = /^(.*?\S)(?:\s+(on))?\s+(\S+?)[.!]?\s*$/iu.exec(title);
  if (!m) return { title };
  const [, before, on, said] = m as unknown as [string, string, string | undefined, string];
  const w = said.toLowerCase();
  const n = dayNumber(today);
  if (!on && (w === "today" || w === "tomorrow")) return { title: before, due: dayOf(w === "today" ? n : n + 1), word: said };
  const index = WEEKDAY_WORDS.findIndex((words) => words.includes(w));
  if (index < 0) return { title };
  const ahead = ((index - weekdayIndex(n) + 6) % 7) + 1;
  return { title: before, due: dayOf(n + ahead), word: on ? `${on} ${said}` : said };
}

/** One ticked occurrence: the task, and the occurrence's own day (never the day it was ticked, which depends on where the writer was). */
export interface Tick {
  task: string;
  on: Day;
  /** Skipped rather than done: still ticked, so it isn't counted as missed. */
  skipped?: boolean;
}

/** A tick as its line in the log. */
export const tickLine = (t: Tick) => `- { task: ${t.task}, on: ${t.on}${t.skipped ? ", skipped: true" : ""} }\n`;

/** The log with one more occurrence ticked: the line appended, every byte before it as it was. A new log starts with its header. */
export function appendTick(log: string, tick: Tick): string {
  const base = log === "" ? DONE_HEADER : log.endsWith("\n") ? log : `${log}\n`;
  return base + tickLine(tick);
}

/** The log without a tick (the writer unticked it): only its lines go, both if union kept two. */
export function removeTick(log: string, tick: Pick<Tick, "task" | "on">): string {
  return log
    .split(/(?<=\n)/)
    .filter((line) => {
      const t = readLine(line);
      return !(t && t.task === tick.task && t.on === tick.on);
    })
    .join("");
}

/** A line as tickLine writes it: read without a YAML parser, as nearly every line is (#308: a shelf of logs years long). */
const WRITTEN = /^- \{ task: (task_[0-9a-hjkmnp-tv-z]{6}), on: (\d{4}-\d{2}-\d{2})(, skipped: true)? \}$/;

function readLine(raw: string): Tick | undefined {
  const line = raw.trim();
  const written = WRITTEN.exec(line);
  if (written && isDay(written[2])) return { task: written[1]!, on: written[2], ...(written[3] ? { skipped: true } : {}) };
  if (!line.startsWith("- ")) return undefined;
  try {
    const v = parse(line.slice(2)) as unknown;
    if (!isObject(v)) return undefined;
    const { task, on, skipped } = v;
    if (typeof task !== "string" || !TASK_ID.test(task) || !isDay(on) || (skipped !== undefined && typeof skipped !== "boolean")) return undefined;
    return { task, on, ...(skipped === true ? { skipped: true } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * The ticks in a log, by task, in the order they're written. Read leniently, as the judgement files
 * are: a line that isn't a tick is skipped with a warning (W_TASK_TICK); the same occurrence twice
 * (both devices ticked it, and union kept both lines) counts once, as the first.
 */
export function readLog(text: string, file = DONE_FILE): { ticks: Record<string, TaskTick[]>; diagnostics: Diagnostic[] } {
  const ticks: Record<string, TaskTick[]> = {};
  const seen: Record<string, Set<Day>> = {};
  const diagnostics: Diagnostic[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const t = readLine(line);
    if (!t) {
      diagnostics.push({ severity: "warning", code: "W_TASK_TICK", file, line: i + 1, message: `Line ${i + 1} isn't a tick ({ task, on }): it's left out` });
      return;
    }
    const list = (ticks[t.task] ??= []);
    const days = (seen[t.task] ??= new Set());
    if (days.has(t.on)) return;
    days.add(t.on);
    list.push({ ...t, line: i + 1 });
  });
  return { ticks, diagnostics };
}

/** The occurrences of a task that are ticked, done or skipped. */
export function tickedDays(book: Pick<Book, "ticks">, task: string): Set<Day> {
  return new Set((Object.hasOwn(book.ticks, task) ? book.ticks[task]! : []).map((t) => t.on));
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
