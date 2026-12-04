import {
  appendTick,
  dayNumber,
  dayOf,
  DONE_FILE,
  DONE_UNION_LINE,
  editFrontMatter,
  editYaml,
  firstWords,
  formatAt,
  formatRemind,
  formatRule,
  formatTime,
  indexById,
  isDay,
  isZone,
  loadBook,
  localDateTime,
  MANIFEST,
  occurrences,
  occursOn,
  parseAt,
  parseRemind,
  parseRule,
  readLog,
  readManifest,
  readTask,
  RECORD_PREFIXES,
  removeTick,
  setDone,
  slugify,
  standing,
  TASK_STATUSES,
  TASKS_FOLDER,
  tickedDays,
  timedOf,
  toInstant,
  todayOf,
  uniqueFileName,
  uniqueId,
  upcoming,
  wallOf,
  type BookKind,
  type Noun,
  type Day,
  type Standing,
  type Task,
  type TaskStatus,
  type TaskTick,
  type Wall,
  type YamlEdit,
} from "@writer/core";
import { Scalar } from "yaml";
import { unionWrites, withProse } from "./bible.ts";
import { hashText } from "./files.ts";
import type { Library } from "./library.ts";
import { applyWrites, OperationError, transaction, type FileWrite, type OperationResult } from "./operations.ts";
import { bookSource, filesPort, host } from "./ports.ts";
import { readKind, type Workspaces } from "./workspace.ts";

/*
 * Tasks (D26, #306): the engine's store over a book's tasks/ folder, through the files port only.
 *
 * A change is written as a save is: atomically, refused when a file changed since it was read, and
 * left for the background committer, whose next commit carries it (and sync, to the writer's other
 * devices). A habit ticked every day isn't a commit of its own every day. A task's prose is saved by
 * the page's autosave as a note's is (PUT /files), so it survives a crash the same way.
 *
 * Ticking a one-off task changes its status and done lines only (core's setDone). Ticking an
 * occurrence of a repeating task appends one line to tasks/_done.yaml (made with its header if there's
 * none), and the first tick tells the book's .gitattributes to merge that file with git's union driver,
 * as D19's judgements do, so two devices ticking different days merge without a conflict.
 *
 * What's kept on this device only is in the config folder, never in a book: snoozes, and ticks made
 * from a notification's Done while the app was asleep (Android's receiver, #313), which the page writes
 * into their books through this store when it wakes.
 *
 * Tasks are format 3's: a gh-writer novel keeps its Issues, and is refused here (NEEDS_MIGRATION).
 */

/** A book's tasks as their files have them, with what a change is checked against. */
export interface BookTasks {
  tasks: Task[];
  /** Ticked occurrences of repeating tasks, by task ID. */
  ticks: Record<string, TaskTick[]>;
  /** Each task file's hash: the base for a change to it. */
  hashes: Record<string, string>;
  /** The log of ticks as it is, and its hash (null: there's none yet). */
  log: { text: string; hash: string | null };
}

/** A task's fields as a change gives them: null (or "", or an empty list) removes one. Times, rules and reminders are words. */
export interface TaskFields {
  title?: string | null;
  status?: TaskStatus;
  due?: Day | null;
  repeat?: string | null;
  until?: Day | null;
  at?: string | null;
  remind?: string | string[] | null;
  done?: Day | null;
  kind?: string | null;
  piece?: string | null;
  quote?: string | null;
  entries?: string[] | null;
  /** The prose. */
  body?: string;
}

/** What a change wrote: the files (none when nothing changed), and the file it's about with its hash now. */
export interface TaskChange {
  files: string[];
  file: string;
  hash: string;
}

/** The front matter's fields in the order a new task is written, as the format spec lists them. */
const FIELDS = ["title", "status", "due", "repeat", "until", "at", "remind", "done", "kind", "piece", "quote", "entries"] as const;

const decoder = new TextDecoder();

const notHere = () => new OperationError("NEEDS_MIGRATION", "Tasks are kept in books in the new format: move this book to it first.");

/** A task's title as a list shows it: its own, or its first words. */
export const taskTitle = (task: Pick<Task, "title" | "body">) => task.title ?? (firstWords(task.body) || "Untitled task");

/**
 * The tasks of the book at `root`, read from tasks/ and the log alone (not the whole book: the shelf
 * reads every book's), or undefined for a book that doesn't keep tasks (a gh-writer novel, format 1 or 2).
 */
export async function readTasks(root: string, kind?: BookKind): Promise<BookTasks | undefined> {
  const source = bookSource(root);
  if ((await readManifest(source))?.file !== MANIFEST) return undefined;
  const files = filesPort();
  const tasks: Task[] = [];
  const hashes: Record<string, string> = {};
  for (const entry of await source.list(TASKS_FOLDER)) {
    if (entry.dir || !entry.name.endsWith(".md")) continue;
    const file = `${TASKS_FOLDER}/${entry.name}`;
    const bytes = await files.read(files.join(root, TASKS_FOLDER, entry.name));
    if (bytes === undefined) continue;
    const { task } = readTask(decoder.decode(bytes), file, kind);
    if (!task) continue;
    tasks.push(task);
    hashes[file] = hashText(bytes);
  }
  const bytes = await files.read(files.join(root, DONE_FILE));
  const text = bytes === undefined ? "" : decoder.decode(bytes);
  return { tasks, ticks: readLog(text).ticks, hashes, log: { text, hash: bytes === undefined ? null : hashText(bytes) } };
}

/** One line of a list of what's due: a one-off task on its due day, or an occurrence of a repeating one. */
export interface AgendaItem {
  task: string;
  /** The one-off's due day, or the occurrence's (as a tick names it). */
  day: Day;
  /** A one-off due before today. */
  overdue?: true;
  /** A repeating task's occurrences missed before this one, up to MISSED_CAP. */
  missed?: number;
  /** Done (or skipped) already: shown struck through. */
  ticked?: true;
  skipped?: true;
}

/** What's due on `today` (the device's date), as the Tasks page and the shelf list it (#303). */
export interface Agenda {
  /** Due today or before and not done, occurrences now (with the count missed), and what was ticked today. */
  now: AgendaItem[];
  /** Due in the next `days` days, occurrences ticked early among them. */
  next: AgendaItem[];
  /** Open tasks with no due day, by ID. */
  anyTime: string[];
}

/**
 * Where each task stands on `today`. Nothing here is stored: it's worked out from the files and the
 * device's date each time (a done or dropped task isn't listed, except a one-off done today).
 */
export function agenda({ tasks, ticks }: Pick<BookTasks, "tasks" | "ticks">, today: Day, days = 7): Agenda {
  const now: AgendaItem[] = [];
  const next: AgendaItem[] = [];
  const anyTime: string[] = [];
  const last = dayOf(dayNumber(today) + days);
  for (const task of tasks) {
    if (task.repeat && task.due !== undefined) {
      if (task.status !== "open") continue;
      const done = new Map((Object.hasOwn(ticks, task.id) ? ticks[task.id]! : []).map((t) => [t.on, t]));
      const s = standing(task.repeat, task.due, today, new Set(done.keys()), task.until);
      if (s.now !== undefined) now.push({ task: task.id, day: s.now, ...(s.missed ? { missed: s.missed } : {}) });
      else if (done.has(today)) now.push({ task: task.id, day: today, ...tickedOf(done.get(today)!) });
      for (const day of occurrences(task.repeat, task.due, dayOf(dayNumber(today) + 1), last, task.until)) {
        next.push({ task: task.id, day, ...(done.has(day) ? tickedOf(done.get(day)!) : {}) });
      }
    } else if (task.status === "done") {
      if (task.done === today) now.push({ task: task.id, day: task.due ?? today, ticked: true });
    } else if (task.status === "open") {
      if (task.due === undefined) anyTime.push(task.id);
      else if (task.due <= today) now.push({ task: task.id, day: task.due, ...(task.due < today ? { overdue: true as const } : {}) });
      else if (task.due <= last) next.push({ task: task.id, day: task.due });
    }
  }
  const byDay = (a: AgendaItem, b: AgendaItem) => a.day.localeCompare(b.day) || a.task.localeCompare(b.task);
  return { now: now.sort(byDay), next: next.sort(byDay), anyTime };
}

const tickedOf = (t: TaskTick): Pick<AgendaItem, "ticked" | "skipped"> => ({ ticked: true, ...(t.skipped ? { skipped: true as const } : {}) });

/** Where a repeating task stands today (now, missed, next); undefined for a one-off. */
export function standingOf(task: Task, ticks: BookTasks["ticks"], today: Day): Standing | undefined {
  return task.repeat && task.due !== undefined ? standing(task.repeat, task.due, today, tickedDays({ ticks }, task.id), task.until) : undefined;
}

/**
 * A book's tasks, made, changed, ticked and unticked, each change one unit of writes left for the
 * background committer. `exclusive` holds other writes off while one runs; `saved` tells the committer
 * there's work to commit.
 */
export class TaskStore {
  readonly root: string;
  #exclusive: <T>(fn: () => Promise<T>) => Promise<T>;
  #saved: () => void;
  #kind: () => BookKind;
  #listeners = new Set<() => void>();

  constructor(root: string, { exclusive, saved, kind }: { exclusive: <T>(fn: () => Promise<T>) => Promise<T>; saved: () => void; kind: () => BookKind }) {
    this.root = root;
    this.#exclusive = exclusive;
    this.#saved = saved;
    this.#kind = kind;
  }

  /** Listen for the store's changes (the event stream's `tasks`). Returns a function that removes the listener. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  /** The book's tasks; NEEDS_MIGRATION in a gh-writer novel. */
  async list(): Promise<BookTasks> {
    const read = await readTasks(this.root, this.#kind());
    if (!read) throw notHere();
    return read;
  }

  /**
   * Make a task: tasks/<slug>.md from its title, or tasks/<id>.md without one (named from its title
   * once it has one), dated now. `wanted` is an ID the page picked: asked again for one already made
   * (a retry), the task comes back unchanged.
   */
  create(fields: TaskFields, wanted?: string): Promise<TaskChange & { id: string }> {
    return this.#run(async (book) => {
      if (wanted !== undefined) {
        const made = book.tasks.find((t) => t.id === wanted);
        if (made) return { files: [], file: made.file, hash: book.hashes[made.file]!, id: made.id };
        if (!new RegExp(`^${RECORD_PREFIXES.task}_[0-9a-hjkmnp-tv-z]{6}$`).test(wanted)) throw new OperationError("BAD_REQUEST", `“${wanted}” can't be a new task's ID.`);
      }
      const id = wanted ?? uniqueId(RECORD_PREFIXES.task, new Set(book.tasks.map((t) => t.id)));
      const title = typeof fields.title === "string" ? fields.title.trim() : "";
      const file = title ? await this.#fileFor(title) : `${TASKS_FOLDER}/${id}.md`;
      const content = newTaskText(id, fields, localDateTime(new Date()));
      await this.#check(content, file, "", fields);
      const files = await applyWrites(this.root, [{ path: file, content, base: null }]);
      return { files, file, hash: hashText(content), id };
    });
  }

  /** Change a task's fields or prose (`base`: its file's hash as read). A new title moves its file to match, as a note's does. */
  update(id: string, changes: TaskFields, base?: string): Promise<TaskChange> {
    return this.#run(async (book) => {
      const task = find(book, id);
      const text = await this.#read(task.file);
      if (base !== undefined && hashText(text) !== base) throw new OperationError("STALE", `“${taskTitle(task)}” changed since it was read.`, { path: task.file });
      const edits = fieldEdits(changes);
      let content = edits.length ? editFrontMatter(text, edits) : text;
      if (changes.body !== undefined) content = withProse(content, changes.body);
      const title = typeof changes.title === "string" ? changes.title.trim() : "";
      const file = title && title !== task.title ? await this.#fileFor(title, task.file) : task.file;
      if (file === task.file && content === text) return { files: [], file, hash: hashText(text) };
      await this.#check(content, file, text, changes);
      const writes: FileWrite[] = file === task.file ? [{ path: file, content, base: hashText(text) }] : [{ path: task.file, content: null, base: hashText(text) }, { path: file, content, base: null }];
      return { files: await applyWrites(this.root, writes), file, hash: hashText(content) };
    });
  }

  /**
   * Tick a task. A repeating task's occurrence `on` (one of its days) gets its line in the log, or
   * `skipped`, still ticked but not counted as missed; ticked already, it counts once. A one-off task is
   * done on `on` (the device's date by default): its status and done lines, and nothing else.
   */
  tick(id: string, { on, skipped = false }: { on?: string; skipped?: boolean } = {}): Promise<TaskChange> {
    return this.#run(async (book) => {
      const task = find(book, id);
      if (task.repeat && task.due !== undefined) {
        if (!isDay(on) || !occursOn(task.repeat, task.due, on, task.until)) throw new OperationError("BAD_REQUEST", `${on === undefined ? "Which day" : on} isn't one of the days “${taskTitle(task)}” repeats on.`);
        const was = (Object.hasOwn(book.ticks, id) ? book.ticks[id]! : []).find((t) => t.on === on);
        if (was && !!was.skipped === skipped) return { files: [], file: DONE_FILE, hash: book.log.hash! };
        // Done where it was skipped (or the other way): its line is replaced.
        const content = appendTick(was ? removeTick(book.log.text, { task: id, on }) : book.log.text, { task: id, on, ...(skipped ? { skipped } : {}) });
        const writes = [{ path: DONE_FILE, content, base: book.log.hash }, ...(await unionWrites(this.root, [DONE_UNION_LINE]))];
        return { files: await applyWrites(this.root, writes), file: DONE_FILE, hash: hashText(content) };
      }
      if (skipped) throw new OperationError("BAD_REQUEST", "Only a day of a repeating task is skipped: drop a one-off task instead.");
      const day = on ?? todayOf(new Date());
      if (!isDay(day)) throw new OperationError("BAD_REQUEST", `${day} isn't a day (YYYY-MM-DD).`);
      const text = await this.#read(task.file);
      if (task.status === "done" && (on === undefined || task.done === day)) return { files: [], file: task.file, hash: hashText(text) };
      const content = setDone(text, day);
      return { files: await applyWrites(this.root, [{ path: task.file, content, base: hashText(text) }]), file: task.file, hash: hashText(content) };
    });
  }

  /** Take a tick back: an occurrence's line out of the log (both, if union kept two), or a one-off task open again. */
  untick(id: string, { on }: { on?: string } = {}): Promise<TaskChange> {
    return this.#run(async (book) => {
      const task = find(book, id);
      if (task.repeat && task.due !== undefined) {
        if (!isDay(on)) throw new OperationError("BAD_REQUEST", "Say which day to untick (YYYY-MM-DD).");
        const content = removeTick(book.log.text, { task: id, on });
        if (content === book.log.text) return { files: [], file: DONE_FILE, hash: book.log.hash ?? hashText("") };
        return { files: await applyWrites(this.root, [{ path: DONE_FILE, content, base: book.log.hash }]), file: DONE_FILE, hash: hashText(content) };
      }
      const text = await this.#read(task.file);
      if (task.status !== "done") return { files: [], file: task.file, hash: hashText(text) };
      const content = setDone(text, undefined);
      return { files: await applyWrites(this.root, [{ path: task.file, content, base: hashText(text) }]), file: task.file, hash: hashText(content) };
    });
  }

  /** Delete a task's file (`base`: its hash as read). Its ticks stay in the log, which only grows; `removed` is the file, for an Undo to write back. */
  delete(id: string, base?: string): Promise<{ files: string[]; file: string; removed: string }> {
    return this.#run(async (book) => {
      const task = find(book, id);
      const text = await this.#read(task.file);
      if (base !== undefined && hashText(text) !== base) throw new OperationError("STALE", `“${taskTitle(task)}” changed since it was read.`, { path: task.file });
      return { files: await applyWrites(this.root, [{ path: task.file, content: null, base: hashText(text) }]), file: task.file, removed: text };
    });
  }

  /**
   * Make several tasks at once, with `also` (book.yaml turning the mirror on), as one commit: the
   * GitHub issues brought in (#310), which the writer sees in the history as one step. Each has the ID
   * and the `created` asked for, so two copies of the book bringing in the same issues write the same
   * bytes. A task whose ID is in the book already is left as it is. Every task is checked before
   * anything is written; a failure writes nothing.
   */
  bringIn(made: { id: string; fields: TaskFields; created: string }[], also: FileWrite[], message: string): Promise<OperationResult & { made: string[] }> {
    return this.#run(async (book) => {
      const have = new Set(book.tasks.map((t) => t.id));
      const taken = new Set((await bookSource(this.root).list(TASKS_FOLDER)).map((e) => e.name));
      const writes: FileWrite[] = [];
      const ids: string[] = [];
      for (const { id, fields, created } of made) {
        if (have.has(id)) continue;
        have.add(id);
        const title = typeof fields.title === "string" ? fields.title.trim() : "";
        const name = title ? uniqueFileName(slugify(title), ".md", taken) : `${id}.md`;
        taken.add(name);
        const file = `${TASKS_FOLDER}/${name}`;
        const content = newTaskText(id, fields, created);
        await this.#check(content, file, "", fields);
        writes.push({ path: file, content, base: null });
        ids.push(id);
      }
      if (!writes.length && !also.length) return { commit: null, files: [], made: [] };
      return { ...(await transaction(this.root, [...writes, ...also], message)), made: ids };
    });
  }

  #run<T extends { files: string[] }>(fn: (book: BookTasks) => Promise<T>): Promise<T> {
    return this.#exclusive(async () => {
      const result = await fn(await this.list());
      if (result.files.length) {
        this.#saved();
        for (const listener of this.#listeners) listener();
      }
      return result;
    });
  }

  /**
   * Refuse a change that makes the task wrong where it wasn't (a repeat or a time without its due day,
   * a reminder counting from a time it hasn't): what readTask reports, the validator reports too. A
   * piece or an entry it names must be in the book.
   */
  async #check(content: string, file: string, before: string, fields: TaskFields): Promise<void> {
    const kind = this.#kind();
    const had = new Set(before ? readTask(before, file, kind).diagnostics.map((d) => `${d.pointer}:${d.message}`) : []);
    const wrong = readTask(content, file, kind).diagnostics.find((d) => d.severity === "error" && !had.has(`${d.pointer}:${d.message}`));
    if (wrong) throw new OperationError("BAD_REQUEST", wrong.message);
    const named = [...(typeof fields.piece === "string" && fields.piece ? [fields.piece] : []), ...(Array.isArray(fields.entries) ? fields.entries : [])];
    if (!named.length) return;
    const ids = indexById(await loadBook(bookSource(this.root)));
    const missing = named.find((n) => !ids.has(n));
    if (missing) throw new OperationError("BAD_REQUEST", `There's nothing in the book with the ID “${missing}”.`);
  }

  /** tasks/<slug>.md for `title`, unused by another file there (`own`, the task's file now, is free to keep). */
  async #fileFor(title: string, own?: string): Promise<string> {
    const names = (await bookSource(this.root).list(TASKS_FOLDER)).map((e) => e.name);
    const taken = new Set(names.filter((n) => `${TASKS_FOLDER}/${n}` !== own));
    return `${TASKS_FOLDER}/${uniqueFileName(slugify(title), ".md", taken)}`;
  }

  async #read(path: string): Promise<string> {
    const bytes = await filesPort().read(filesPort().join(this.root, path));
    return bytes === undefined ? "" : decoder.decode(bytes);
  }
}

/** A new task's file: its ID, its fields in the format's order, when it was made, then its prose. */
function newTaskText(id: string, fields: TaskFields, created: string): string {
  const edits: YamlEdit[] = [{ path: ["id"], value: id }, ...fieldEdits(fields).filter((e) => !("remove" in e)), { path: ["created"], value: created }];
  return withProse(`---\n${editYaml("", edits)}---\n`, fields.body ?? "");
}

function find(book: BookTasks, id: string): Task {
  const task = book.tasks.find((t) => t.id === id);
  if (!task) throw new OperationError("NOT_FOUND", `No task “${id}”.`);
  return task;
}

/**
 * The front matter edits for `fields`, each value checked and written in the format's own words: a
 * rule as formatRule writes it, a time quoted (YAML 1.1 readers take a bare 07:30 for a number), one
 * reminder as a string and several as a list.
 */
function fieldEdits(fields: TaskFields): YamlEdit[] {
  const edits: YamlEdit[] = [];
  for (const key of FIELDS) {
    const raw: unknown = fields[key];
    if (raw === undefined) continue;
    if (raw === null || raw === "" || (Array.isArray(raw) && !raw.length)) {
      edits.push({ path: [key], remove: true });
      continue;
    }
    edits.push({ path: [key], value: fieldValue(key, raw) });
  }
  return edits;
}

function fieldValue(key: (typeof FIELDS)[number], raw: unknown): unknown {
  const bad = (what: string): never => {
    throw new OperationError("BAD_REQUEST", what);
  };
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : bad(`A task's ${key} is text.`));
  switch (key) {
    case "status":
      return (TASK_STATUSES as readonly unknown[]).includes(raw) ? raw : bad(`A task's status is one of ${TASK_STATUSES.join(", ")}.`);
    case "due":
    case "until":
    case "done":
      return isDay(raw) ? raw : bad(`A task's ${key} is a day of the calendar (YYYY-MM-DD), not “${String(raw)}”.`);
    case "repeat": {
      const rule = parseRule(text(raw));
      return rule ? formatRule(rule) : bad(`“${String(raw)}” isn't a rule Writer reads (daily, every 3 days, weekly, on mon, thu, every 2 weeks on fri, monthly, every 3 months).`);
    }
    case "at": {
      const at = parseAt(text(raw));
      if (!at) bad(`“${String(raw)}” isn't a time of day (HH:MM), with a time zone after it for a task fixed to another place (“15:00 America/New_York”).`);
      const quoted = new Scalar(formatAt(at!));
      quoted.type = Scalar.QUOTE_DOUBLE;
      return quoted;
    }
    case "remind": {
      const each = (Array.isArray(raw) ? raw : [raw]).map((r) => {
        const read = parseRemind(text(r));
        return read ? formatRemind(read) : bad(`“${String(r)}” isn't a reminder Writer reads (at the time, 30 min before, on the day at 08:00, the day before at 18:00).`);
      });
      return each.length === 1 ? each[0] : each;
    }
    case "entries":
      return Array.isArray(raw) ? [...new Set(raw.map(text))] : bad("A task's entries are a list of IDs.");
    default:
      return text(raw);
  }
}

// ——— On this device: what's due across the shelf, reminders, snoozes and ticks kept while asleep ———

/** A book's tasks due now, for the shelf (its card's count, the Today row). */
export interface ShelfDue {
  book: string;
  title: string;
  kind: string;
  /** Its kind's words for tasks and for now ("To do", "Today"): the shelf has no kinds of its own to read them from. */
  words: { task: Noun; now: string };
  /** What's due now, each with what the shelf shows of its task: its title, its time, and whether it repeats (a tick names the occurrence). */
  now: ShelfItem[];
}

export type ShelfItem = AgendaItem & { title: string; repeats?: true; at?: number; zone?: string };

/** What's due on `today` in each book of the library that keeps tasks and has something due. */
export async function shelfDue(library: Library, today: Day): Promise<ShelfDue[]> {
  const out: ShelfDue[] = [];
  for (const entry of await library.list()) {
    const kind = await readKind(entry.path).catch(() => undefined);
    const book = kind && (await readTasks(entry.path, kind).catch(() => undefined));
    if (!book) continue;
    const tasks = new Map(book.tasks.map((t) => [t.id, t]));
    const now = agenda(book, today).now.map((item): ShelfItem => {
      const t = tasks.get(item.task)!;
      return { ...item, title: taskTitle(t), ...(t.repeat ? { repeats: true as const } : {}), ...(t.at !== undefined ? { at: t.at } : {}), ...(t.zone ? { zone: t.zone } : {}) };
    });
    if (now.length) out.push({ book: entry.id, title: entry.title, kind: kind.key, words: { task: kind.words.tasks ?? { label: "Task", plural: "Tasks" }, now: kind.words.now ?? "Now" }, now });
  }
  return out;
}

/** A reminder due on this device: which book's task, its occurrence, and when, as core's upcoming gives it. */
export interface ShelfReminder {
  book: string;
  task: string;
  title: string;
  occurrence: Day;
  wall: Wall;
  instant: number;
  /** The zone it's worked out in, when the task names its own (a task fixed to another place). */
  zone?: string;
  /** Snoozed to this instant on this device. */
  snoozed?: true;
  /** The occurrence's own time as an instant, where the task has a time of day: what a notification shows. */
  due?: number;
  /** A repeating task's: Done ticks the occurrence, where a one-off is done today. */
  repeats?: true;
}

/**
 * The reminders across the shelf after `from` (an instant, ms), soonest first, up to `limit`: each
 * book's tasks' reminders made instants in `zone` (the device's IANA zone; a task naming its own keeps
 * it), with this device's snoozes among them. Done and dropped tasks and ticked occurrences have none.
 * `from` before now lists what passed while the app was closed, too.
 */
export async function shelfReminders(library: Library, { from, zone, limit }: { from: number; zone: string; limit: number }): Promise<ShelfReminder[]> {
  const snoozes = await listSnoozes(from);
  const out: ShelfReminder[] = [];
  for (const entry of await library.list()) {
    const kind = await readKind(entry.path).catch(() => undefined);
    const book = kind && (await readTasks(entry.path, kind).catch(() => undefined));
    if (!book) continue;
    for (const task of book.tasks) {
      const timed = timedOf(task);
      if (!timed) continue;
      const ticked = tickedDays(book, task.id);
      const about = { book: entry.id, task: task.id, title: taskTitle(task), ...(task.zone ? { zone: task.zone } : {}), ...(task.repeat ? { repeats: true as const } : {}) };
      const due = (on: Day) => (task.at === undefined ? {} : { due: toInstant(`${on}T${formatTime(task.at)}`, task.zone ?? zone) });
      for (const r of upcoming(timed, ticked, from, zone, limit)) out.push({ ...about, ...r, ...due(r.occurrence) });
      if (task.status !== "open") continue;
      for (const s of snoozes) {
        if (s.book !== entry.id || s.task !== task.id || ticked.has(s.on) || s.until <= from) continue;
        out.push({ ...about, occurrence: s.on, wall: wallOf(s.until, task.zone ?? zone), instant: s.until, snoozed: true, ...due(s.on) });
      }
    }
  }
  return out.sort((a, b) => a.instant - b.instant || a.book.localeCompare(b.book) || a.task.localeCompare(b.task)).slice(0, limit);
}

/** A reminder put off on this device: kept in the config folder, never in the book (it's about one device's interruption, not the task). */
export interface Snooze {
  book: string;
  task: string;
  /** The occurrence it's for. */
  on: Day;
  /** When to remind again, an instant (ms). */
  until: number;
}

/** A name that's only a name: a library ID or a task ID, safe in a file's name. */
const NAME = /^[A-Za-z0-9_-]{1,64}$/;
/** Snoozes long past are let go when they're next read. */
const SNOOZE_KEPT_MS = 24 * 60 * 60 * 1000;

const snoozeFolder = () => filesPort().join(host().configDir(), "snoozes");
const snoozeFile = (s: Pick<Snooze, "book" | "task" | "on">) => filesPort().join(snoozeFolder(), `${s.book}.${s.task}.${s.on}.json`);

/** Whether `s` is a snooze, of names that are names. */
export function isSnooze(s: unknown): s is Snooze {
  const v = s as Partial<Snooze> | null;
  return typeof v === "object" && v !== null && typeof v.book === "string" && NAME.test(v.book) && typeof v.task === "string" && NAME.test(v.task) && isDay(v.on) && typeof v.until === "number" && Number.isFinite(v.until);
}

/** This device's snoozes, one file each (Android's receiver may write one while the page sleeps); those a day past `now` are removed. */
export async function listSnoozes(now = Date.now()): Promise<Snooze[]> {
  const files = filesPort();
  const out: Snooze[] = [];
  for (const e of await files.list(snoozeFolder()).catch(() => [])) {
    if (e.kind !== "file" || !e.path.endsWith(".json")) continue;
    const full = files.join(snoozeFolder(), e.path);
    const s = parseJson(await files.read(full));
    if (!isSnooze(s)) continue;
    if (s.until < now - SNOOZE_KEPT_MS) await files.remove(full);
    else out.push({ book: s.book, task: s.task, on: s.on, until: s.until });
  }
  return out.sort((a, b) => a.until - b.until);
}

/** Put a reminder off till `until` (replacing an earlier snooze of the same occurrence). */
export async function snooze(s: Snooze): Promise<void> {
  if (!isSnooze(s)) throw new OperationError("BAD_REQUEST", "A snooze is { book, task, on, until }: a library book, one of its tasks, the occurrence's day and an instant.");
  await filesPort().write(snoozeFile(s), `${JSON.stringify({ book: s.book, task: s.task, on: s.on, until: s.until })}\n`);
}

/** Let a snooze go (the occurrence was ticked, or the writer took it back); false if there was none. */
export async function unsnooze(s: Pick<Snooze, "book" | "task" | "on">): Promise<boolean> {
  if (!NAME.test(s.book) || !NAME.test(s.task) || !isDay(s.on)) return false;
  if (!(await filesPort().stat(snoozeFile(s)))) return false;
  await filesPort().remove(snoozeFile(s));
  return true;
}

/**
 * A tick made on this device while the app was asleep: Android's receiver writes one file for each
 * Done pressed in a notification (#313), pending-ticks/<any name>.json in the config folder, as
 * { book, task, on, skipped? }: the library book, the task, and the occurrence's day (for a one-off
 * task, the day it was done). The receiver never writes into the book itself: that would bypass the
 * check for a file changed underneath.
 */
export interface PendingTick {
  book: string;
  task: string;
  on: Day;
  skipped?: boolean;
}

const pendingFolder = () => filesPort().join(host().configDir(), "pending-ticks");

/**
 * Write each pending tick into its book through the book's task store, as the page does when it
 * wakes. One already ticked counts once. A tick of a book or task that isn't there any more, or of a
 * day that isn't one of the task's, is let go (`dropped`, with why); one that can't be written now (a
 * book in a newer format, a write that failed) stays for the next time (`kept`).
 */
export async function applyPendingTicks(workspaces: Workspaces): Promise<{ ticked: PendingTick[]; dropped: (PendingTick & { reason: string })[]; kept: PendingTick[] }> {
  const files = filesPort();
  const result = { ticked: [] as PendingTick[], dropped: [] as (PendingTick & { reason: string })[], kept: [] as PendingTick[] };
  const names = (await files.list(pendingFolder()).catch(() => [])).filter((e) => e.kind === "file" && e.path.endsWith(".json")).map((e) => e.path);
  for (const name of names.sort()) {
    const full = files.join(pendingFolder(), name);
    const raw = parseJson(await files.read(full)) as Partial<PendingTick> | undefined;
    if (!raw || typeof raw.book !== "string" || typeof raw.task !== "string" || typeof raw.on !== "string") {
      await files.remove(full);
      continue;
    }
    const tick: PendingTick = { book: raw.book, task: raw.task, on: raw.on, ...(raw.skipped === true ? { skipped: true } : {}) };
    const ws = await workspaces.get(tick.book);
    const tooNew = ws && (await ws.tooNew());
    if (!ws || tooNew !== undefined) {
      if (ws) result.kept.push(tick);
      else {
        result.dropped.push({ ...tick, reason: "The book isn't in the library any more." });
        await files.remove(full);
      }
      continue;
    }
    try {
      await ws.tasks.tick(tick.task, { on: tick.on, skipped: tick.skipped === true });
      result.ticked.push(tick);
      await files.remove(full);
    } catch (e) {
      if (!(e instanceof OperationError) || e.code === "STALE") {
        result.kept.push(tick);
        continue;
      }
      result.dropped.push({ ...tick, reason: e.message });
      await files.remove(full);
    }
  }
  return result;
}

function parseJson(bytes: Uint8Array | undefined): unknown {
  if (bytes === undefined) return undefined;
  try {
    return JSON.parse(decoder.decode(bytes)) as unknown;
  } catch {
    return undefined;
  }
}

/** Whether `zone` can be given to the reminders: an IANA zone the engine's zone data knows. */
export const knownZone = (zone: unknown): zone is string => typeof zone === "string" && isZone(zone);
