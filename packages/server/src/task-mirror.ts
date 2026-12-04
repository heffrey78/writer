import {
  dayNumber,
  editYaml,
  entityLabel,
  entityOfLabel,
  formatAt,
  formatRule,
  indexById,
  intoTasks,
  issueKindOf,
  kindLabel,
  MANIFEST,
  merge3,
  parseRule,
  parseYaml,
  readAnchor,
  readManifest,
  readTaskFooter,
  todayOf,
  vocabulary,
  weekdayIndex,
  WEEKDAYS,
  withoutFooters,
  writeTaskFooter,
  type Book,
  type BookKind,
  type Day,
  type Task,
  type TaskStatus,
  type TaskTick,
} from "@writer/core";
import { hashText } from "./files.ts";
import type { GitHubRepo } from "./github.ts";
import type { FileWrite } from "./operations.ts";
import { IssuesError, type Issue, type IssueComment, type IssueInput, type IssuesErrorCode, type IssueStore, type Label } from "./issues.ts";
import { OperationError } from "./operations.ts";
import { bookSource, filesPort, gitPort } from "./ports.ts";
import { taskTitle, type TaskFields, type TaskStore } from "./tasks.ts";

/*
 * The book's tasks mirrored to its GitHub issues (D26, #309), when book.yaml says `tasks: { github: true }`.
 *
 * The files are the record: each task is one issue, linked by the task's ID in the issue's hidden
 * footer (<!-- gh-writer {"task":…} -->, a name kept from gh-writer), which is the link's only home.
 * Each sync compares every field three ways, against what this clone last synced (kept in
 * .git/gh-writer/tasks.json, never committed): a field changed on one side goes to the other; the
 * same value on both sides is no conflict; different values are held, the file keeping its own and
 * nothing being sent for that field, until the writer chooses. Prose merges by paragraph (core's
 * merge3) before it's held.
 *
 * Nothing is queued but comments: a sync sends whatever differs, and an unreachable GitHub just ends
 * the sync until the next. The issues themselves, their comments and the comment queue are the issue
 * store's (issues.ts), so the mirror reaches GitHub through github.ts and the engine's host as the
 * Issues page does, on the phone too.
 */

/** The fields mirrored both ways, in the order they're compared. */
export const MIRRORED = ["title", "body", "status", "kind", "entries", "due", "at", "repeat", "until"] as const;
export type MirroredField = (typeof MIRRORED)[number];

/** A task's mirrored fields, as words: what's compared three ways. */
export interface Mirrored {
  title: string;
  body: string;
  status: TaskStatus;
  kind: string | null;
  entries: string[];
  due: string | null;
  at: string | null;
  repeat: string | null;
  until: string | null;
}

/** A field changed here and on GitHub, to different values: held until the writer chooses. */
export interface MirrorConflict {
  task: string;
  title: string;
  field: MirroredField;
  here: Mirrored[MirroredField];
  github: Mirrored[MirroredField];
}

/** Something a sync did that the writer should hear of once: an issue gone, a change GitHub's side can't make. */
export interface MirrorNotice {
  task: string;
  title: string;
  message: string;
}

export interface MirrorStatus {
  /** Whether book.yaml turns the mirror on. */
  on: boolean;
  repo: GitHubRepo | null;
  /** When the last sync finished. */
  syncedAt: string | null;
  conflicts: MirrorConflict[];
  /** What the last sync has to say. */
  notices: MirrorNotice[];
  /** Why the last sync didn't finish. */
  error?: { code: IssuesErrorCode; message: string; resetAt?: string };
}

/** A task's issue, for its page: where it is and what's been said on it. */
export interface TaskIssue {
  number: number;
  url: string;
  comments: IssueComment[];
}

/** The issues on GitHub that aren't tasks yet, for the writer to bring in (#310): the open ones, and how many are closed. */
export interface IssuesWaiting {
  repo: GitHubRepo;
  open: { number: number; title: string; url: string }[];
  /** Closed issues: they stay on GitHub, and the page links to them there. */
  closed: number;
}

/** What bringing the issues in did. */
export interface IssuesBroughtIn {
  /** Tasks written: an issue another copy of the book brought in already is only linked. */
  made: number;
  /** Issues given their task's ID in the footer. */
  linked: number;
  /** The one commit, or null when there was nothing to write. */
  commit: string | null;
  /** Issues whose footer couldn't be set: their tasks are in the book, and the next sync links them by ID. */
  failed: { number: number; message: string }[];
  /** Closed issues, left on GitHub. */
  closed: number;
}

interface Link {
  number: number;
  /** Each field as last synced; a field not here is unknown (a fresh clone): any difference is then held. */
  base: Partial<Mirrored>;
  /** The occurrences whose tick has gone to the issue as a comment, by day. */
  ticks: string[];
}

interface State {
  /** owner/name: another repository's state is started afresh. */
  repo: string;
  /** The highest issue number when this clone first synced: older issues without a task are #310's to bring in, not the mirror's. */
  floor: number | null;
  links: Record<string, Link>;
  /** Tasks whose issue went (deleted, or moved out of the repository): left as they are, unlinked. */
  gone: string[];
  conflicts: MirrorConflict[];
  notices: MirrorNotice[];
  syncedAt: string | null;
}

export interface MirrorDeps {
  tasks: TaskStore;
  issues: IssueStore;
  repo: () => Promise<GitHubRepo | null>;
  /** The story model: entries for their labels. */
  book: () => Promise<Book>;
  kind: () => BookKind;
}

// ——— The merge: pure, and property-tested ———

/** How one field merged: from both sides alike, from one, merged (prose), or held. */
export type FieldMerge<T> = { from: "both" | "here" | "github" | "merged"; value: T } | { from: "held" };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One field three ways: `base` undefined is unknown (a fresh clone), when any difference is held. */
export function mergeField<T>(base: T | undefined, here: T, github: T): FieldMerge<T> {
  if (same(here, github)) return { from: "both", value: here };
  if (base !== undefined && same(base, here)) return { from: "github", value: github };
  if (base !== undefined && same(base, github)) return { from: "here", value: here };
  return { from: "held" };
}

/** Prose three ways: changed on both sides, it's merged by paragraph, and held only where one paragraph changed on both. */
export function mergeProse(base: string | undefined, here: string, github: string): FieldMerge<string> {
  const m = mergeField(base, here, github);
  if (m.from !== "held" || base === undefined) return m;
  const merged = merge3(asLines(base), asLines(here), asLines(github));
  return merged.text === undefined ? { from: "held" } : { from: "merged", value: merged.text.trim() };
}

const asLines = (prose: string) => (prose ? `${prose}\n` : "");

// ——— The issue's words ———

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "Friday 5 December": a day as the issue reads it (the footer keeps the year). */
export function dayWords(day: string): string {
  try {
    const [, m, d] = day.split("-").map(Number) as [number, number, number];
    return `${DAYS[weekdayIndex(dayNumber(day))]} ${d} ${MONTHS[m - 1]}`;
  } catch {
    return day;
  }
}

/** A rule in a reader's words: "on Monday and Thursday", "every 2 weeks on Friday", "daily". */
function ruleWords(repeat: string): string {
  const rule = parseRule(repeat);
  if (!rule) return repeat;
  if (rule.every !== "week" || !rule.on.length) return formatRule(rule);
  const names = WEEKDAYS.filter((w) => rule.on.includes(w)).map((w) => DAYS[WEEKDAYS.indexOf(w)]!);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!;
  return rule.n === 1 ? `on ${list}` : `every ${rule.n} weeks on ${list}`;
}

/** The visible line of a task's schedule: "Due Friday 5 December at 09:00", "Repeats on Monday and Thursday, from …". */
export function scheduleLine(f: Pick<Mirrored, "due" | "at" | "repeat" | "until">): string {
  if (!f.due) return "";
  const at = f.at ? ` at ${f.at}` : "";
  if (f.repeat) return `Repeats ${ruleWords(f.repeat)}, from ${dayWords(f.due)}${at}${f.until ? `, until ${dayWords(f.until)}` : ""}`;
  return `Due ${dayWords(f.due)}${at}`;
}

/** The schedule line as an issue's last paragraph: taken off its prose when read back. */
const SCHEDULE = /^(?:Due|Repeats) [^\n]*$/;

/** A tick as its comment says it. */
export const tickWords = (tick: Pick<TaskTick, "on" | "skipped">) => `${tick.skipped ? "Skipped" : "Done for"} ${dayWords(tick.on)}`;

/** The issue's body for a task: its prose, the schedule line, and the footer. */
export function issueBody(fields: Mirrored, task: { id: string; piece?: string | undefined; quote?: string | undefined }): string {
  const footer = writeTaskFooter({
    task: task.id,
    ...(task.piece ? { scene: task.piece } : {}),
    ...(task.quote ? { quote: task.quote } : {}),
    ...(fields.due ? { due: fields.due } : {}),
    ...(fields.at ? { at: fields.at } : {}),
    ...(fields.repeat ? { repeat: fields.repeat } : {}),
    ...(fields.until ? { until: fields.until } : {}),
  });
  return [fields.body, scheduleLine(fields), footer].filter(Boolean).join("\n\n");
}

/** An issue body's prose: without its footers and, on a task's issue, the schedule line. */
export function proseOf(body: string): string {
  const text = normal(body);
  const paragraphs = normal(withoutFooters(text)).split(/\n[ \t]*\n/);
  if (readTaskFooter(text) && paragraphs.length && SCHEDULE.test(paragraphs.at(-1)!.trim())) paragraphs.pop();
  return paragraphs.join("\n\n").trim();
}

const normal = (text: string) => text.replace(/\r\n?/g, "\n").trim();

/**
 * The task ID for an issue made on github.com, worked out from the repository and its number: two
 * clones bringing in the same issue at once make the same task, not two.
 */
export function taskIdFor(repo: Pick<GitHubRepo, "owner" | "name">, number: number): string {
  const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
  let bits = parseInt(hashText(`${repo.owner}/${repo.name}#${number}`).slice(0, 8), 16);
  let id = "";
  for (let i = 0; i < 6; i++) {
    id += ALPHABET[bits % 32];
    bits = Math.floor(bits / 32);
  }
  return `task_${id}`;
}

// ——— The mirror ———

export class TaskMirror {
  readonly root: string;
  #deps: MirrorDeps;
  #state: State | undefined;
  #file: string | undefined;
  #error: MirrorStatus["error"];
  #syncing: Promise<void> | undefined;
  #again: Promise<void> | undefined;
  #listeners = new Set<() => void>();

  constructor(root: string, deps: MirrorDeps) {
    this.root = root;
    this.#deps = deps;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  /** Whether book.yaml turns the mirror on: `tasks: { github: true }`, in a book of format 3. */
  async on(): Promise<boolean> {
    const manifest = await readManifest(bookSource(this.root));
    if (manifest?.file !== MANIFEST) return false;
    const data = parseYaml(manifest.text, MANIFEST).data as { tasks?: { github?: unknown } } | undefined;
    return data?.tasks?.github === true;
  }

  async status(): Promise<MirrorStatus> {
    const [on, state] = [await this.on(), await this.#load()];
    return { on, repo: await this.#deps.repo(), syncedAt: state.syncedAt, conflicts: state.conflicts, notices: state.notices, ...(this.#error ? { error: this.#error } : {}) };
  }

  /** A task's issue and its comments (as cached), or null when it isn't mirrored. */
  async issueOf(task: string): Promise<TaskIssue | null> {
    const link = (await this.#load()).links[task];
    if (!link) return null;
    const issue = await this.#deps.issues.get(link.number).catch(() => undefined);
    return issue ? { number: issue.number, url: issue.url, comments: issue.comments } : null;
  }

  /** Comment on a task's issue: sent now, or queued while GitHub can't be reached (the one thing that is). */
  async comment(task: string, body: string): Promise<IssueComment> {
    const link = (await this.#load()).links[task];
    if (!link) throw new OperationError("NOT_FOUND", "This task isn't mirrored to GitHub yet.");
    return this.#deps.issues.comment(link.number, body);
  }

  /**
   * Settle a held field: keep this side's value (it goes to GitHub) or GitHub's (it comes into the
   * file), with the next sync, which follows at once. As the drafting board does, the base is set to
   * the other side's value, so only the kept side counts as changed.
   */
  async settle(task: string, field: MirroredField, keep: "here" | "github"): Promise<MirrorStatus> {
    const state = await this.#load();
    const conflict = state.conflicts.find((c) => c.task === task && c.field === field);
    if (!conflict) throw new OperationError("NOT_FOUND", "That field isn't waiting for a choice any more.");
    const link = state.links[task];
    if (link) (link.base as Record<string, unknown>)[field] = keep === "here" ? conflict.github : conflict.here;
    state.conflicts = state.conflicts.filter((c) => c !== conflict);
    await this.#save();
    this.#changed();
    await this.sync().catch(() => {});
    return this.status();
  }

  /**
   * Bring the tasks and their issues together. Once at a time; asked for during one, another follows
   * it. Resolves when done; a failure (GitHub unreachable, signed out) is kept in the status and thrown.
   */
  sync(): Promise<void> {
    if (this.#syncing) {
      this.#again ??= this.#syncing
        .catch(() => {})
        .then(() => {
          this.#again = undefined;
          return this.sync();
        });
      return this.#again;
    }
    const run: Promise<void> = this.#sync().finally(() => {
      if (this.#syncing === run) this.#syncing = undefined;
    });
    this.#syncing = run;
    return run;
  }

  /** The issues not brought in yet: nothing changes on GitHub, and nothing is written, until the writer chooses. */
  async waiting(): Promise<IssuesWaiting> {
    const repo = await this.#ready();
    // The cache serves when GitHub can't be reached.
    await this.#deps.issues.refresh().catch(() => {});
    const all = notTasks(await this.#issues());
    return { repo, open: all.filter((i) => i.state === "open").map((i) => ({ number: i.number, title: i.title, url: i.url })), closed: all.filter((i) => i.state === "closed").length };
  }

  /**
   * Bring the book's open issues in as tasks (#310), as the writer asked: one commit with a task for
   * each, and the mirror turned on in book.yaml; then each issue gets its task's ID in the footer. Each
   * task's ID comes from its issue's number, so bringing in twice, or on two copies, makes no task
   * twice. Closed issues stay on GitHub. It runs between syncs, never during one.
   */
  importIssues(): Promise<IssuesBroughtIn> {
    const before = this.#syncing;
    const run = (async () => {
      await before?.catch(() => {});
      return this.#import();
    })();
    const held: Promise<void> = run
      .then(
        () => {},
        () => {},
      )
      .finally(() => {
        if (this.#syncing === held) this.#syncing = undefined;
      });
    this.#syncing = held;
    return run;
  }

  async #import(): Promise<IssuesBroughtIn> {
    const repo = await this.#ready();
    const state = await this.#load();
    const issues = this.#deps.issues;
    await issues.refresh();
    const all = await this.#issues();
    state.floor ??= all.reduce((max, i) => Math.max(max, i.number), 0);
    const model = await this.#deps.book();
    const kind = this.#deps.kind();
    const map = { model, kind, labels: (await issues.list({ state: "all" })).labels, ids: indexById(model) };
    const waiting = notTasks(all);
    const plan = waiting.filter((i) => i.state === "open").map((issue) => importOf(issue, repo, map));
    const manifest = await readManifest(bookSource(this.root));
    const also: FileWrite[] = manifest && !(await this.on()) ? [{ path: MANIFEST, content: editYaml(manifest.text, [{ path: ["tasks", "github"], value: true }]), base: hashText(manifest.text) }] : [];
    const written = await this.#deps.tasks.bringIn(plan, also, `Bring the GitHub issues ${intoTasks(vocabulary(kind).task)}`);
    // Then GitHub: each issue names its task. One that fails is found by its ID at the next sync.
    const failed: IssuesBroughtIn["failed"] = [];
    for (const p of plan) {
      try {
        await this.#send(p.number, { body: p.body });
        state.links[p.id] = { number: p.number, base: p.github, ticks: [] };
      } catch (e) {
        if (!(e instanceof IssuesError)) throw e;
        failed.push({ number: p.number, message: e.message });
      }
    }
    await this.#save();
    this.#changed();
    return { made: written.made.length, linked: plan.length - failed.length, commit: written.commit, failed, closed: waiting.length - plan.length };
  }

  /** The repository, in a book of format 3 on GitHub; refused otherwise. */
  async #ready(): Promise<GitHubRepo> {
    if ((await readManifest(bookSource(this.root)))?.file !== MANIFEST) throw new OperationError("NEEDS_MIGRATION", "Tasks are kept in books in the new format: move this book to it first.");
    const repo = await this.#deps.repo();
    if (!repo) throw new IssuesError("NOT_ON_GITHUB", "This book isn't on GitHub, so it has no issues to bring in.");
    return repo;
  }

  /** The issues on GitHub, as cached, by number: none made offline and not sent yet. */
  async #issues(): Promise<Omit<Issue, "comments">[]> {
    const listed = await this.#deps.issues.list({ state: "all" });
    return listed.issues.filter((i) => i.number > 0 && !i.pending).sort((a, b) => a.number - b.number);
  }

  async #sync(): Promise<void> {
    const state = await this.#load();
    const repo = await this.#deps.repo();
    if (!repo || !(await this.on())) return;
    try {
      await this.#deps.issues.refresh();
      await this.#run(state, repo);
      this.#error = undefined;
      state.syncedAt = new Date().toISOString();
    } catch (e) {
      const error = e instanceof IssuesError ? e : new IssuesError("GITHUB", e instanceof Error ? e.message : String(e));
      this.#error = { code: error.code, message: error.message, ...(error.resetAt ? { resetAt: error.resetAt } : {}) };
      throw error;
    } finally {
      await this.#save();
      this.#changed();
    }
  }

  async #run(state: State, repo: GitHubRepo): Promise<void> {
    const issues = this.#deps.issues;
    const book = await this.#deps.tasks.list();
    const model = await this.#deps.book();
    const kind = this.#deps.kind();
    const listed = await issues.list({ state: "all" });
    const all = listed.issues.filter((i) => i.number > 0 && !i.pending).sort((a, b) => a.number - b.number);
    const labels = listed.labels;
    state.floor ??= all.reduce((max, i) => Math.max(max, i.number), 0);
    state.notices = [];
    const conflicts: MirrorConflict[] = [];
    const ids = indexById(model);
    const map = { model, kind, labels, ids };

    const byTask = new Map<string, Omit<Issue, "comments">>();
    // Issues without a task's ID, by the ID bringing one in gives it: a task brought in whose footer
    // didn't reach GitHub (#310) finds its issue so, rather than being put there twice.
    const byNumber = new Map<string, Omit<Issue, "comments">>();
    for (const issue of all) {
      const id = readTaskFooter(issue.body)?.task;
      if (id && !byTask.has(id)) byTask.set(id, issue);
      if (!id) byNumber.set(taskIdFor(repo, issue.number), issue);
    }

    for (const task of book.tasks) {
      const issue = byTask.get(task.id);
      const link = state.links[task.id];
      const unnamed = !issue && !link ? byNumber.get(task.id) : undefined;
      if (unnamed) {
        const github = githubOf(unnamed, map);
        await this.#send(unnamed.number, { body: issueBody(github, task) });
        state.links[task.id] = { number: unnamed.number, base: github, ticks: daysOf(book.ticks[task.id]) };
        continue;
      }
      if (!issue) {
        if (link) this.#unlink(state, task, "Its issue isn't on GitHub any more. The task is kept here, and no longer mirrored.");
        // Only open tasks are put on GitHub: a book's done and dropped tasks stay in the book.
        if (link || state.gone.includes(task.id) || task.status !== "open") continue;
        const fields = hereOf(task, map);
        const made = await issues.create({ title: fields.title, body: issueBody(fields, task), labels: mappedLabels(fields, map) }, { queue: false });
        state.links[task.id] = { number: made.number, base: fields, ticks: daysOf(book.ticks[task.id]) };
        continue;
      }
      await this.#merge(state, task, issue, map, conflicts, book.hashes[task.file], book.ticks[task.id] ?? []);
    }

    // Tasks deleted in the book close their issues as not planned.
    const kept = new Set(book.tasks.map((t) => t.id));
    for (const [id, link] of Object.entries(state.links)) {
      if (kept.has(id)) continue;
      delete state.links[id];
      const issue = all.find((i) => i.number === link.number);
      if (issue?.state === "open") await this.#send(issue.number, { state: "closed", stateReason: "not_planned" }).catch(ignoreGone);
    }

    // Issues made on github.com since this clone first synced become tasks, with their ID in the footer.
    for (const issue of all) {
      if (issue.number <= state.floor || readTaskFooter(issue.body) || kept.has(taskIdFor(repo, issue.number))) continue;
      await this.#bringIn(state, repo, issue, map, kept);
    }

    state.conflicts = conflicts;
  }

  /** One task and its issue, three ways. GitHub is changed first: if that fails, nothing here is. */
  async #merge(state: State, task: Task, issue: Omit<Issue, "comments">, map: LabelMap, conflicts: MirrorConflict[], hash: string | undefined, ticks: TaskTick[]): Promise<void> {
    const link = state.links[task.id];
    const base = link?.base ?? {};
    const here = hereOf(task, map);
    const github = githubOf(issue, map);
    const next: Partial<Mirrored> = {};
    const send: Mirrored = { ...github };
    const toFile: Partial<Mirrored> = {};
    for (const field of MIRRORED) {
      const m = field === "body" ? mergeProse(base.body, here.body, github.body) : mergeField<unknown>(base[field], here[field], github[field]);
      if (m.from === "held") {
        conflicts.push({ task: task.id, title: taskTitle(task), field, here: here[field], github: github[field] });
        if (field in base) (next as Record<string, unknown>)[field] = base[field];
        continue;
      }
      (next as Record<string, unknown>)[field] = m.value;
      (send as unknown as Record<string, unknown>)[field] = m.value;
      if (!same(m.value, here[field])) (toFile as Record<string, unknown>)[field] = m.value;
    }

    // GitHub: whatever differs from what it should have now (held fields keep its own).
    const change: IssueInput = {};
    if (send.title !== issue.title) change.title = send.title;
    const body = issueBody(send, task);
    if (normal(body) !== normal(issue.body)) change.body = body;
    const labels = [...issue.labels.filter((l) => !isMapped(l, map)), ...mappedLabels(send, map)];
    if (!same([...labels].sort(), [...issue.labels].sort())) change.labels = labels;
    if (statusOf(issue) !== send.status) Object.assign(change, send.status === "open" ? { state: "open" } : { state: "closed", stateReason: send.status === "dropped" ? "not_planned" : "completed" });
    if (Object.keys(change).length) {
      try {
        await this.#send(issue.number, change);
      } catch (e) {
        if (!(e instanceof IssuesError) || e.code !== "NOT_FOUND") throw e;
        await this.#deps.issues.forget(issue.number);
        this.#unlink(state, task, "Its issue isn't on GitHub any more. The task is kept here, and no longer mirrored.");
        return;
      }
    }

    // The file: what came from GitHub. Refused (changed meanwhile, or not a task the file can hold),
    // those fields keep their base, so the next sync tries again.
    if (Object.keys(toFile).length) {
      try {
        await this.#deps.tasks.update(task.id, fileChanges(toFile, task, map), hash);
      } catch (e) {
        if (!(e instanceof OperationError)) throw e;
        for (const field of Object.keys(toFile) as MirroredField[]) {
          if (field in base) (next as Record<string, unknown>)[field] = base[field];
          else delete next[field];
        }
        if (e.code === "BAD_REQUEST") state.notices.push({ task: task.id, title: taskTitle(task), message: `A change on GitHub couldn't be made here: ${e.message}` });
      }
    }

    // Ticks go as comments, one way. A clone that hasn't linked the task before (a fresh clone, or a
    // create whose answer was lost) counts the occurrences from before the issue was made as history,
    // not to be said; later ones are said unless a comment says them already.
    const made = issue.createdAt.slice(0, 10);
    const sent = new Set(link?.ticks ?? daysOf(ticks).filter((day) => day < made));
    const unsent = ticks.filter((t) => !sent.has(t.on));
    if (unsent.length) {
      const said = new Set((await this.#deps.issues.get(issue.number)).comments.map((c) => c.body.trim()));
      for (const tick of unsent) {
        if (!said.has(tickWords(tick))) await this.#deps.issues.comment(issue.number, tickWords(tick));
        sent.add(tick.on);
      }
    }
    state.links[task.id] = { number: issue.number, base: next, ticks: [...sent].sort() };
  }

  /** An issue made on github.com, made a task: the file first (with an ID that's the same on every clone), then the footer. */
  async #bringIn(state: State, repo: GitHubRepo, issue: Omit<Issue, "comments">, map: LabelMap, kept: Set<string>): Promise<void> {
    const { id, fields, github, body } = importOf(issue, repo, map);
    const made = await this.#deps.tasks.create(fields, id);
    kept.add(made.id);
    await this.#send(issue.number, { body });
    state.links[id] = { number: issue.number, base: github, ticks: [] };
  }

  #unlink(state: State, task: Task, message: string): void {
    delete state.links[task.id];
    if (!state.gone.includes(task.id)) state.gone.push(task.id);
    state.notices.push({ task: task.id, title: taskTitle(task), message });
  }

  #send(number: number, change: IssueInput): Promise<Issue> {
    return this.#deps.issues.update(number, change, { queue: false });
  }

  #changed(): void {
    for (const l of this.#listeners) l();
  }

  async #load(): Promise<State> {
    const repo = await this.#deps.repo();
    const key = repo ? `${repo.owner}/${repo.name}` : "";
    if (this.#state && this.#state.repo === key) return this.#state;
    this.#file ??= filesPort().join(await gitPort().gitDir(this.root), "gh-writer", "tasks.json");
    const bytes = await filesPort().read(this.#file).catch(() => undefined);
    let saved: Partial<State> | undefined;
    try {
      saved = bytes === undefined ? undefined : (JSON.parse(new TextDecoder().decode(bytes)) as Partial<State>);
    } catch {
      saved = undefined;
    }
    const fresh: State = { repo: key, floor: null, links: {}, gone: [], conflicts: [], notices: [], syncedAt: null };
    this.#state = saved && saved.repo === key ? { ...fresh, ...saved } : fresh;
    return this.#state;
  }

  async #save(): Promise<void> {
    if (!this.#state || !this.#file) return;
    await filesPort().write(this.#file, JSON.stringify(this.#state));
  }
}

/** An issue brought in as a task, worked out from the issue and the book alone. */
export interface Imported {
  number: number;
  id: string;
  fields: TaskFields;
  /** When the issue was made, as the task's `created`: in UTC, so every copy of the book writes the same bytes. */
  created: string;
  /** The issue as mirrored: the link's base. */
  github: Mirrored;
  /** The issue's body with the task's ID in its footer. */
  body: string;
}

/**
 * An issue as a task: its title; its prose without the footer; its `kind/` label as the kind and its
 * entries' labels as entries; its anchor's scene and quote as the piece and quote, when that piece is
 * in the book; and its state. The ID is the same on every copy of the book.
 */
export function importOf(issue: Omit<Issue, "comments">, repo: Pick<GitHubRepo, "owner" | "name">, map: Pick<LabelMap, "model" | "kind" | "labels" | "ids">): Imported {
  const id = taskIdFor(repo, issue.number);
  const github = githubOf(issue, map);
  const anchor = readAnchor(issue.body);
  const piece = anchor && map.ids.has(anchor.scene) ? { piece: anchor.scene, quote: anchor.quote } : undefined;
  const fields: TaskFields = {
    title: github.title,
    ...(github.status !== "open" ? { status: github.status } : {}),
    ...(github.status === "done" ? { done: (issue.closedAt ?? "").slice(0, 10) || todayOf(new Date()) } : {}),
    ...(github.kind ? { kind: github.kind } : {}),
    ...(github.entries.length ? { entries: github.entries } : {}),
    ...piece,
    body: github.body,
  };
  return { number: issue.number, id, fields, created: new Date(issue.createdAt).toISOString().slice(0, 19), github, body: issueBody(github, { id, ...piece }) };
}

/** Issues that aren't a task's: no task ID in their footer. */
const notTasks = (issues: Omit<Issue, "comments">[]) => issues.filter((i) => !readTaskFooter(i.body));

const ignoreGone = (e: unknown) => {
  if (!(e instanceof IssuesError) || e.code !== "NOT_FOUND") throw e;
};

const daysOf = (ticks: TaskTick[] | undefined) => [...new Set((ticks ?? []).map((t) => t.on))].sort();

interface LabelMap {
  model: Book;
  kind: BookKind;
  /** The repository's labels, with their descriptions (an entry's names its ID). */
  labels: Label[];
  ids: ReturnType<typeof indexById>;
}

/** A task's mirrored fields, as its file has them. Kinds and entries GitHub can't show (unknown here) aren't mirrored. */
export function hereOf(task: Task, map: Pick<LabelMap, "model" | "kind">): Mirrored {
  return {
    title: taskTitle(task),
    body: normal(task.body),
    status: task.status,
    kind: task.kind && map.kind.issueKinds.some((k) => k.key === task.kind) ? task.kind : null,
    entries: task.entries.filter((id) => map.model.entities.some((e) => e.id === id)).sort(),
    due: task.due ?? null,
    at: task.at !== undefined ? formatAt({ time: task.at, ...(task.zone ? { zone: task.zone } : {}) }) : null,
    repeat: task.repeat ? formatRule(task.repeat) : null,
    until: task.until ?? null,
  };
}

/** An issue's mirrored fields: its title, prose and state, its kind and entry labels, and the schedule in its footer. */
export function githubOf(issue: Pick<Issue, "title" | "body" | "state" | "stateReason" | "labels">, map: Pick<LabelMap, "model" | "kind" | "labels">): Mirrored {
  const footer = readTaskFooter(issue.body);
  const kind = issue.labels.map((l) => issueKindOf(map.kind.issueKinds, l)).find((k) => k !== undefined);
  const entries = issue.labels.flatMap((name) => entityOfLabel(map.model, map.labels.find((l) => l.name === name) ?? { name })?.id ?? []);
  return {
    title: issue.title.trim(),
    body: proseOf(issue.body),
    status: statusOf(issue),
    kind: kind?.key ?? null,
    entries: [...new Set(entries)].sort(),
    due: footer?.due ?? null,
    at: footer?.at ?? null,
    repeat: footer?.repeat ?? null,
    until: footer?.until ?? null,
  };
}

const statusOf = (issue: Pick<Issue, "state" | "stateReason">): TaskStatus => (issue.state === "open" ? "open" : issue.stateReason === "not_planned" ? "dropped" : "done");

/** The labels Writer keeps on a task's issue: its kind's and its entries'. */
function mappedLabels(fields: Pick<Mirrored, "kind" | "entries">, map: Pick<LabelMap, "model" | "kind">): string[] {
  const kind = fields.kind ? map.kind.issueKinds.find((k) => k.key === fields.kind) : undefined;
  const entries = fields.entries.flatMap((id) => {
    const entity = map.model.entities.find((e) => e.id === id);
    return entity ? [entityLabel(map.model, entity).name] : [];
  });
  return [...(kind ? [kindLabel(kind)] : []), ...entries];
}

/** Whether a label is one Writer keeps (a kind's or an entry's); others are left on the issue as they are. */
function isMapped(name: string, map: LabelMap): boolean {
  return issueKindOf(map.kind.issueKinds, name) !== undefined || entityOfLabel(map.model, map.labels.find((l) => l.name === name) ?? { name }) !== undefined;
}

/** Fields from GitHub as a change to the task's file. Entries the issue can't show (not in the book) are kept. */
function fileChanges(changed: Partial<Mirrored>, task: Task, map: Pick<LabelMap, "model">): TaskFields {
  const out: TaskFields = {};
  for (const [key, value] of Object.entries(changed) as [MirroredField, Mirrored[MirroredField]][]) {
    switch (key) {
      case "status": {
        const status = value as TaskStatus;
        out.status = status;
        if (status === "open") out.done = null;
        else if (status === "done" && !task.repeat && !task.done) out.done = todayOf(new Date()) as Day;
        break;
      }
      case "entries": {
        const unknown = task.entries.filter((id) => !map.model.entities.some((e) => e.id === id));
        out.entries = [...unknown, ...(value as string[])];
        break;
      }
      case "body":
        out.body = value as string;
        break;
      default:
        (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}
