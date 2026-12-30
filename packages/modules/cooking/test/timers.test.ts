import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clockText, endedAgo, inOrder, oneMore, readTimers, secondsLeft, timesIn, timeText, type Timer } from "../src/core/index.ts";

/** Timers from the times a step names (#496): read from its words, and kept as the instant they end. */

const M = 60;
const H = 3600;

describe("the times in a step", () => {
  it.each<[string, number[]]>([
    ["Simmer for 25 minutes.", [25 * M]],
    ["Roast for 1 hour 30 minutes, then rest it.", [90 * M]],
    ["1 hour and 15 minutes", [75 * M]],
    ["1 hr, 5 min and 30 sec", [65 * M + 30]],
    ["1h 5m", [65 * M]],
    ["1h30, or until done", [90 * M]],
    ["1½ hours", [90 * M]],
    ["1 1/2 hours", [90 * M]],
    ["1.5 hours", [90 * M]],
    ["30 secs", [30]],
    ["Leave a 10-minute rest", [10 * M]],
    // A range starts at its shorter time.
    ["20-25 minutes", [20 * M]],
    ["20 – 25 mins", [20 * M]],
    ["25 to 30 minutes, until tender", [25 * M]],
    ["45 minutes to 1 hour", [45 * M]],
    ["1 hour to 1 hour 15 minutes", [H]],
    ["1 hour 15-20 minutes", [75 * M]],
    // In words.
    ["for five minutes", [5 * M]],
    ["Two or three minutes a side", [2 * M]],
    ["Stir for a minute", [M]],
    ["half an hour, or an hour and a half", [30 * M, 90 * M]],
    // Each once, in order.
    ["Fry 2 minutes, turn, and fry 2 minutes more. Rest 5 minutes.", [2 * M, 5 * M]],
  ])("%s", (text, seconds) => {
    expect(timesIn(text)).toEqual(seconds);
  });

  it.each([
    "Heat the oven to 200°C (180°C fan, gas 6).",
    "Heat to 350 F and add 1.5 l stock.",
    "Best made on 12 December, 2 days ahead.",
    "Marinate for 48 hours.",
    "0 minutes",
    "Slice the minute steaks.",
    "Cook for a few minutes.",
    "2 m of string",
    "Serves 6, in 2 halves.",
    "",
  ])("isn't one: %s", (text) => {
    expect(timesIn(text)).toEqual([]);
  });

  it("are read from anything without failing, and read back from how they're said", () => {
    fc.assert(fc.property(fc.array(fc.constantFrom("1", "½", " ", "-", "to", "an", "half", "hour", "minutes", "and", "a", "h", "m", "/", ".", ",", "ten", "é"), { maxLength: 14 }).map((p) => p.join("")), (text) => timesIn(text).every((s) => s > 0 && s <= 24 * H)));
    fc.assert(fc.property(fc.integer({ min: 1, max: 24 * H }), (s) => {
      expect(timesIn(`Bake for ${timeText(s)}.`)).toEqual([s]);
    }));
  });
});

describe("a timer", () => {
  const timer: Timer = { id: "t1", recipe: "rcp_st3w01", step: 3, text: "Simmer.", seconds: 25 * M, ends: 1_000_000 };

  it("says what's left from the instant it ends, and how long ago that was", () => {
    expect([999_999, 1_000_000, 1_500_000, 940_000, 0].map((now) => secondsLeft(timer, now))).toEqual([1, 0, 0, 60, 1000]);
    expect([0, 7, 60, 1499, 3900].map(clockText)).toEqual(["0:00", "0:07", "1:00", "24:59", "1:05:00"]);
    expect([0, 59, 60, 12 * M, 125 * M, 30 * H].map((s) => endedAgo(timer, 1_000_000 + s * 1000))).toEqual([undefined, undefined, "1 minute ago", "12 minutes ago", "2 hours 5 minutes ago", "more than a day ago"]);
  });

  it("is given one more minute from now, and comes in the order it ends", () => {
    expect(oneMore(timer, 5_000_000)).toEqual({ ...timer, ends: 5_060_000 });
    const sooner = { ...timer, id: "t2", ends: 5 };
    expect(inOrder([timer, sooner]).map((t) => t.id)).toEqual(["t2", "t1"]);
  });

  it("is read from what was kept, anything else left out", () => {
    expect(readTimers(JSON.stringify([timer, null, 7, { ...timer, ends: "soon" }, { ...timer, more: true }]))).toEqual([timer, timer]);
    expect([null, "", "{", "7", "{}"].map(readTimers)).toEqual([[], [], [], [], []]);
  });
});
