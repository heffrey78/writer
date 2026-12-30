import { describe, expect, it } from "vitest";
import { AHEAD_MS, changesTasks, MOST, phoneReminders, taskWord } from "../src/reminders/phone-reminders.ts";

const NOW = Date.UTC(2026, 11, 3, 12, 0);
const books = [
  { id: "estuary", title: "A Year at the Estuary", kind: "journal" },
  { id: "varn", title: "The Bridge at Varn", kind: "novel" },
];

describe("the phone's reminders (#313)", () => {
  it("hands over wall-clock times with the task's own time, its zone, the book and the kind's word", () => {
    const list = phoneReminders(
      [
        { book: "estuary", task: "task_m0rn1n", title: "Morning pages", occurrence: "2026-12-04", wall: "2026-12-04T07:00", instant: NOW + 3_600_000 },
        { book: "varn", task: "task_s3ss10", title: "Call with Ana", occurrence: "2026-12-05", wall: "2026-12-05T17:00", instant: NOW + 7_200_000, zone: "America/New_York" },
      ],
      books,
      new Map([
        ["estuary", [{ id: "task_m0rn1n", at: 7 * 60 + 30 }]],
        ["varn", [{ id: "task_s3ss10", at: 19 * 60 }]],
      ]),
      NOW,
    );
    expect(list).toEqual([
      { book: "estuary", task: "task_m0rn1n", occurrence: "2026-12-04", wall: "2026-12-04T07:00", due: "2026-12-04T07:30", title: "Morning pages", bookTitle: "A Year at the Estuary", word: "To do" },
      { book: "varn", task: "task_s3ss10", occurrence: "2026-12-05", wall: "2026-12-05T17:00", zone: "America/New_York", due: "2026-12-05T19:00", title: "Call with Ana", bookTitle: "The Bridge at Varn", word: "Task" },
    ]);
  });

  it("keeps a snooze as its instant, and a task with no time of its own without one", () => {
    const [snoozed] = phoneReminders([{ book: "estuary", task: "task_w4t3r0", title: "Water the plants", occurrence: "2026-12-03", wall: "2026-12-03T13:10", instant: NOW + 600_000, snoozed: true }], books, new Map([["estuary", [{ id: "task_w4t3r0" }]]]), NOW);
    expect(snoozed).toMatchObject({ until: NOW + 600_000, wall: "2026-12-03T13:10" });
    expect(snoozed).not.toHaveProperty("due");
  });

  it("leaves out what's more than 60 days ahead, and more than 200", () => {
    const one = (i: number, instant: number) => ({ book: "varn", task: `task_${String(i).padStart(6, "0")}`, title: "T", occurrence: "2026-12-04", wall: "2026-12-04T07:00", instant });
    expect(phoneReminders([one(1, NOW + AHEAD_MS), one(2, NOW + AHEAD_MS + 1)], books, new Map(), NOW).map((r) => r.task)).toEqual(["task_000001"]);
    expect(phoneReminders(Array.from({ length: 250 }, (_, i) => one(i, NOW + i)), books, new Map(), NOW)).toHaveLength(MOST);
  });

  it("names tasks in each kind's words", () => {
    expect(["journal", "campaign", "recipes", "novel", "nonfiction", undefined].map(taskWord)).toEqual(["To do", "To do", "To do", "Task", "Task", "Task"]);
  });

  it("follows the requests that change a task, and not its prose or the reads", () => {
    expect(changesTasks("/api/novels/varn/tasks", "POST")).toBe(true);
    expect(changesTasks("/api/novels/varn/tasks/task_m0rn1n", "PATCH")).toBe(true);
    expect(changesTasks("/api/novels/varn/tasks/task_m0rn1n/tick", "POST")).toBe(true);
    expect(changesTasks("/api/novels/varn/tasks?today=2026-12-03", "GET")).toBe(false);
    expect(changesTasks("/api/novels/varn/tasks", undefined)).toBe(false);
    expect(changesTasks("/api/novels/varn/files/tasks/morning-pages.md", "PUT")).toBe(false);
    expect(changesTasks("/api/novels/varn/notes", "POST")).toBe(false);
  });
});
