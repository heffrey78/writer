import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import { appendTick, DONE_HEADER, readLog, readTask, removeTick, setDone, type Tick } from "./task-file.ts";

/*
 * Tasks spike: a task's file and the ticks log, byte for byte. A task file the writer wrote by hand
 * (comments, odd spacing, quotes, CRLF) keeps every byte the app didn't mean to change.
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
    extra: fc.subarray(["kind: research", "repeat: on mon, thu", 'at: "15:00 America/New_York"', "remind: [the day before at 18:00, on the day at 08:00]", "piece: sc_0d9wm4", 'quote: "the seventh pier"', "created: 2026-12-03T09:12:00"]),
    comment: fc.constantFrom("", "# A task, kept by Writer.\n"),
    blank: fc.boolean(),
    eol: fc.constantFrom("\n", "\r\n"),
    body: fc.array(fc.stringMatching(/^[^\r\n]{0,60}$/), { maxLength: 6 }),
  })
  .chain(({ id, title, due, extra, comment, blank, eol, body }) =>
    fc.tuple(styled("id", id), styled("title", title), styled("status", "open"), styled("due", due)).chain((lines) =>
      fc.shuffledSubarray([...lines, ...extra], { minLength: lines.length + extra.length }).map((ordered) => {
        // id first, as the app writes it; the rest in any order.
        const front = [ordered.find((l) => l.startsWith("id:"))!, ...(blank ? [""] : []), ...ordered.filter((l) => !l.startsWith("id:"))];
        const text = `---${eol}${comment.replace("\n", eol)}${front.join(eol)}${eol}---${eol}${body.join(eol)}`;
        return text;
      }),
    ),
  );

/** The lines of a file other than those of the given keys. */
const without = (text: string, keys: string[]) =>
  text
    .split(/(?<=\n)/)
    .filter((l) => !keys.some((k) => l.startsWith(`${k}:`)))
    .join("");

describe("a task file", () => {
  it("reads as a task, with its rule and dates as written", () => {
    const text = "---\nid: task_4k8h2c\ntitle: Check the tide tables for chapter 9\nstatus: open\ndue: 2026-12-05\nrepeat: every 2 weeks on Fri\npiece: sc_0d9wm4\nquote: \"the seventh pier\"\n---\nThe flood in [Ada](#char_7f3k2q)'s chapter needs a real spring tide.\n";
    expect(readTask(text)).toEqual({
      id: "task_4k8h2c",
      title: "Check the tide tables for chapter 9",
      status: "open",
      due: "2026-12-05",
      repeat: { every: "week", n: 2, on: ["fri"] },
      repeatText: "every 2 weeks on Fri",
      piece: "sc_0d9wm4",
      quote: "the seventh pier",
      body: "The flood in [Ada](#char_7f3k2q)'s chapter needs a real spring tide.\n",
    });
    expect(readTask('---\nid: task_m0rn1n\ndue: 2026-12-01\nrepeat: daily\nat: "07:30"\nremind: [at the time, the day before at 21:00]\n---\n')).toMatchObject({ at: 450, remind: [{ before: 0 }, { daysBefore: 1, at: 1260 }] });
    expect(readTask("---\nid: task_m0rn1n\ndue: 2026-12-01\nat: 07:30\nremind: 30 min before\n---\n")).toMatchObject({ at: 450, remind: [{ before: 30 }] });
    expect(readTask('---\nid: task_s3ss10\ndue: 2026-12-12\nat: "19:00 America/New_York"\nremind: 2 hours before\n---\n')).toMatchObject({ at: 1140, zone: "America/New_York" });
    expect(readTask('---\nid: task_s3ss10\ndue: 2026-12-12\nat: "19:00 Mars/Olympus"\n---\n')).toEqual({ error: "at isn't a time of day (HH:MM, and optionally a zone): 19:00 Mars/Olympus" });
    expect(readTask("---\nid: task_m0rn1n\ndue: 2026-12-01\nremind: 30 min before\n---\n")).toEqual({ error: '"30 min before" needs the task\'s time (at)' });
    expect(readTask("---\nid: task_4k8h2c\nrepeat: sometimes\ndue: 2026-12-05\n---\n")).toEqual({ error: "repeat isn't a rule Writer reads: sometimes" });
    expect(readTask("---\nid: task_4k8h2c\nrepeat: daily\n---\n")).toEqual({ error: "A repeating task needs a due day: its first occurrence" });
    expect(readTask("---\nid: task_4k8h2c\ndue: 2026-02-30\n---\n")).toEqual({ error: "due isn't a day (YYYY-MM-DD)" });
  });

  it("ticked done changes its status and done lines only, every other byte kept", () => {
    fc.assert(
      fc.property(taskFile, day, (text, on) => {
        expect("error" in readTask(text)).toBe(false);
        const ticked = setDone(text, on);
        const task = readTask(ticked);
        expect(task).toMatchObject({ status: "done", done: on });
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

  it("a tick appends one line, every byte before it kept, and reads back", () => {
    fc.assert(
      fc.property(fc.array(tick, { maxLength: 20 }), tick, (before, t) => {
        const log = before.reduce(appendTick, "");
        const after = appendTick(log, t);
        expect(after.startsWith(log === "" ? DONE_HEADER : log)).toBe(true);
        expect(after.split("\n").length - (log === "" ? DONE_HEADER : log).split("\n").length).toBe(1);
        const { ticks, bad } = readLog(after);
        expect(bad).toEqual([]);
        expect(ticks.get(t.task)?.has(t.on)).toBe(true);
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

  it("is read leniently: a line that isn't a tick is reported and skipped; the same tick twice counts once", () => {
    const { ticks, bad } = readLog(`${DONE_HEADER}- { task: task_4k8h2c, on: 2026-12-01 }\nnot a tick\n- { task: task_4k8h2c, on: 2026-12-01 }\n- { task: task_4k8h2c, on: 2026-02-30 }\n`);
    expect([...ticks.get("task_4k8h2c")!]).toEqual(["2026-12-01"]);
    expect(bad).toEqual([3, 5]);
  });

  describe("two devices ticking at once", () => {
    const dir = mkdtempSync(join(tmpdir(), "tasks-spike-"));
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
          const { ticks, bad } = readLog(merged);
          expect(bad).toEqual([]);
          for (const t of [...shared, ...phone, ...desktop]) expect(ticks.get(t.task)?.has(t.on)).toBe(true);
          return readFileSync(join(dir, "base"), "utf8") === base;
        }),
        { numRuns: 60 },
      );
    });
  });
});
