import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { dayNumber, dayOf, formatRule, lastOnOrBefore, MISSED_CAP, nextOnOrAfter, occurrences, occursOn, parseRule, standing, todayOf, WEEKDAYS, type Day, type Rule } from "../src/recurrence.ts";

/*
 * A repeating task's rule (D26, #305). The fast paths (nextOnOrAfter, lastOnOrBefore) are checked
 * against the plain definition (occursOn, walked a day at a time), and the whole thing against
 * several time zones, since a series must fall on the same days on every device.
 */

// 1900 to 2199: past every Gregorian leap-year exception that matters (1900, 2000, 2100).
const LO = dayNumber("1900-01-01");
const HI = dayNumber("2199-12-31");
const day = fc.integer({ min: LO, max: HI }).map(dayOf);
const weekdays = fc.uniqueArray(fc.constantFrom(...WEEKDAYS), { maxLength: 7 });
const rule: fc.Arbitrary<Rule> = fc.oneof(
  fc.integer({ min: 1, max: 60 }).map((n) => ({ every: "day" as const, n })),
  fc.record({ n: fc.integer({ min: 1, max: 8 }), on: weekdays }).map(({ n, on }) => ({ every: "week" as const, n, on: WEEKDAYS.filter((w) => on.includes(w)) })),
  fc.integer({ min: 1, max: 24 }).map((n) => ({ every: "month" as const, n })),
);
/** How far apart two occurrences can be, at most: the brute force walks this far. */
const span = (r: Rule) => (r.every === "day" ? r.n : r.every === "week" ? 7 * r.n + 7 : 31 * (r.n + 1));
const plus = (d: Day, n: number) => dayOf(dayNumber(d) + n);

function bruteNext(r: Rule, start: Day, from: Day, until?: Day): Day | undefined {
  const s = Math.max(dayNumber(start), dayNumber(from));
  for (let d = s; d <= s + span(r); d++) if (occursOn(r, start, dayOf(d), until)) return dayOf(d);
  return undefined;
}
function bruteLast(r: Rule, start: Day, to: Day, until?: Day): Day | undefined {
  for (let d = dayNumber(to); d >= Math.max(dayNumber(start), dayNumber(to) - span(r)); d--) if (occursOn(r, start, dayOf(d), until)) return dayOf(d);
  return undefined;
}

describe("days without a clock", () => {
  it("agrees with the calendar's own arithmetic (Date.UTC as the reference) and round-trips", () => {
    fc.assert(
      fc.property(fc.integer({ min: dayNumber("1600-01-01"), max: dayNumber("2600-12-31") }), (n) => {
        const d = dayOf(n);
        expect(new Date(Date.UTC(1970, 0, 1 + n)).toISOString().slice(0, 10)).toBe(d);
        expect(dayNumber(d)).toBe(n);
      }),
      { numRuns: 2000 },
    );
  });

  it("refuses what isn't a day", () => {
    for (const bad of ["2026-02-29", "2100-02-29", "2026-13-01", "2026-04-31", "26-01-01", "2026-1-1", ""]) expect(() => dayNumber(bad)).toThrow();
    expect(dayNumber("2000-02-29") - dayNumber("2000-02-28")).toBe(1);
  });
});

describe("next and last occurrence", () => {
  it("the next occurrence is the first day on or after, by the definition", () => {
    fc.assert(
      fc.property(rule, day, fc.integer({ min: -400, max: 4000 }), fc.option(fc.integer({ min: 0, max: 3000 }), { nil: undefined }), (r, start, offset, end) => {
        const from = plus(start, offset);
        const until = end === undefined ? undefined : plus(start, end);
        const next = nextOnOrAfter(r, start, from, until);
        expect(next).toBe(bruteNext(r, start, from, until));
        if (next !== undefined) {
          expect(next >= from && next >= start).toBe(true);
          expect(occursOn(r, start, next, until)).toBe(true);
        }
      }),
      { numRuns: 1500 },
    );
  });

  it("the last occurrence is the latest day on or before, by the definition", () => {
    fc.assert(
      fc.property(rule, day, fc.integer({ min: -400, max: 4000 }), fc.option(fc.integer({ min: 0, max: 3000 }), { nil: undefined }), (r, start, offset, end) => {
        const to = plus(start, offset);
        const until = end === undefined ? undefined : plus(start, end);
        const capped = until !== undefined && until < to ? until : to;
        expect(lastOnOrBefore(r, start, to, until)).toBe(bruteLast(r, start, capped, until));
      }),
      { numRuns: 1500 },
    );
  });

  it("a series starts on its start day (or, on given weekdays, the first of them from it), and lists every day it falls on in a range", () => {
    fc.assert(
      fc.property(rule, day, fc.integer({ min: 0, max: 200 }), fc.integer({ min: 0, max: 120 }), (r, start, from, length) => {
        const first = nextOnOrAfter(r, start, start)!;
        expect(first === start || (r.every === "week" && r.on.length > 0 && dayNumber(first) - dayNumber(start) < 7)).toBe(true);
        const a = plus(start, from);
        const b = plus(a, length);
        const listed = occurrences(r, start, a, b);
        const walked: Day[] = [];
        for (let d = dayNumber(a); d <= dayNumber(b); d++) if (occursOn(r, start, dayOf(d))) walked.push(dayOf(d));
        expect(listed).toEqual(walked);
      }),
      { numRuns: 500 },
    );
  });
});

describe("the days a series falls on", () => {
  const list = (text: string, start: Day, count: number) => {
    const r = parseRule(text)!;
    const out: Day[] = [];
    for (let d = nextOnOrAfter(r, start, start); d !== undefined && out.length < count; d = nextOnOrAfter(r, start, plus(d, 1))) out.push(d);
    return out;
  };

  it("monthly on the 31st falls on each month's last day when it's shorter, and comes back to the 31st", () => {
    expect(list("monthly", "2027-01-31", 4)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(list("monthly", "2028-01-31", 2)).toEqual(["2028-01-31", "2028-02-29"]);
  });

  it("every 12 months from a leap day keeps to the 29th in leap years and the 28th between", () => {
    expect(list("every 12 months", "2024-02-29", 5)).toEqual(["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]);
  });

  it("on given weekdays, and every other week from the start's own week", () => {
    // 2026-12-01 is a Tuesday.
    expect(list("on mon, thu", "2026-12-01", 4)).toEqual(["2026-12-03", "2026-12-07", "2026-12-10", "2026-12-14"]);
    // Every other week counts from the first occurrence's week: Thursday the 3rd, then the week of the 14th.
    expect(list("every 2 weeks on mon, thu", "2026-12-01", 4)).toEqual(["2026-12-03", "2026-12-14", "2026-12-17", "2026-12-28"]);
    // From a Thursday, "every 2 weeks on mon" starts the next Monday, not the one after.
    expect(list("every 2 weeks on mon", "2026-12-03", 2)).toEqual(["2026-12-07", "2026-12-21"]);
    expect(list("weekly", "2026-12-01", 3)).toEqual(["2026-12-01", "2026-12-08", "2026-12-15"]);
  });

  it("every N days crosses months, years and leap days", () => {
    expect(list("every 3 days", "2028-02-27", 3)).toEqual(["2028-02-27", "2028-03-01", "2028-03-04"]);
    expect(list("daily", "2026-12-30", 3)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("an end day ends it", () => {
    expect(list("daily", "2026-12-01", 10).length).toBe(10);
    const r = parseRule("daily")!;
    expect(occurrences(r, "2026-12-01", "2026-12-01", "2026-12-31", "2026-12-03")).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(nextOnOrAfter(r, "2026-12-01", "2026-12-04", "2026-12-03")).toBeUndefined();
  });
});

describe("the rule as written", () => {
  it("reads back what it writes", () => {
    fc.assert(
      fc.property(rule, (r) => {
        expect(parseRule(formatRule(r))).toEqual(r);
        expect(formatRule(parseRule(formatRule(r))!)).toBe(formatRule(r));
      }),
    );
  });

  it("reads what a person might write by hand, as the same rule", () => {
    const same: [string, string][] = [
      ["Daily", "daily"],
      ["every day", "daily"],
      ["every 1 day", "daily"],
      ["every week", "weekly"],
      ["Every week on Thu,Mon", "on mon, thu"],
      ["on  mon  wed", "on mon, wed"],
      ["every 2 week on fri", "every 2 weeks on fri"],
      ["every month", "monthly"],
    ];
    for (const [written, canonical] of same) expect(formatRule(parseRule(written)!)).toBe(canonical);
  });

  it("refuses what it can't read, rather than guess", () => {
    for (const bad of ["", "sometimes", "every 0 days", "every -1 days", "on someday", "every 2 months on mon", "yearly", "every 1.5 days", "every 1000 days"]) expect(parseRule(bad)).toBeUndefined();
  });
});

describe("where a repeating task stands today", () => {
  const r = parseRule("daily")!;

  it("what's due now, what's next, and how many were missed, not a pile of them", () => {
    expect(standing(r, "2026-12-01", "2026-12-05", new Set(["2026-12-01", "2026-12-02"]))).toEqual({ now: "2026-12-05", missed: 2, next: "2026-12-06" });
    expect(standing(r, "2026-12-01", "2026-12-05", new Set(["2026-12-05"]))).toEqual({ missed: 0, next: "2026-12-06" });
    expect(standing(r, "2026-12-10", "2026-12-05", new Set())).toEqual({ missed: 0, next: "2026-12-10" });
    expect(standing(r, "2025-01-01", "2026-12-05", new Set()).missed).toBe(MISSED_CAP);
  });

  it("weekly on Monday, looked at on a Wednesday: Monday's is still now until it's ticked", () => {
    expect(standing(parseRule("on mon")!, "2026-11-30", "2026-12-02", new Set())).toEqual({ now: "2026-11-30", missed: 0, next: "2026-12-07" });
  });
});

describe("the same days in every time zone", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  const fingerprint = () => {
    const out: string[] = [];
    fc.assert(
      fc.property(rule, day, fc.integer({ min: 0, max: 800 }), (r, start, offset) => {
        const today = plus(start, offset);
        out.push(`${formatRule(r)}|${start}|${today}|${nextOnOrAfter(r, start, today)}|${lastOnOrBefore(r, start, today)}|${JSON.stringify(standing(r, start, today, new Set([start])))}`);
      }),
      { seed: 42, numRuns: 300 },
    );
    return out.join("\n");
  };

  it("gives identical answers whatever the process's time zone", () => {
    const zones = ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago", "America/St_Johns", "Asia/Kathmandu", "Australia/Lord_Howe", "Europe/Stockholm"];
    const prints = zones.map((tz) => {
      process.env.TZ = tz;
      return fingerprint();
    });
    for (const p of prints) expect(p).toBe(prints[0]);
  });

  it("today is the only input a time zone changes, and it's the writer's own date", () => {
    // 10:30 UTC on 3 December is still 2 December in American Samoa, and already 4 December on Kiritimati.
    const instant = new Date(Date.UTC(2026, 11, 3, 10, 30));
    process.env.TZ = "Pacific/Kiritimati";
    expect(todayOf(instant)).toBe("2026-12-04");
    process.env.TZ = "Pacific/Pago_Pago";
    expect(todayOf(instant)).toBe("2026-12-02");
  });
});
