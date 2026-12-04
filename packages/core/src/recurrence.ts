/*
 * A repeating task's rule and its occurrences (D26, #305; the design is docs/architecture/tasks-spike.md).
 *
 * Everything here is calendar days (YYYY-MM-DD) and whole numbers. Nothing reads a clock or a time
 * zone: a day is turned into the number of days since 1970-01-01 by arithmetic on the proleptic
 * Gregorian calendar (Howard Hinnant's days_from_civil), so the same rule, start and day give the
 * same answer on every device, in every time zone ("same bytes everywhere"). The only time zone in
 * the whole feature is the writer's own "today", which the caller passes in (`todayOf`), and which
 * is never written to a file.
 */

/** A day of the calendar, as YYYY-MM-DD. */
export type Day = string;

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * How a task repeats. Occurrences start at the task's `due` day (on given weekdays, the first of them
 * on or after it) and never move: ticking one doesn't rewrite the task, so a series is a pure
 * function of its rule, its start and its end.
 * - day: every `n` days.
 * - week: every `n` weeks, on `on` (the start's weekday when empty). Weeks start on Monday (ISO 8601).
 * - month: every `n` months, on the start's day of the month, or the month's last day when it's shorter.
 */
export type Rule = { every: "day"; n: number } | { every: "week"; n: number; on: Weekday[] } | { every: "month"; n: number };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since 1970-01-01 (negative before it). Throws on a string that isn't a day of the calendar. */
export function dayNumber(day: Day): number {
  const m = DAY.exec(day);
  if (!m) throw new Error(`Not a day: ${day}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) throw new Error(`Not a day: ${day}`);
  // days_from_civil: the year counted from March, so a leap day is the last of its year.
  const yy = mo <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The day `n` days after 1970-01-01. */
export function dayOf(n: number): Day {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInMonth = (y: number, m: number) => (m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);

/** 0 for Monday … 6 for Sunday. 1970-01-01 was a Thursday. */
export const weekdayIndex = (n: number) => (((n + 3) % 7) + 7) % 7;
/** Which Monday-to-Sunday week a day is in, counted from the week of 1970-01-01. */
const weekOf = (n: number) => Math.floor((n + 3) / 7);
const ymd = (day: Day) => day.split("-").map(Number) as [number, number, number];
/** Months since January 1970. */
const monthOf = (day: Day) => {
  const [y, m] = ymd(day);
  return y * 12 + (m - 1) - 1970 * 12;
};
/** The day a monthly series falls on in month `index` (months since January 1970). */
function monthDay(index: number, dayOfMonth: number): number {
  const y = 1970 + Math.floor(index / 12);
  const m = (((index % 12) + 12) % 12) + 1;
  return dayNumber(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(dayOfMonth, daysInMonth(y, m))).padStart(2, "0")}`);
}

/** The weekdays a weekly rule falls on, as indexes, given its start. */
const weekdaysOf = (rule: Extract<Rule, { every: "week" }>, start: number) => (rule.on.length ? rule.on.map((w) => WEEKDAYS.indexOf(w)) : [weekdayIndex(start)]);

/** Whether a series from `start` (its first occurrence) falls on `day`. */
export function occursOn(rule: Rule, start: Day, day: Day, until?: Day): boolean {
  const s = dayNumber(start);
  const d = dayNumber(day);
  if (d < s || (until !== undefined && d > dayNumber(until))) return false;
  switch (rule.every) {
    case "day":
      return (d - s) % rule.n === 0;
    case "week": {
      // The cadence counts from the week of the first occurrence, not of the start: "every 2 weeks on
      // mon" from a Thursday starts the next Monday, not the one after.
      const days = weekdaysOf(rule, s);
      let first = s;
      while (!days.includes(weekdayIndex(first))) first++;
      return d >= first && days.includes(weekdayIndex(d)) && (weekOf(d) - weekOf(first)) % rule.n === 0;
    }
    case "month": {
      const k = monthOf(day) - monthOf(start);
      return k % rule.n === 0 && d === monthDay(monthOf(day), ymd(start)[2]);
    }
  }
}

/** The first occurrence on or after `day`, or undefined once the series has ended. */
export function nextOnOrAfter(rule: Rule, start: Day, day: Day, until?: Day): Day | undefined {
  const s = dayNumber(start);
  const from = Math.max(s, dayNumber(day));
  let found: number | undefined;
  switch (rule.every) {
    case "day":
      found = s + Math.ceil((from - s) / rule.n) * rule.n;
      break;
    case "week": {
      // Within n weeks plus one of `from` there's always one: a bounded walk, no clock.
      for (let d = from; d <= from + 7 * rule.n + 7; d++) {
        if (occursOn(rule, start, dayOf(d))) {
          found = d;
          break;
        }
      }
      break;
    }
    case "month": {
      const first = monthOf(start);
      const dom = ymd(start)[2];
      let k = monthOf(dayOf(from)) - first;
      k = Math.ceil(k / rule.n) * rule.n;
      // A month's occurrence may fall before `from` in the same month: then the next one is it.
      while (monthDay(first + k, dom) < from) k += rule.n;
      found = monthDay(first + k, dom);
      break;
    }
  }
  if (found === undefined || (until !== undefined && found > dayNumber(until))) return undefined;
  return dayOf(found);
}

/** The last occurrence on or before `day`, or undefined before the series starts. */
export function lastOnOrBefore(rule: Rule, start: Day, day: Day, until?: Day): Day | undefined {
  const s = dayNumber(start);
  const to = until !== undefined ? Math.min(dayNumber(day), dayNumber(until)) : dayNumber(day);
  if (to < s) return undefined;
  switch (rule.every) {
    case "day":
      return dayOf(s + Math.floor((to - s) / rule.n) * rule.n);
    case "week":
      for (let d = to; d >= Math.max(s, to - 7 * rule.n - 7); d--) if (occursOn(rule, start, dayOf(d))) return dayOf(d);
      return undefined;
    case "month": {
      const first = monthOf(start);
      const dom = ymd(start)[2];
      let k = Math.floor((monthOf(dayOf(to)) - first) / rule.n) * rule.n;
      while (k >= 0 && monthDay(first + k, dom) > to) k -= rule.n;
      return k >= 0 ? dayOf(monthDay(first + k, dom)) : undefined;
    }
  }
}

/** The occurrences from `from` to `to`, both included, in order. */
export function occurrences(rule: Rule, start: Day, from: Day, to: Day, until?: Day): Day[] {
  const out: Day[] = [];
  for (let d = nextOnOrAfter(rule, start, from, until); d !== undefined && d <= to; d = nextOnOrAfter(rule, start, dayOf(dayNumber(d) + 1), until)) out.push(d);
  return out;
}

/** Where a recurring task stands on `today`, given the occurrences ticked (done or skipped). */
export interface Standing {
  /** The latest occurrence on or before today, while it isn't ticked: what to do now. */
  now?: Day;
  /** Occurrences before `now` since the last ticked one, not ticked: shown as a count, not as a pile. 0 when `now` is ticked. */
  missed: number;
  /** The first occurrence after today: what's next. */
  next?: Day;
}

/** Missed occurrences are counted up to this many: a daily task left for a year says "30 or more". */
export const MISSED_CAP = 30;

export function standing(rule: Rule, start: Day, today: Day, ticked: ReadonlySet<Day>, until?: Day): Standing {
  const last = lastOnOrBefore(rule, start, today, until);
  const now = last !== undefined && !ticked.has(last) ? last : undefined;
  let missed = 0;
  if (now !== undefined) {
    for (let d = lastOnOrBefore(rule, start, dayOf(dayNumber(now) - 1), until); d !== undefined && !ticked.has(d) && missed < MISSED_CAP; d = lastOnOrBefore(rule, start, dayOf(dayNumber(d) - 1), until)) missed++;
  }
  const next = nextOnOrAfter(rule, start, dayOf(dayNumber(today) + 1), until);
  return { ...(now !== undefined ? { now } : {}), missed, ...(next !== undefined ? { next } : {}) };
}

/**
 * The rule as written in a task's `repeat:`, in words a person reads without the app:
 *   daily · every 3 days · weekly · every 2 weeks · on mon, thu · every 2 weeks on mon, thu · monthly · every 3 months
 */
export function formatRule(rule: Rule): string {
  switch (rule.every) {
    case "day":
      return rule.n === 1 ? "daily" : `every ${rule.n} days`;
    case "week": {
      const on = sortWeekdays(rule.on).join(", ");
      if (rule.n === 1) return on ? `on ${on}` : "weekly";
      return on ? `every ${rule.n} weeks on ${on}` : `every ${rule.n} weeks`;
    }
    case "month":
      return rule.n === 1 ? "monthly" : `every ${rule.n} months`;
  }
}

const sortWeekdays = (on: readonly Weekday[]) => WEEKDAYS.filter((w) => on.includes(w));

/**
 * A `repeat:` read back. Lenient about case, spaces, "1" and singulars ("every 1 week", "Every week
 * on Mon,Thu"), so a hand-edited file still reads; the app writes `formatRule`'s form only when the
 * writer changes the rule, so whatever was written is kept byte for byte until then.
 */
export function parseRule(text: string): Rule | undefined {
  const s = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "daily") return { every: "day", n: 1 };
  if (s === "weekly") return { every: "week", n: 1, on: [] };
  if (s === "monthly") return { every: "month", n: 1 };
  const m = /^(?:every (?:(\d+) )?(days?|weeks?|months?))?(?: ?on (.+))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return undefined;
  const n = m[1] === undefined ? 1 : Number(m[1]);
  if (!Number.isSafeInteger(n) || n < 1 || n > 999) return undefined;
  const unit = m[2]?.replace(/s$/, "") ?? "week";
  if (m[3] !== undefined) {
    if (unit !== "week") return undefined;
    const on = m[3].split(/ ?, ?| /).filter(Boolean);
    if (!on.length || !on.every((w): w is Weekday => (WEEKDAYS as readonly string[]).includes(w))) return undefined;
    return { every: "week", n, on: sortWeekdays(on) };
  }
  return unit === "day" ? { every: "day", n } : unit === "week" ? { every: "week", n, on: [] } : { every: "month", n };
}

/** Today where the writer is: their device clock's date. The one place a time zone enters, and it's never written down. */
export function todayOf(now: Date): Day {
  return `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
