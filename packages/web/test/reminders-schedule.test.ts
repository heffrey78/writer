import type { ShelfReminder } from "@writer/client";
import { formatTime, parseAt, parseRemind, parseRule, toInstant, upcoming, type Timed } from "@writer/core";
import { describe, expect, it } from "vitest";
import { missedWhileClosed, reminderText, shellSchedule, snoozeUntil, taskWord, whenText, withBooks } from "../src/reminders/schedule.ts";

/** The engine's shelf reminders for one task, as /api/tasks/reminders gives them (core's upcoming, with the occurrence's time). */
function shelf(fields: { due: string; repeat?: string; at: string; remind: string[] }, now: number, zone: string, limit = 3): ShelfReminder[] {
  const at = parseAt(fields.at)!;
  const task: Timed = { status: "open", due: fields.due, ...(fields.repeat ? { repeat: parseRule(fields.repeat)! } : {}), at: at.time, ...(at.zone ? { zone: at.zone } : {}), remind: fields.remind.map((r) => parseRemind(r)!) };
  return upcoming(task, new Set(), now, zone, limit).map((r) => ({
    book: "lib_j0urn1",
    task: "task_m0rn1n",
    title: "Morning pages",
    ...r,
    due: toInstant(`${r.occurrence}T${formatTime(at.time)}`, at.zone ?? zone),
    ...(fields.repeat ? { repeats: true as const } : {}),
  }));
}

const BOOKS = new Map([["lib_j0urn1", { title: "A Year at the Estuary", kind: "journal" }]]);
const at = (iso: string) => Date.parse(iso);

describe("the desktop's reminders, as the shell is handed them", () => {
  it("says the task, the book and the time, in the kind's words", () => {
    expect(taskWord("journal")).toBe("To do");
    expect(taskWord("campaign")).toBe("To do");
    expect(taskWord("recipes")).toBe("To do");
    expect(taskWord("novel")).toBe("Tasks");
    expect(taskWord("nonfiction")).toBe("Tasks");
    const now = at("2026-12-03T06:00:00Z"); // 07:00 in Stockholm
    const [r] = withBooks([{ book: "lib_j0urn1", task: "task_m0rn1n", title: "Morning pages", occurrence: "2026-12-03", wall: "2026-12-03T07:30", instant: at("2026-12-03T06:30:00Z"), due: at("2026-12-03T06:30:00Z"), repeats: true }], BOOKS);
    expect(reminderText(r!, "Europe/Stockholm", now, "en-GB")).toEqual({ title: "To do: Morning pages", body: "A Year at the Estuary · 07:30" });
    expect(shellSchedule([r!], "Europe/Stockholm", now, "en-GB")).toEqual([
      { id: "lib_j0urn1/task_m0rn1n/2026-12-03/1796279400000", at: r!.instant, title: "To do: Morning pages", body: "A Year at the Estuary · 07:30", book: "lib_j0urn1", task: "task_m0rn1n", data: r },
    ]);
    // A book no longer on the shelf has none.
    expect(withBooks([{ ...r!, book: "lib_g0ne00" }], BOOKS)).toEqual([]);
  });

  it("shows the day when it isn't today, and only the day for a task without a time", () => {
    const now = at("2026-12-03T06:00:00Z");
    expect(whenText({ occurrence: "2026-12-04", due: at("2026-12-04T06:30:00Z") }, "Europe/Stockholm", now, "en-GB")).toBe("tomorrow 07:30");
    expect(whenText({ occurrence: "2026-12-05", due: at("2026-12-05T06:30:00Z") }, "Europe/Stockholm", now, "en-GB")).toBe("Sat 5 Dec 07:30");
    expect(whenText({ occurrence: "2026-12-03" }, "Europe/Stockholm", now, "en-GB")).toBe("today");
  });

  it("hands over the same file's reminders at each zone's own clock, in several zones", () => {
    const task = { due: "2026-12-01", repeat: "daily", at: "07:30", remind: ["at the time"] };
    const now = at("2026-12-03T00:00:00Z");
    for (const [zone, first] of [
      ["Europe/Stockholm", "2026-12-03T06:30:00.000Z"],
      ["America/New_York", "2026-12-03T12:30:00.000Z"],
      ["Australia/Sydney", "2026-12-03T20:30:00.000Z"],
      ["Asia/Kolkata", "2026-12-03T02:00:00.000Z"],
    ] as const) {
      const handed = shellSchedule(withBooks(shelf(task, now, zone), BOOKS), zone, now, "en-GB");
      expect(new Date(handed[0]!.at).toISOString()).toBe(first);
      expect(handed[0]!.body).toBe("A Year at the Estuary · 07:30");
    }
  });

  it("through a night the clock skips, the time moves on by the jump; through one it repeats, it fires once, the first time", () => {
    const task = { due: "2026-03-01", repeat: "daily", at: "02:30", remind: ["at the time"] };
    const spring = shellSchedule(withBooks(shelf(task, at("2026-03-28T12:00:00Z"), "Europe/Stockholm"), BOOKS), "Europe/Stockholm", at("2026-03-28T12:00:00Z"), "en-GB");
    // 29 March: 02:00 jumps to 03:00, so 02:30 comes at 03:30 (01:30 UTC).
    expect(spring.map((r) => new Date(r.at).toISOString())).toEqual(["2026-03-29T01:30:00.000Z", "2026-03-30T00:30:00.000Z", "2026-03-31T00:30:00.000Z"]);
    expect(spring[0]!.body).toBe("A Year at the Estuary · 03:30");
    const autumn = shellSchedule(withBooks(shelf(task, at("2026-10-24T12:00:00Z"), "Europe/Stockholm"), BOOKS), "Europe/Stockholm", at("2026-10-24T12:00:00Z"), "en-GB");
    // 25 October: 03:00 goes back to 02:00, so 02:30 happens twice; it fires at the first (00:30 UTC).
    expect(autumn.map((r) => new Date(r.at).toISOString())).toEqual(["2026-10-25T00:30:00.000Z", "2026-10-26T01:30:00.000Z", "2026-10-27T01:30:00.000Z"]);
    expect(new Set(autumn.map((r) => r.id)).size).toBe(3);
  });

  it("after a change of zone, the same task reminds at the new zone's clock, and a zoned task at its own zone's instant, shown in the device's time", () => {
    const now = at("2026-12-03T00:00:00Z");
    const daily = { due: "2026-12-01", repeat: "daily", at: "07:30", remind: ["at the time"] };
    const before = shellSchedule(withBooks(shelf(daily, now, "Europe/Stockholm"), BOOKS), "Europe/Stockholm", now, "en-GB");
    const after = shellSchedule(withBooks(shelf(daily, now, "America/New_York"), BOOKS), "America/New_York", now, "en-GB");
    expect(before[0]!.at).not.toBe(after[0]!.at);
    expect([before[0]!.body, after[0]!.body]).toEqual(["A Year at the Estuary · 07:30", "A Year at the Estuary · 07:30"]);

    const call = { due: "2026-12-03", at: "15:00 America/New_York", remind: ["at the time"] };
    const inStockholm = shellSchedule(withBooks(shelf(call, now, "Europe/Stockholm"), BOOKS), "Europe/Stockholm", now, "en-GB");
    const inTokyo = shellSchedule(withBooks(shelf(call, now, "Asia/Tokyo"), BOOKS), "Asia/Tokyo", now, "en-GB");
    expect(inStockholm[0]!.at).toBe(at("2026-12-03T20:00:00Z"));
    expect(inTokyo[0]!.at).toBe(inStockholm[0]!.at);
    expect(inStockholm[0]!.body).toBe("A Year at the Estuary · 21:00");
    expect(inTokyo[0]!.body).toBe("A Year at the Estuary · 05:00");
  });

  it("hands over only what's still to come, soonest first, and lists what passed while Writer was closed", () => {
    const now = at("2026-12-03T12:00:00Z");
    const r = (instant: string): ShelfReminder => ({ book: "lib_j0urn1", task: "task_m0rn1n", title: "Morning pages", occurrence: instant.slice(0, 10), wall: "", instant: at(instant) });
    const list = withBooks([r("2026-12-04T06:30:00Z"), r("2026-12-03T06:30:00Z"), r("2026-12-02T06:30:00Z")], BOOKS);
    expect(shellSchedule(list, "UTC", now).map((x) => x.at)).toEqual([at("2026-12-04T06:30:00Z")]);
    expect(missedWhileClosed(list, now).map((x) => x.instant)).toEqual([at("2026-12-03T06:30:00Z"), at("2026-12-02T06:30:00Z")]);
  });

  it("snoozes for 10 minutes, an hour, or till this time tomorrow on the device's clock, across a jump too", () => {
    const now = at("2026-03-28T08:15:00Z"); // 09:15 in Stockholm, the day before the clock jumps
    expect(snoozeUntil("10m", now, "Europe/Stockholm")).toBe(now + 600_000);
    expect(snoozeUntil("1h", now, "Europe/Stockholm")).toBe(now + 3_600_000);
    expect(new Date(snoozeUntil("tomorrow", now, "Europe/Stockholm")).toISOString()).toBe("2026-03-29T07:15:00.000Z");
  });
});
