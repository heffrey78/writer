import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { dayNumber, dayWord, weekdayIndex } from "../src/index.ts";

/*
 * A quick add's day word (#367): a title's last word read as its due day, from a today passed in. The
 * property test makes today in a time zone from an instant, as the device does, and checks the day
 * the word gives counts from it, whatever the zone.
 */

// Wednesday 16 December 2026.
// A title with no day word at its end, and not ending in "on", which a weekday after it would take.
const title = fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,20}[a-z]$/).filter((t) => dayWord(t, "2026-12-16").due === undefined && !/\son$/i.test(t));

const TODAY = "2026-12-16";

describe("dayWord", () => {
  it("reads today, tomorrow and a weekday at the end, and takes the word out of the title", () => {
    expect(dayWord("Post the letters today", TODAY)).toEqual({ title: "Post the letters", due: "2026-12-16", word: "today" });
    expect(dayWord("Post the letters tomorrow", TODAY)).toEqual({ title: "Post the letters", due: "2026-12-17", word: "tomorrow" });
    expect(dayWord("Buy seed Friday", TODAY)).toEqual({ title: "Buy seed", due: "2026-12-18", word: "Friday" });
    expect(dayWord("Call Ann on mon", TODAY)).toEqual({ title: "Call Ann", due: "2026-12-21", word: "on mon" });
    expect(dayWord("Ring the vet TOMORROW.", TODAY)).toEqual({ title: "Ring the vet", due: "2026-12-17", word: "TOMORROW" });
    expect(dayWord("Sweep the yard thurs  ", TODAY)).toEqual({ title: "Sweep the yard", due: "2026-12-17", word: "thurs" });
  });

  it("takes a weekday as the next one after today: today's own is a week on", () => {
    expect(dayWord("Water the ferns wednesday", TODAY).due).toBe("2026-12-23");
    expect(dayWord("Water the ferns tue", TODAY).due).toBe("2026-12-22");
    expect(dayWord("Water the ferns thursday", TODAY).due).toBe("2026-12-17");
    // Across a year's end.
    expect(dayWord("Shop for New Year fri", "2026-12-31").due).toBe("2027-01-01");
  });

  it("leaves a title without a day word at its end as it is", () => {
    for (const title of ["Post the letters", "Today's list", "tomorrow", "Plan Monday's walk", "Work on", "Read on today", "Ask about Sunday school", "", "   "]) {
      expect(dayWord(title, TODAY)).toEqual({ title });
    }
  });

  it("counts from the device's today in any time zone, never from a clock of its own", () => {
    const zones = Intl.supportedValuesOf("timeZone");
    const words = [
      ["today", 0],
      ["tomorrow", 1],
    ] as const;
    fc.assert(
      fc.property(fc.integer({ min: Date.UTC(1990, 0, 1), max: Date.UTC(2090, 0, 1) }), fc.constantFrom(...zones), fc.constantFrom("today", "tomorrow", "mon", "Tuesday", "wed", "thu", "Friday", "sat", "sunday"), title, (instant, timeZone, said, title) => {
        // The device's date in its zone, as todayOf gives it there.
        const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
        const today = parts.slice(0, 10);
        const read = dayWord(`${title} ${said}`, today);
        expect(read.title).toBe(title);
        const ahead = dayNumber(read.due!) - dayNumber(today);
        const fixed = words.find(([w]) => w === said);
        if (fixed) expect(ahead).toBe(fixed[1]);
        else {
          expect(ahead).toBeGreaterThanOrEqual(1);
          expect(ahead).toBeLessThanOrEqual(7);
          expect(weekdayIndex(dayNumber(read.due!))).toBe(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].indexOf(said.toLowerCase().slice(0, 3)));
        }
        // The title alone is left as it is.
        expect(dayWord(title, today)).toEqual({ title });
      }),
    );
  });
});
