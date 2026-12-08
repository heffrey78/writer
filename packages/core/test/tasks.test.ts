import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import { appendTick, DONE_FILE, DONE_HEADER, loadBook, memorySource, readLog, readTask, removeTick, reservedPrefixes, setDone, tickedDays, timedOf, upcoming, validate, type Diagnostic, type Tick } from "../src/index.ts";
import { asFormat2 } from "./format2.ts";

/*
 * Tasks (D26, #305): a task's file and the log of ticked occurrences, byte for byte, and what the
 * loader and the validator make of them. A task file the writer wrote by hand (comments, odd spacing,
 * quotes, CRLF) keeps every byte the app didn't mean to change.
 */

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const taskId = fc.array(fc.constantFrom(...ALPHABET), { minLength: 6, maxLength: 6 }).map((c) => `task_${c.join("")}`);
const day = fc.integer({ min: 0, max: 40000 }).map((n) => new Date(Date.UTC(1970, 0, 1 + n)).toISOString().slice(0, 10));

/** A line of front matter as someone might write it: spacing, quotes, a trailing comment. */
const styled = (key: string, value: string) =>
  fc.record({ gap: fc.constantFrom(" ", "  ", "\t"), quote: fc.constantFrom("", "'", '"'), comment: fc.constantFrom("", "   # by hand", " # ✓ kept") }).map(({ gap, quote, comment }) => `${key}:${gap}${quote}${value}${quote}${comment}`);

const title = fc.stringMatching(/^[A-Za-z][A-Za-z ,.!?'’é-]{0,40}$/).filter((t) => !/[ ]$/.test(t) && !t.includes("'"));

/** A task file with an open status and no `done`, its other lines in any order, with comments and blank lines. */
const taskFile = fc
  .record({
    id: taskId,
    title,
    due: day,
    extra: fc.subarray(["kind: research", "repeat: on mon, thu", 'at: "15:00 America/New_York"', "at: '07:30'", "remind: [the day before at 18:00, on the day at 08:00]", "piece: sc_0d9wm4", 'quote: "the seventh pier"', "entries: [char_7f3k2q]", "created: 2026-12-03T09:12:00"]),
    comment: fc.constantFrom("", "# A task, kept by Writer.\n"),
    blank: fc.boolean(),
    eol: fc.constantFrom("\n", "\r\n"),
    body: fc.array(fc.stringMatching(/^[^\r\n]{0,60}$/), { maxLength: 6 }),
  })
  // One `at` at most.
  .filter(({ extra }) => extra.filter((l) => l.startsWith("at:")).length < 2)
  .chain(({ id, title, due, extra, comment, blank, eol, body }) =>
    fc.tuple(styled("id", id), styled("title", title), styled("status", "open"), styled("due", due)).chain((lines) =>
      fc.shuffledSubarray([...lines, ...extra], { minLength: lines.length + extra.length }).map((ordered) => {
        // id first, as the app writes it; the rest in any order.
        const front = [ordered.find((l) => l.startsWith("id:"))!, ...(blank ? [""] : []), ...ordered.filter((l) => !l.startsWith("id:"))];
        return `---${eol}${comment.replace("\n", eol)}${front.join(eol)}${eol}---${eol}${body.join(eol)}`;
      }),
    ),
  );

/** The lines of a file other than those of the given keys. */
const without = (text: string, keys: string[]) =>
  text
    .split(/(?<=\n)/)
    .filter((l) => !keys.some((k) => l.startsWith(`${k}:`)))
    .join("");

const read = (text: string) => readTask(text, "tasks/t.md");
const problems = (text: string) => read(text).diagnostics.map((d) => [d.code, d.pointer, d.message]);

describe("a task file", () => {
  it("reads as a task, with its rule, time and reminders", () => {
    const text = "---\nid: task_4k8h2c\ntitle: Check the tide tables for chapter 9\nstatus: open\ndue: 2026-12-05\nrepeat: every 2 weeks on Fri\npiece: sc_0d9wm4\nquote: \"the seventh pier\"\n---\nThe flood in [Ada](#char_7f3k2q)'s chapter needs a real spring tide.\n";
    expect(read(text)).toEqual({
      task: {
        id: "task_4k8h2c",
        title: "Check the tide tables for chapter 9",
        status: "open",
        due: "2026-12-05",
        repeat: { every: "week", n: 2, on: ["fri"] },
        piece: "sc_0d9wm4",
        quote: "the seventh pier",
        entries: [],
        body: "The flood in [Ada](#char_7f3k2q)'s chapter needs a real spring tide.\n",
        bodyLine: 10,
        file: "tasks/t.md",
      },
      diagnostics: [],
    });
    expect(read('---\nid: task_m0rn1n\ndue: 2026-12-01\nrepeat: daily\nat: "07:30"\nremind: [at the time, the day before at 21:00]\n---\n').task).toMatchObject({ at: 450, remind: [{ before: 0 }, { daysBefore: 1, at: 1260 }] });
    // YAML 1.2 reads a bare 07:30 as text, as Writer's parser does.
    expect(read("---\nid: task_m0rn1n\ndue: 2026-12-01\nat: 07:30\nremind: 30 min before\n---\n").task).toMatchObject({ at: 450, remind: [{ before: 30 }] });
    expect(read('---\nid: task_s3ss10\ndue: 2026-12-12\nat: "19:00 America/New_York"\nremind: 2 hours before\n---\n').task).toMatchObject({ at: 1140, zone: "America/New_York" });
    expect(read("---\nid: task_d0ne00\nstatus: done\ndone: 2026-12-02\n---\n").task).toMatchObject({ status: "done", done: "2026-12-02" });
  });

  it("reports what it can't read as E_SCHEMA, and leaves that field out", () => {
    expect(problems('---\nid: task_s3ss10\ndue: 2026-12-12\nat: "19:00 Mars/Olympus"\n---\n')).toEqual([["E_SCHEMA", "/at", expect.stringContaining("isn't a time of day")]]);
    expect(problems('---\nid: task_s3ss10\ndue: 2026-12-12\nat: "9:00"\n---\n')).toEqual([["E_SCHEMA", "/at", expect.stringContaining("HH:MM")]]);
    expect(problems("---\nid: task_m0rn1n\ndue: 2026-12-01\nremind: 30 min before\n---\n")).toEqual([["E_SCHEMA", "/remind", "“30 min before” counts from the task's time, and the task has none (at)"]]);
    expect(problems("---\nid: task_m0rn1n\ndue: 2026-12-01\nremind: [the day before at 18:00, soon]\n---\n")).toEqual([["E_SCHEMA", "/remind/1", expect.stringContaining("“soon” isn't a reminder")]]);
    expect(problems("---\nid: task_m0rn1n\nremind: the day before at 18:00\n---\n")).toEqual([["E_SCHEMA", "/remind", "A reminder needs the task's due day"]]);
    expect(problems('---\nid: task_m0rn1n\nat: "09:00"\n---\n')).toEqual([["E_SCHEMA", "/at", "A task's time needs its due day"]]);
    expect(problems("---\nid: task_4k8h2c\nrepeat: sometimes\ndue: 2026-12-05\n---\n")).toEqual([["E_SCHEMA", "/repeat", expect.stringContaining("“sometimes”, which isn't a rule")]]);
    expect(problems("---\nid: task_4k8h2c\nrepeat: daily\n---\n")).toEqual([["E_SCHEMA", "/repeat", "A repeating task needs its due day: the day its series starts"]]);
    expect(problems("---\nid: task_4k8h2c\ndue: 2026-02-30\n---\n")).toEqual([["E_SCHEMA", "/due", "due is 2026-02-30, which isn't a day of the calendar"]]);
    // The schema's own: a status, a day's form, an ID.
    expect(problems("---\nid: task_4k8h2c\nstatus: later\ndue: 5 December\n---\n").map(([code, pointer]) => [code, pointer])).toEqual([["E_SCHEMA", "/status"], ["E_SCHEMA", "/due"]]);
    expect(problems("---\nid: task_4k8h2i\n---\n").map(([code]) => code)).toEqual(["E_SCHEMA"]);
    const bad = read("---\nid: task_4k8h2c\nstatus: later\nrepeat: sometimes\ndue: 2026-12-05\nat: soon\n---\n").task!;
    expect(bad).toMatchObject({ status: "open", due: "2026-12-05" });
    expect(bad.repeat).toBeUndefined();
    expect(bad.at).toBeUndefined();
  });

  it("ticked done changes its status and done lines only, every other byte kept", () => {
    fc.assert(
      fc.property(taskFile, day, (text, on) => {
        expect(read(text).diagnostics).toEqual([]);
        const ticked = setDone(text, on);
        expect(read(ticked).task).toMatchObject({ status: "done", done: on });
        expect(without(ticked, ["status", "done"])).toBe(without(text, ["status", "done"]));
        expect(ticked.endsWith(text.slice(text.lastIndexOf("---")).slice(3))).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it("ticked and unticked is the file it was, byte for byte", () => {
    fc.assert(
      fc.property(taskFile, day, (text, on) => {
        expect(setDone(setDone(text, on), undefined)).toBe(text);
      }),
      { numRuns: 400 },
    );
  });
});

describe("the log of ticked occurrences", () => {
  const tick = fc.record({ task: taskId, on: day, skipped: fc.option(fc.constant(true as const), { nil: undefined }) }).map((t): Tick => (t.skipped ? t : { task: t.task, on: t.on }));
  const has = (log: string, t: Pick<Tick, "task" | "on">) => tickedDays(readLog(log), t.task).has(t.on);

  it("a tick appends one line, every byte before it kept, and reads back", () => {
    fc.assert(
      fc.property(fc.array(tick, { maxLength: 20 }), tick, (before, t) => {
        const log = before.reduce(appendTick, "");
        const after = appendTick(log, t);
        expect(after.startsWith(log === "" ? DONE_HEADER : log)).toBe(true);
        expect(after.split("\n").length - (log === "" ? DONE_HEADER : log).split("\n").length).toBe(1);
        expect(readLog(after).diagnostics).toEqual([]);
        expect(has(after, t)).toBe(true);
      }),
    );
  });

  it("an untick takes out only its own line", () => {
    fc.assert(
      fc.property(fc.array(tick, { minLength: 1, maxLength: 20 }), tick, (before, t) => {
        const log = before.filter((b) => !(b.task === t.task && b.on === t.on)).reduce(appendTick, "");
        if (log === "") return;
        expect(removeTick(appendTick(log, t), t)).toBe(log);
      }),
    );
  });

  it("reads a line as tickLine writes it as it reads the same line written by hand (#308: without the YAML parser)", () => {
    fc.assert(
      fc.property(tick, fc.constantFrom("", "  ", "\t"), (t, pad) => {
        const written = appendTick("", t);
        // The same tick in YAML's other spellings: quoted, its keys the other way round, a false skip left in.
        const byHand = `${DONE_HEADER}${pad}- { on: "${t.on}", task: '${t.task}'${t.skipped ? ", skipped: true" : ", skipped: false"} }${pad}\n`;
        expect(readLog(written).ticks).toEqual(readLog(byHand).ticks);
        expect(readLog(byHand).diagnostics).toEqual([]);
      }),
    );
    // A day that isn't one is still not a tick, read either way.
    expect(readLog("- { task: task_4k8h2c, on: 2026-02-30 }\n").diagnostics.map((d) => d.code)).toEqual(["W_TASK_TICK"]);
  });

  it("is read leniently: a line that isn't a tick is W_TASK_TICK and skipped; the same tick twice counts once", () => {
    const { ticks, diagnostics } = readLog(`${DONE_HEADER}- { task: task_4k8h2c, on: 2026-12-01 }\nnot a tick\n- { task: task_4k8h2c, on: 2026-12-01, skipped: true }\n- { task: task_4k8h2c, on: 2026-02-30 }\n- { task: task_4k8h2c, on: 2026-12-02, skipped: true }\n`);
    expect(ticks).toEqual({ task_4k8h2c: [{ task: "task_4k8h2c", on: "2026-12-01", line: 2 }, { task: "task_4k8h2c", on: "2026-12-02", skipped: true, line: 6 }] });
    expect(diagnostics.map((d) => [d.code, d.severity, d.file, d.line])).toEqual([["W_TASK_TICK", "warning", DONE_FILE, 3], ["W_TASK_TICK", "warning", DONE_FILE, 5]]);
  });

  describe("two devices ticking at once", () => {
    const dir = mkdtempSync(join(tmpdir(), "writer-tasks-"));
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it("merge with git's union driver, as the book's .gitattributes asks, keeping both ticks", () => {
      fc.assert(
        fc.property(fc.array(tick, { maxLength: 8 }), fc.array(tick, { minLength: 1, maxLength: 4 }), fc.array(tick, { minLength: 1, maxLength: 4 }), (shared, phone, desktop) => {
          const base = shared.reduce(appendTick, "");
          const ours = phone.reduce(appendTick, base);
          const theirs = desktop.reduce(appendTick, base);
          writeFileSync(join(dir, "base"), base);
          writeFileSync(join(dir, "ours"), ours);
          writeFileSync(join(dir, "theirs"), theirs);
          const merged = execFileSync("git", ["merge-file", "-p", "--union", join(dir, "ours"), join(dir, "base"), join(dir, "theirs")], { encoding: "utf8" });
          expect(merged.startsWith(base)).toBe(true);
          expect(readLog(merged).diagnostics).toEqual([]);
          for (const t of [...shared, ...phone, ...desktop]) expect(has(merged, t)).toBe(true);
        }),
        { numRuns: 60 },
      );
    });
  });
});

/** A small novel in format 3, with these files besides. */
const BOOK = {
  "book.yaml": "schema_version: 3\nkind: novel\nid: nv_aaaaaa\ntitle: Fixture\n",
  "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
  "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_aaaaaa]\n",
  "manuscript/01-one/01-a.md": "---\nid: sc_aaaaaa\ntitle: A\n---\nProse.\n",
  "bible/characters/ada.md": "---\nid: char_aaaaaa\nname: Ada\n---\n",
};
const task = (id: string, extra = "", body = "") => `---\nid: ${id}\n${extra}---\n${body}`;
const DAILY = task("task_m0rn1n", "title: Morning pages\ndue: 2026-12-01\nrepeat: on mon, thu\nat: \"07:30\"\nremind: [at the time, the day before at 21:00]\n");
const fixture = (files: Record<string, string>) => validate(memorySource({ ...BOOK, ...files }));
const coded = (ds: Diagnostic[]) => ds.map((d) => [d.code, d.file, d.pointer ?? d.line]);

describe("tasks in a book", () => {
  it("are loaded from tasks/, with the log's ticks by task", async () => {
    const book = await loadBook(memorySource({ ...BOOK, "tasks/morning-pages.md": DAILY, "tasks/notes.txt": "not a task", [DONE_FILE]: `${DONE_HEADER}- { task: task_m0rn1n, on: 2026-12-03 }\n` }));
    expect(book.diagnostics).toEqual([]);
    expect(book.tasks).toEqual([expect.objectContaining({ id: "task_m0rn1n", title: "Morning pages", file: "tasks/morning-pages.md", at: 450 })]);
    expect([...tickedDays(book, "task_m0rn1n")]).toEqual(["2026-12-03"]);
    // The 3rd is ticked: the next reminder is the evening before Monday the 7th.
    const next = upcoming(timedOf(book.tasks[0]!)!, tickedDays(book, "task_m0rn1n"), Date.UTC(2026, 11, 2, 12), "UTC");
    expect(next.map((r) => r.wall)).toEqual(["2026-12-06T21:00"]);
  });

  it("pass the validator when they're right", async () => {
    const r = await fixture({ "tasks/a.md": task("task_aaaaaa", "piece: sc_aaaaaa\nquote: Prose\nentries: [char_aaaaaa]\nkind: research\n", "Ask [Ada](#char_aaaaaa).\n"), "tasks/b.md": DAILY, [DONE_FILE]: `${DONE_HEADER}- { task: task_m0rn1n, on: 2026-12-03 }\n` });
    expect(r.diagnostics).toEqual([]);
  });

  it("E_DANGLING_REF and E_REF_TYPE for what a task is about", async () => {
    const r = await fixture({ "tasks/a.md": task("task_aaaaaa", "piece: char_aaaaaa\nentries: [sc_aaaaaa, char_zzzzzz]\n", "Ask [Zed](#char_zzzzzz).\n") });
    expect(coded(r.diagnostics)).toEqual([
      ["E_REF_TYPE", "tasks/a.md", "/entries/0"],
      ["E_DANGLING_REF", "tasks/a.md", "/entries/1"],
      ["E_REF_TYPE", "tasks/a.md", "/piece"],
      ["E_DANGLING_REF", "tasks/a.md", 6],
    ]);
  });

  it("E_SCHEMA for a task Writer can't read, E_ID_PREFIX and E_DUPLICATE_ID as for any record", async () => {
    const r = await fixture({ "tasks/a.md": task("task_aaaaaa", "due: 2026-12-01\nrepeat: fortnightly\n"), "tasks/b.md": task("note_bbbbbb"), "tasks/c.md": task("task_aaaaaa") });
    expect(coded(r.diagnostics)).toEqual([
      ["E_SCHEMA", "tasks/a.md", "/repeat"],
      ["E_ID_PREFIX", "tasks/b.md", undefined],
      ["E_DUPLICATE_ID", "tasks/c.md", undefined],
    ]);
  });

  it("W_TASK_TICK for a tick that isn't one, of a task there isn't, of a one-off task, or on a day that isn't the task's", async () => {
    const log = `${DONE_HEADER}- { task: task_m0rn1n, on: 2026-12-03 }\n- nonsense\n- { task: task_zzzzzz, on: 2026-12-03 }\n- { task: task_aaaaaa, on: 2026-12-03 }\n- { task: task_m0rn1n, on: 2026-12-02 }\n- { task: task_m0rn1n, on: 2026-11-30 }\n`;
    const r = await fixture({ "tasks/a.md": task("task_aaaaaa", "due: 2026-12-03\n"), "tasks/b.md": DAILY, [DONE_FILE]: log });
    expect(r.diagnostics.map((d) => [d.code, d.line, d.message])).toEqual([
      ["W_TASK_TICK", 3, expect.stringContaining("isn't a tick")],
      ["W_TASK_TICK", 4, "Ticks task_zzzzzz, which isn't one of the book's tasks"],
      ["W_TASK_TICK", 5, expect.stringContaining("doesn't repeat")],
      // Tuesday the 2nd isn't a Monday or a Thursday; Monday 30 November is before the series starts.
      ["W_TASK_TICK", 6, "Ticks task_m0rn1n on 2026-12-02, which isn't one of its days"],
      ["W_TASK_TICK", 7, "Ticks task_m0rn1n on 2026-11-30, which isn't one of its days"],
    ]);
    expect(r.errors).toBe(0);
  });

  it("reserve task as a record prefix: a custom type using it is E_ENTITY_TYPE", async () => {
    const r = await fixture({ "book.yaml": `${BOOK["book.yaml"]}entity_types:\n  - { key: chore, prefix: task, folder: chores, label: Chore }\n` });
    expect(coded(r.diagnostics)).toEqual([["E_ENTITY_TYPE", "book.yaml", "/entity_types/0"]]);
    const book = await loadBook(memorySource(BOOK));
    expect(reservedPrefixes(book.kind).has("task")).toBe(true);
  });

  it("aren't read in a gh-writer novel (formats 1 and 2), which keeps its Issues", async () => {
    const SAMPLE = fileURLToPath(new URL("../../../examples/sample-novel/", import.meta.url));
    const files = Object.fromEntries(
      readdirSync(SAMPLE, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => [join(e.parentPath, e.name).slice(SAMPLE.length), readFileSync(join(e.parentPath, e.name), "utf8")]),
    );
    const sample = memorySource(asFormat2(files));
    const withTasks = {
      list: (dir: string) => (dir === "tasks" ? Promise.resolve([{ name: "a.md", dir: false }, { name: "_done.yaml", dir: false }]) : sample.list(dir)),
      read: (path: string) => (path === "tasks/a.md" ? Promise.resolve("not a task") : path === DONE_FILE ? Promise.resolve("- nonsense\n") : sample.read(path)),
    };
    const r = await validate(withTasks);
    expect(r.novel.manifest).toBe("novel.yaml");
    expect(r.novel.tasks).toEqual([]);
    expect(r.novel.ticks).toEqual({});
    expect(r.diagnostics).toEqual([]);
  });
});
