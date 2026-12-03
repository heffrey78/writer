import { parse } from "yaml";
import { editFrontMatter, readFrontMatter } from "@writer/core";
import { dayNumber, parseRule, type Day, type Rule } from "./recurrence.ts";
import { parseAt, parseRemind, type Remind, type Time } from "./reminders.ts";

/*
 * Tasks spike: a task's file and the log of ticked occurrences. Throwaway, not shipped.
 *
 * A task is one Markdown file in tasks/, as a note is in notes/: front matter, then what the task is
 * about, in prose that may mention entries. The app changes a field the way editFrontMatter changes any
 * front matter (only that field's bytes), and never rewrites a task as its occurrences pass.
 *
 * Ticking an occurrence of a recurring task appends one line to tasks/_done.yaml, which the book's
 * .gitattributes marks merge=union, as D19's judgement files are: two devices ticking different days
 * merge without a conflict, and the task's own file isn't touched.
 */

export const TASKS_FOLDER = "tasks";
export const DONE_FILE = "tasks/_done.yaml";
export const DONE_HEADER = "# Occurrences of repeating tasks, ticked. One per line; kept by Writer.\n";
export const UNION_LINE = `${DONE_FILE} merge=union`;

export type TaskStatus = "open" | "done" | "dropped";

export interface Task {
  id: string;
  title?: string;
  status: TaskStatus;
  due?: Day;
  repeat?: Rule;
  /** As written, kept so the app can show it back exactly. */
  repeatText?: string;
  until?: Day;
  /** Its time of day, on the wall clock wherever the device is: "09:00". */
  at?: Time;
  /** The IANA zone `at` names, for a task fixed to another place; otherwise the device's own clock. */
  zone?: string;
  /** When to remind: one, or a list, in words ("30 min before", "the day before at 18:00"). */
  remind?: Remind[];
  /** The day a one-off task was done. A repeating task's occurrences are in the log instead. */
  done?: Day;
  /** What it's about: a piece, and optionally the passage's words in it. */
  piece?: string;
  quote?: string;
  kind?: string;
  created?: string;
  body: string;
}

const ID = /^task_[0-9a-hjkmnp-tv-z]{6}$/;
const isDay = (v: unknown): v is Day => {
  if (typeof v !== "string") return false;
  try {
    dayNumber(v);
    return true;
  } catch {
    return false;
  }
};

/** A task file read, or why it can't be. Dates are read as strings: YAML 1.2's core schema has no timestamps. */
export function readTask(text: string): Task | { error: string } {
  const data = readFrontMatter(text);
  if (!data) return { error: "No front matter" };
  if (typeof data.id !== "string" || !ID.test(data.id)) return { error: "A task needs a task_ ID" };
  const status = data.status ?? "open";
  if (status !== "open" && status !== "done" && status !== "dropped") return { error: `Unknown status ${String(status)}` };
  for (const key of ["due", "until", "done"] as const) if (data[key] !== undefined && !isDay(data[key])) return { error: `${key} isn't a day (YYYY-MM-DD)` };
  let repeat: Rule | undefined;
  if (data.repeat !== undefined) {
    if (typeof data.repeat !== "string" || !(repeat = parseRule(data.repeat))) return { error: `repeat isn't a rule Writer reads: ${String(data.repeat)}` };
    if (data.due === undefined) return { error: "A repeating task needs a due day: its first occurrence" };
  }
  let at: Time | undefined;
  let zone: string | undefined;
  if (data.at !== undefined) {
    const read = typeof data.at === "string" ? parseAt(data.at) : undefined;
    if (!read) return { error: `at isn't a time of day (HH:MM, and optionally a zone): ${String(data.at)}` };
    at = read.time;
    zone = read.zone;
  }
  let remind: Remind[] | undefined;
  if (data.remind !== undefined) {
    const written = Array.isArray(data.remind) ? data.remind : [data.remind];
    remind = [];
    for (const r of written) {
      const read = typeof r === "string" ? parseRemind(r) : undefined;
      if (!read) return { error: `remind isn't a reminder Writer reads: ${String(r)}` };
      if ("before" in read && at === undefined) return { error: `"${r}" needs the task's time (at)` };
      remind.push(read);
    }
    if (data.due === undefined) return { error: "A reminder needs a due day" };
  }
  const body = text.replace(/^﻿?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m, "");
  return {
    id: data.id,
    status,
    body,
    ...(typeof data.title === "string" ? { title: data.title } : {}),
    ...(isDay(data.due) ? { due: data.due } : {}),
    ...(repeat ? { repeat, repeatText: data.repeat as string } : {}),
    ...(isDay(data.until) ? { until: data.until } : {}),
    ...(isDay(data.done) ? { done: data.done } : {}),
    ...(at !== undefined ? { at } : {}),
    ...(zone !== undefined ? { zone } : {}),
    ...(remind ? { remind } : {}),
    ...(typeof data.piece === "string" ? { piece: data.piece } : {}),
    ...(typeof data.quote === "string" ? { quote: data.quote } : {}),
    ...(typeof data.kind === "string" ? { kind: data.kind } : {}),
    ...(typeof data.created === "string" ? { created: data.created } : {}),
  };
}

/** Tick a one-off task done on `day`, or open it again: two fields, every other byte kept. */
export function setDone(text: string, day: Day | undefined): string {
  return editFrontMatter(text, day === undefined ? [{ path: ["status"], value: "open" }, { path: ["done"], remove: true }] : [{ path: ["status"], value: "done" }, { path: ["done"], value: day }]);
}

/** One ticked occurrence: the task, and the occurrence's own day (never the day it was ticked, which depends on where the writer was). */
export interface Tick {
  task: string;
  on: Day;
  skipped?: boolean;
}

export const tickLine = (t: Tick) => `- { task: ${t.task}, on: ${t.on}${t.skipped ? ", skipped: true" : ""} }\n`;

/** The log with one more occurrence ticked: the line appended, every byte before it as it was. */
export function appendTick(log: string, tick: Tick): string {
  const base = log === "" ? DONE_HEADER : log.endsWith("\n") ? log : `${log}\n`;
  return base + tickLine(tick);
}

/** The log without a tick (the writer unticked it): only its line goes. */
export function removeTick(log: string, tick: Tick): string {
  return log
    .split(/(?<=\n)/)
    .filter((line) => {
      const t = readLine(line);
      return !(t && t.task === tick.task && t.on === tick.on);
    })
    .join("");
}

function readLine(raw: string): Tick | undefined {
  const line = raw.trim();
  if (!line.startsWith("- ")) return undefined;
  try {
    const v = parse(line.slice(2)) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const { task, on, skipped } = v as Record<string, unknown>;
    if (typeof task !== "string" || !ID.test(task) || !isDay(on)) return undefined;
    return { task, on, ...(skipped === true ? { skipped: true } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * The ticks in a log, by task. Lenient as the judgement files are: a line that isn't one is reported
 * and skipped; the same occurrence twice (both devices ticked it, and union kept both lines) counts once.
 */
export function readLog(text: string): { ticks: Map<string, Set<Day>>; bad: number[] } {
  const ticks = new Map<string, Set<Day>>();
  const bad: number[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const t = readLine(line);
    if (!t) bad.push(i + 1);
    else ticks.set(t.task, (ticks.get(t.task) ?? new Set()).add(t.on));
  });
  return { ticks, bad };
}
