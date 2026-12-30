import type { AgendaItem, TaskList } from "@writer/client";
import { kindByKey, parseRule, vocabulary, type Task } from "@writer/core";
import "@writer/kinds";
import { describe, expect, it } from "vitest";
import { dayHeading, dayWords, dueCount, itemDetails, listsOf, rowDetails, shelfRows, taskTitle, timeOf } from "../src/tasks/lists.ts";

/** The Tasks page's lists (D26, #307), on fixed days: Now ordered by time, Next by day, Any time. */

const task = (id: string, fields: Partial<Task> = {}): Task => ({ id, status: "open", entries: [], body: "", bodyLine: 1, file: `tasks/${id}.md`, ...fields });
const list = (tasks: Task[], agenda: { now?: AgendaItem[]; next?: AgendaItem[]; anyTime?: string[] }): Pick<TaskList, "tasks" | "agenda"> => ({ tasks, agenda: { now: [], next: [], anyTime: [], ...agenda } });

describe("the Tasks page's lists", () => {
  const today = "2026-12-03";
  const tasks = [
    task("task_aaaaaa", { title: "Morning pages", due: "2026-12-01", repeat: parseRule("daily")!, at: 7 * 60 + 30 }),
    task("task_bbbbbb", { title: "Call the archive", due: "2026-12-02" }),
    task("task_cccccc", { title: "Session prep", due: "2026-12-03", at: 6 * 60 }),
    task("task_dddddd", { title: "Write the blurb" }),
    task("task_eeeeee", { title: "Ticked today", due: "2026-12-03", status: "done", done: today }),
  ];
  const lists = listsOf(
    list(tasks, {
      now: [
        { task: "task_aaaaaa", day: today, missed: 2 },
        { task: "task_bbbbbb", day: "2026-12-02", overdue: true },
        { task: "task_cccccc", day: today },
        { task: "task_eeeeee", day: today, ticked: true },
      ],
      next: [
        { task: "task_aaaaaa", day: "2026-12-04" },
        { task: "task_aaaaaa", day: "2026-12-05", ticked: true },
        { task: "task_cccccc", day: "2026-12-05" },
      ],
      anyTime: ["task_dddddd", "task_gone00"],
    }),
    "Europe/London",
  );

  it("orders Now by time of day, those without one after, by day", () => {
    expect(lists.now.map((r) => [taskTitle(r.task), r.time])).toEqual([
      ["Session prep", "06:00"],
      ["Morning pages", "07:30"],
      ["Call the archive", undefined],
      ["Ticked today", undefined],
    ]);
  });

  it("groups Next by day, each day by time", () => {
    expect(lists.next.map((g) => [g.day, g.rows.map((r) => r.task.id)])).toEqual([
      ["2026-12-04", ["task_aaaaaa"]],
      ["2026-12-05", ["task_cccccc", "task_aaaaaa"]],
    ]);
    expect(dayHeading("2026-12-04", today)).toBe("Tomorrow");
    expect(dayHeading("2026-12-05", today)).toMatch(/Saturday,? 5 December/);
  });

  it("lists Any time's tasks, leaving out one that's gone", () => {
    expect(lists.anyTime.map((r) => r.task.id)).toEqual(["task_dddddd"]);
  });

  it("says what's overdue, what's missed and how a task repeats", () => {
    const [, pages, archive] = lists.now;
    expect(rowDetails(pages!, today)).toEqual(["2 missed", "Repeats daily"]);
    expect(rowDetails(archive!, today)).toEqual(["Overdue: due yesterday"]);
    expect(dayWords(today, today)).toBe("today");
    expect(dayWords("2026-12-04", today)).toBe("tomorrow");
  });

  it("names an untitled task by its first words", () => {
    expect(taskTitle(task("task_ffffff", { body: "Ring Ada about the mill, and the dates of the flood.\n" }))).toBe("Ring Ada about the mill, and…");
  });
});

describe("a task's time", () => {
  it("is the wall clock's wherever the device is, with no zone", () => {
    expect(timeOf({ at: 7 * 60 + 30 }, "2026-12-03", "Asia/Tokyo")).toEqual({ label: "07:30", minutes: 450 });
  });

  it("is its place's and the device's own when it's fixed to a zone", () => {
    // 19:00 in New York in December is 00:00 the next day in London, 01:00 in Paris.
    expect(timeOf({ at: 19 * 60, zone: "America/New_York" }, "2026-12-03", "Europe/Paris")).toEqual({ label: "19:00 New York (01:00 here, the next day)", minutes: 1500 });
    expect(timeOf({ at: 9 * 60, zone: "America/New_York" }, "2026-12-03", "Europe/Paris")).toEqual({ label: "09:00 New York (15:00 here)", minutes: 900 });
    expect(timeOf({ at: 9 * 60, zone: "America/New_York" }, "2026-12-03", "America/New_York")).toEqual({ label: "09:00 New York", minutes: 540 });
  });

  it("orders a zoned task in Now by the device's clock", () => {
    const zoned = task("task_zzzzzz", { title: "Call", due: "2026-12-03", at: 9 * 60, zone: "America/New_York" });
    const early = task("task_yyyyyy", { title: "Pages", due: "2026-12-03", at: 10 * 60 });
    const { now } = listsOf(list([zoned, early], { now: [{ task: zoned.id, day: "2026-12-03" }, { task: early.id, day: "2026-12-03" }] }), "Europe/Paris");
    expect(now.map((r) => r.task.title)).toEqual(["Pages", "Call"]);
  });
});

describe("each kind's words for tasks", () => {
  it("is Tasks for the Novel and Non-fiction, To do for the Journal, the Campaign and the Recipe book, with their headings", () => {
    const said = (key: string) => {
      const w = vocabulary(kindByKey(key));
      return [w.task.Many, w.task.a, w.now, w.next];
    };
    expect(said("novel")).toEqual(["Tasks", "a task", "Now", "Next"]);
    expect(said("nonfiction")).toEqual(["Tasks", "a task", "Now", "Next"]);
    expect(said("journal")).toEqual(["To do", "a to-do", "Today", "Coming up"]);
    expect(said("campaign")).toEqual(["To do", "a to-do", "Before the next session", "Later"]);
    expect(said("recipes")).toEqual(["To do", "a to-do", "Now", "Next"]);
  });
});

describe("what's due on the shelf (#308)", () => {
  const today = "2026-12-03";
  const due = {
    now: [
      { task: "task_aaaaaa", day: today, title: "Morning pages", repeats: true as const, at: 7 * 60 + 30, missed: 2 },
      { task: "task_bbbbbb", day: "2026-12-02", title: "Call the archive", overdue: true as const },
      { task: "task_cccccc", day: today, title: "Call the printer", at: 9 * 60, zone: "America/New_York" },
      { task: "task_dddddd", day: today, title: "Ticked today", ticked: true as const },
    ],
  };

  it("counts what's left to tick in each kind's words, and nothing when there's none", () => {
    const count = (key: string, d: typeof due) => dueCount(d, vocabulary(kindByKey(key)));
    expect(count("journal", due)).toBe("3 to do today");
    expect(count("novel", due)).toBe("3 tasks now");
    expect(count("campaign", { now: due.now.slice(0, 1) })).toBe("1 to-do before the next session");
    expect(count("journal", { now: due.now.slice(3) })).toBeUndefined();
    expect(dueCount(undefined, vocabulary(kindByKey("journal")))).toBeUndefined();
  });

  it("orders a book's by the device's clock, those without a time after, and says what's overdue or missed", () => {
    const rows = shelfRows(due, "Europe/Paris");
    expect(rows.map((r) => [r.item.title, r.time])).toEqual([
      ["Morning pages", "07:30"],
      ["Call the printer", "09:00 New York (15:00 here)"],
      ["Call the archive", undefined],
      ["Ticked today", undefined],
    ]);
    expect(itemDetails(rows[0]!.item, today)).toEqual(["2 missed"]);
    expect(itemDetails(rows[2]!.item, today)).toEqual(["Overdue: due yesterday"]);
  });
});
