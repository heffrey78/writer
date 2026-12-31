import { loadBook, memorySource } from "@writer/core";
import { describe, expect, it } from "vitest";
import "@writer/kinds";
import { eventsIn } from "../src/web/events.ts";

/** The calendar's events (#535): which days each is on. */

const event = (name: string, when: string, duration = "") => [`index/events/${name}.md`, `---\nid: ev_${name}\nname: ${name}\n${when && `when: ${when}\n`}${duration && `duration: ${duration}\n`}---\n`];
async function on(events: string[][], month = "2026-10", manifest = "") {
  const book = await loadBook(memorySource({ "book.yaml": `schema_version: 4\nkind: journal\nid: jn_t3st00\ntitle: Days\n${manifest}`, ...Object.fromEntries(events) }));
  const { days, sometime, count } = eventsIn(book, month);
  return { days: [...days].map(([day, list]) => `${day.slice(8)}: ${list.map((e) => `${e.first < day ? "…" : e.time ? `${e.time} ` : ""}${e.entry.name}`).join(", ")}`), sometime: sometime.map((e) => e.name), count };
}

describe("the calendar's events", () => {
  it("puts one on its day, those without a time first, then by it; none undated or in another month", async () => {
    expect(await on([event("late", "{ at: 2026-10-16T18:30 }"), event("early", "{ at: 2026-10-16T09:00 }"), event("anytime", "{ at: 2026-10-16 }"), event("last", "{ at: 2026-10-31T23:59 }"), event("undated", ""), event("november", "{ at: 2026-11-01 }")])).toEqual({
      days: ["16: anytime, 09:00 early, 18:30 late", "31: 23:59 last"],
      sometime: [],
      count: 4,
    });
  });

  it("puts one of several days on each, begun ones first", async () => {
    expect((await on([event("trip", "{ at: 2026-10-10 }", "P3D"), event("lunch", "{ at: 2026-10-11 }")])).days).toEqual(["10: trip", "11: …trip, lunch", "12: …trip"]);
    // Two days from nine in the morning are two days, not three.
    expect((await on([event("course", "{ at: 2026-10-10T09:00 }", "P2D")])).days).toEqual(["10: 09:00 course", "11: …course"]);
  });

  it("puts one of hours on the days it touches: past midnight on two, ending at it on one", async () => {
    expect((await on([event("party", "{ at: 2026-10-10T22:00 }", "PT4H")])).days).toEqual(["10: 22:00 party", "11: …party"]);
    expect((await on([event("film", "{ at: 2026-10-10T22:00 }", "PT2H")])).days).toEqual(["10: 22:00 film"]);
  });

  it("carries one across months, counted once in each, and only its days in the month", async () => {
    const trip = [event("trip", "{ at: 2026-09-29 }", "P1W")];
    expect(await on(trip, "2026-09")).toEqual({ days: ["29: trip", "30: …trip"], sometime: [], count: 1 });
    expect(await on(trip)).toEqual({ days: ["01: …trip", "02: …trip", "03: …trip", "04: …trip", "05: …trip"], sometime: [], count: 1 });
    expect((await on([event("years", "{ at: 2020-02-01 }", "P50Y")], "2028-02")).days).toHaveLength(29);
  });

  it("keeps one known by its month apart, and leaves out one known by its year", async () => {
    expect(await on([event("move", "{ at: 2026-10 }"), event("year", '{ at: "2026" }'), event("next", "{ at: 2026-11 }")])).toEqual({ days: [], sometime: ["move"], count: 1 });
  });

  it("places a numbered day by Day 1's date, and not without one", async () => {
    const day = [event("third", '{ day: 3, time: "08:15" }')];
    expect((await on(day, "2026-10", "calendar:\n  start: 2026-10-10\n")).days).toEqual(["12: 08:15 third"]);
    expect((await on(day)).days).toEqual([]);
  });
});
