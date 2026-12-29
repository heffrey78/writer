import { parseRule, type Task, type TaskTick } from "@writer/core";
import { describe, expect, it } from "vitest";
import { toDosIn } from "../src/web/to-dos.ts";

/** The calendar's to-dos (#479): which days each is on. */

const task = (id: string, more: Partial<Task> = {}): Task => ({ id, title: id, status: "open", entries: [], body: "", bodyLine: 1, file: `tasks/${id}.md`, ...more });
const on = (tasks: Task[], ticks: Parameters<typeof toDosIn>[0]["ticks"] = {}, month = "2026-10", today = "2026-10-14") =>
  [...toDosIn({ tasks, ticks }, month, today)].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => `${day.slice(8)}: ${list.map((t) => `${t.task.id}${t.ticked ? " ticked" : ""}${t.overdue ? " overdue" : ""}`).join(", ")}`);

describe("the calendar's to-dos", () => {
  it("puts a one-off on its due day, ticked, overdue or to come; none that's cancelled, undated or in another month", () => {
    expect(
      on([
        task("late", { due: "2026-10-02" }),
        task("done", { due: "2026-10-02", status: "done", done: "2026-10-05" }),
        task("last", { due: "2026-10-31" }),
        task("cancelled", { due: "2026-10-20", status: "dropped" }),
        task("any-time"),
        task("november", { due: "2026-11-01" }),
      ]),
    ).toEqual(["02: done ticked, late overdue", "31: last"]);
  });

  it("puts a repeating one on its ticked days, the one to do now and those to come, not those missed or skipped", () => {
    const pages = task("pages", { due: "2026-10-01", repeat: parseRule("on mon, wed, fri")!, until: "2026-10-24" });
    const tick = (on: string, more: Partial<TaskTick> = {}): TaskTick => ({ task: "pages", on, line: 1, ...more });
    const ticks = { pages: [tick("2026-10-05"), tick("2026-10-07", { skipped: true }), tick("2026-10-19")] };
    // On a Tuesday, Monday's is still to do; the 9th was missed.
    expect(on([pages], ticks, "2026-10", "2026-10-13")).toEqual(["05: pages ticked", "12: pages overdue", "14: pages", "16: pages", "19: pages ticked", "21: pages", "23: pages"]);
    // A month past has only what was ticked; an ended series too.
    expect(on([pages], ticks, "2026-10", "2026-12-01")).toEqual(["05: pages ticked", "19: pages ticked", "23: pages overdue"]);
    expect(on([{ ...pages, status: "done" }], ticks)).toEqual(["05: pages ticked", "19: pages ticked"]);
  });

  it("orders a day by time, those without one last, and knows each month's length", () => {
    expect(on([task("b", { due: "2026-10-20" }), task("a", { due: "2026-10-20", at: 900 }), task("c", { due: "2026-10-20", at: 450 })])).toEqual(["20: c, a, b"]);
    const daily = task("daily", { due: "2024-01-01", repeat: parseRule("daily")! });
    for (const [month, days] of [["2024-02", 29], ["2026-02", 28], ["2026-04", 30], ["2026-12", 31]] as const) expect(on([daily], {}, month, "2024-01-01")).toHaveLength(days);
  });
});
