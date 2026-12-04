import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { dayNumber, dayOf, nextOnOrAfter, parseRule, type Day } from "../src/recurrence.ts";
import { formatAt, formatRemind, formatTime, offsetAt, parseAt, parseRemind, parseTime, reminderWall, toInstant, upcoming, wallOf, type Remind, type Timed, type Wall } from "../src/reminders.ts";

/*
 * Times of day and reminders (D26, #305). The file's times are wall-clock times with no zone; each
 * device makes them instants in its own zone. Checked across zones with daylight saving (north and
 * south, a half-hour one, a 45-minute one) and through the clock's jumps, against a minute-by-minute
 * reading of the zone's own clock.
 */

const ZONES = ["UTC", "Europe/Stockholm", "Europe/London", "America/New_York", "America/St_Johns", "America/Santiago", "Australia/Sydney", "Australia/Lord_Howe", "Pacific/Chatham", "Asia/Kathmandu", "Pacific/Apia"];
const zone = fc.constantFrom(...ZONES);
const day = fc.integer({ min: dayNumber("2005-01-01"), max: dayNumber("2035-12-31") }).map(dayOf);
const time = fc.integer({ min: 0, max: 1439 });
const remind: fc.Arbitrary<Remind> = fc.oneof(
  fc.constantFrom(0, 5, 10, 15, 30, 45, 60, 90, 120, 180, 1440).map((before) => ({ before })),
  fc.record({ daysBefore: fc.integer({ min: 0, max: 7 }), at: time }),
);
const wallMs = (w: Wall) => Date.UTC(Number(w.slice(0, 4)), Number(w.slice(5, 7)) - 1, Number(w.slice(8, 10)), Number(w.slice(11, 13)), Number(w.slice(14, 16)));

/** Every instant, a quarter hour apart (every offset since 2005 is a whole quarter hour), whose wall clock in `zone` reads `w`. */
function readings(w: Wall, zone: string): number[] {
  const local = wallMs(w);
  const out: number[] = [];
  for (let o = -15 * 60; o <= 15 * 60; o += 15) if (wallOf(local - o * 60_000, zone) === w) out.push(local - o * 60_000);
  return out;
}

describe("times and reminders in words", () => {
  it("read back what they write", () => {
    fc.assert(
      fc.property(time, remind, (t, r) => {
        expect(parseTime(formatTime(t))).toBe(t);
        expect(parseRemind(formatRemind(r))).toEqual(r);
      }),
    );
  });

  it("read what a person might write, and refuse what they can't", () => {
    expect(parseRemind("30 minutes before")).toEqual({ before: 30 });
    expect(parseRemind("1 hour before")).toEqual({ before: 60 });
    expect(parseRemind("The day before at 18:00")).toEqual({ daysBefore: 1, at: 1080 });
    expect(parseRemind("on the day at 8:00")).toEqual({ daysBefore: 0, at: 480 });
    expect(parseTime("9:05")).toBe(545);
    for (const bad of ["soon", "30 min after", "0 min before", "the day before", "the day before at 25:00", "2 weeks before"]) expect(parseRemind(bad)).toBeUndefined();
    for (const bad of ["24:00", "9", "09:60", "9am"]) expect(parseTime(bad)).toBeUndefined();
  });
});

describe("a reminder on the wall clock, from the file alone", () => {
  it("is before or at its occurrence's time, and crosses midnight and month ends", () => {
    expect(reminderWall("2026-12-05", 540, { before: 30 })).toBe("2026-12-05T08:30");
    expect(reminderWall("2027-01-01", 10, { before: 30 })).toBe("2026-12-31T23:40");
    expect(reminderWall("2028-03-01", 540, { daysBefore: 1, at: 1080 })).toBe("2028-02-29T18:00");
    expect(reminderWall("2026-12-05", undefined, { before: 30 })).toBeUndefined();
    expect(reminderWall("2026-12-05", undefined, { daysBefore: 0, at: 480 })).toBe("2026-12-05T08:00");
  });
});

describe("a wall-clock time made an instant in the device's zone", () => {
  it("reads back as the same wall clock wherever the zone has it, the earlier of two where it has it twice", () => {
    fc.assert(
      fc.property(day, time, zone, (d, t, z) => {
        const w = `${d}T${formatTime(t)}`;
        const found = readings(w, z);
        if (!found.length) return;
        expect(toInstant(w, z)).toBe(Math.min(...found));
      }),
      { numRuns: 3000 },
    );
  });

  it("through the night the clock jumps, a time it skips moves forward by the jump's length", () => {
    // Every jump in these zones' clocks from 2005 to 2035, and times in and around each gap.
    const gaps: [string, Wall][] = [];
    for (const z of ZONES)
      for (let t = Date.UTC(2005, 0, 1); t < Date.UTC(2036, 0, 1); t += 3_600_000 * 6) {
        const before = offsetAt(t, z);
        const after = offsetAt(t + 3_600_000 * 6, z);
        if (after > before) {
          // Find the jump to the minute, then the wall time just before it.
          let lo = t;
          let hi = t + 3_600_000 * 6;
          while (hi - lo > 60_000) {
            const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
            if (offsetAt(mid, z) === before) lo = mid;
            else hi = mid;
          }
          gaps.push([z, wallOf(lo, z)]);
        }
      }
    expect(gaps.length).toBeGreaterThan(200);
    for (const [z, last] of gaps) {
      const jump = offsetAt(wallMs(last) + DAY, z) - offsetAt(wallMs(last) - DAY, z);
      // A minute into the gap: not on the zone's clock at all, so moved forward by the jump.
      const inGap = new Date(wallMs(last) + 60_000).toISOString().slice(0, 16);
      expect(readings(inGap, z)).toEqual([]);
      const at = toInstant(inGap, z);
      expect(wallMs(wallOf(at, z)) - wallMs(inGap)).toBe(jump);
      expect(offsetAt(at - jump, z)).toBe(offsetAt(at, z) - jump);
    }
  });

  it("agrees with java.time on the cases Android's alarm receiver will see", () => {
    expect(wallOf(toInstant("2026-03-08T02:30", "America/New_York"), "America/New_York")).toBe("2026-03-08T03:30");
    expect(new Date(toInstant("2026-11-01T01:30", "America/New_York")).toISOString()).toBe("2026-11-01T05:30:00.000Z");
    expect(wallOf(toInstant("2026-10-04T02:15", "Australia/Lord_Howe"), "Australia/Lord_Howe")).toBe("2026-10-04T02:45");
    // Samoa skipped 30 December 2011 entirely: a reminder that day comes on the 31st, at the same time.
    expect(wallOf(toInstant("2011-12-30T09:00", "Pacific/Apia"), "Pacific/Apia")).toBe("2011-12-31T09:00");
  });
});

const DAY = 86_400_000;

describe("the next reminder of a repeating task", () => {
  const task = fc.record({
    due: day,
    rule: fc.constantFrom("daily", "every 3 days", "weekly", "on mon, thu", "every 2 weeks on fri", "monthly"),
    at: fc.option(time, { nil: undefined }),
    remind: fc.array(remind, { minLength: 1, maxLength: 3 }),
  });

  it("is the earliest reminder after now among the occurrences not ticked, by the definition", () => {
    fc.assert(
      fc.property(task, zone, fc.integer({ min: -20, max: 400 }), time, (t, z, offset, nowTime) => {
        const timed: Timed = { due: t.due, repeat: parseRule(t.rule)!, ...(t.at !== undefined ? { at: t.at } : {}), remind: t.remind };
        const now = toInstant(`${dayOf(dayNumber(t.due) + offset)}T${formatTime(nowTime)}`, z);
        // Tick every third occurrence near now.
        const ticked = new Set<Day>();
        for (let d = nextOnOrAfter(timed.repeat!, t.due, dayOf(dayNumber(t.due) + offset - 20)), i = 0; d && i < 30; d = nextOnOrAfter(timed.repeat!, t.due, dayOf(dayNumber(d) + 1)), i++) if (i % 3 === 0) ticked.add(d);
        const [next] = upcoming(timed, ticked, now, z);
        // The definition: every occurrence in a wide window, each of its reminders, the earliest after now.
        let best: number | undefined;
        for (let d = nextOnOrAfter(timed.repeat!, t.due, dayOf(dayNumber(t.due) + offset - 10)); d && dayNumber(d) < dayNumber(t.due) + offset + 80; d = nextOnOrAfter(timed.repeat!, t.due, dayOf(dayNumber(d) + 1))) {
          if (ticked.has(d)) continue;
          for (const r of t.remind) {
            const w = reminderWall(d, t.at, r);
            if (!w) continue;
            const i = t.at === undefined || w > `${d}T${formatTime(t.at)}` ? toInstant(w, z) : Math.min(toInstant(w, z), toInstant(`${d}T${formatTime(t.at)}`, z));
            if (i > now && (best === undefined || i < best)) best = i;
          }
        }
        expect(next?.instant).toBe(best);
        if (next) expect(next.instant).toBeGreaterThan(now);
      }),
      { numRuns: 400 },
    );
  });

  it("falls at the same wall-clock time from the same file in every zone", () => {
    fc.assert(
      fc.property(task, fc.integer({ min: 0, max: 400 }), time, (t, offset, nowTime) => {
        const timed: Timed = { due: t.due, repeat: parseRule(t.rule)!, ...(t.at !== undefined ? { at: t.at } : {}), remind: t.remind };
        const nowWall = `${dayOf(dayNumber(t.due) + offset)}T${formatTime(nowTime)}`;
        const seen = ZONES.flatMap((z) => {
          const now = toInstant(nowWall, z);
          const r = upcoming(timed, new Set(), now, z, 3);
          // Only where nothing near falls in one of this zone's jumps: there the zone, rightly, moves it.
          const plain = wallOf(now, z) === nowWall && r.every((x) => wallOf(x.instant, z) === x.wall);
          return plain ? [r.map((x) => `${x.occurrence} ${x.wall}`).join(", ")] : [];
        });
        expect(seen.length).toBeGreaterThan(0);
        for (const s of seen) expect(s).toBe(seen[0]);
      }),
      { numRuns: 400 },
    );
  });

  it("a one-off task reminds before its time, once, and not once it's done", () => {
    const t: Timed = { due: "2026-12-05", at: 540, remind: [{ daysBefore: 1, at: 1080 }, { before: 30 }] };
    const now = toInstant("2026-12-01T12:00", "Europe/Stockholm");
    expect(upcoming(t, new Set(), now, "Europe/Stockholm", 5).map((r) => r.wall)).toEqual(["2026-12-04T18:00", "2026-12-05T08:30"]);
    expect(upcoming({ ...t, status: "done" }, new Set(), now, "Europe/Stockholm")).toEqual([]);
  });

  it("a reminder never comes after its task's time, even when the clock jumps between them", () => {
    // New York jumps from 02:00 to 03:00 on 8 March 2026. "10 min before 03:05" is 02:55, which doesn't
    // happen; moved forward it would be 03:55, so it's held at 03:05.
    const t: Timed = { due: "2026-03-08", at: 185, remind: [{ before: 10 }] };
    const [r] = upcoming(t, new Set(), toInstant("2026-03-07T12:00", "America/New_York"), "America/New_York");
    expect(wallOf(r!.instant, "America/New_York")).toBe("2026-03-08T03:05");
  });
});

describe("a task fixed to another place's zone", () => {
  it("reads its time and zone back byte for byte, and refuses a zone it doesn't know", () => {
    fc.assert(
      fc.property(time, fc.option(zone, { nil: undefined }), (t, z) => {
        const written = z === undefined ? formatTime(t) : `${formatTime(t)} ${z}`;
        expect(formatAt(parseAt(written)!)).toBe(written);
      }),
    );
    // An alias stays as written: the app writes back what the writer wrote.
    expect(parseAt("15:00 US/Eastern")).toEqual({ time: 900, zone: "US/Eastern" });
    for (const bad of ["15:00 Mars/Olympus", "15:00 america/new york", "15:00 +05:00", "America/New_York 15:00"]) expect(parseAt(bad)).toBeUndefined();
  });

  it("reminds at the same instants on a device in any zone, shown in that device's own time", () => {
    const task = fc.record({ due: day, rule: fc.constantFrom("daily", "on mon, thu", "every 2 weeks on fri", "monthly"), at: time, remind: fc.array(remind, { minLength: 1, maxLength: 3 }) });
    fc.assert(
      fc.property(task, zone, fc.integer({ min: 0, max: 400 }), time, (t, fixed, offset, nowTime) => {
        const timed: Timed = { due: t.due, repeat: parseRule(t.rule)!, at: t.at, zone: fixed, remind: t.remind };
        const now = toInstant(`${dayOf(dayNumber(t.due) + offset)}T${formatTime(nowTime)}`, "UTC");
        const seen = ZONES.map((device) => upcoming(timed, new Set(), now, device, 3));
        for (const s of seen) expect(s).toEqual(seen[0]);
        // Worked out in the task's zone: where its zone has the time, its clock reads the reminder as written.
        for (const r of seen[0]!) if (readings(r.wall, fixed).length) expect(wallOf(r.instant, fixed)).toBe(r.wall);
      }),
      { numRuns: 300 },
    );
  });

  it("a session at 19:00 in New York, reminded two hours before, seen from Stockholm and Sydney", () => {
    const session: Timed = { due: "2026-12-12", at: 1140, zone: "America/New_York", remind: [{ before: 120 }] };
    const now = Date.UTC(2026, 11, 1);
    const [r] = upcoming(session, new Set(), now, "Europe/Stockholm");
    expect(r!.wall).toBe("2026-12-12T17:00");
    expect(wallOf(r!.instant, "Europe/Stockholm")).toBe("2026-12-12T23:00");
    expect(wallOf(r!.instant, "Australia/Sydney")).toBe("2026-12-13T09:00");
    expect(upcoming(session, new Set(), now, "Australia/Sydney")).toEqual([r]);
  });
});
