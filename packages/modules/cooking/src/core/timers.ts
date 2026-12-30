import { NUMBER, readNumber } from "./amounts.ts";

/*
 * Timers from the times a step names (#496): "simmer for 25 minutes" offers one. A timer is kept as
 * the instant it ends, never as a count, so it's right after a reload or a sleep.
 */

export interface Timer {
  id: string;
  /** The recipe it's for, and its step: which it was, and its words. */
  recipe: string;
  step: number;
  text: string;
  /** How long it was set for, in seconds. */
  seconds: number;
  /** When it ends, in milliseconds since 1970. */
  ends: number;
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, fifty: 50, sixty: 60, ninety: 90 };
const SAID = `(?:${Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}])`;
const COUNT = `(?:${NUMBER}|${SAID})`;
const S = "[ \\u00a0]";
const UNIT = "(hours?|hrs?|h|minutes?|mins?|seconds?|secs?)(?!\\p{L})\\.?";
/** To the longer end of a range: "-25", " to 30". */
const TO = `(?:${S}*[-–—]${S}*|${S}+(?:to|or)${S}+)`;
const ONE = new RegExp(`(?:(half)${S}+an?${S}+|(an?)${S}+|(${COUNT})(?:${TO}${COUNT})?(?:${S}*[-‐‑]?${S}*))${UNIT}(${S}+and${S}+a${S}+half(?!\\p{L}))?`, "iuy");
const AND = new RegExp(`(?:${S}*,)?${S}*(?:and${S}+)?`, "iuy");
/** The minutes after "1h": "1h 5m", "1h30". */
const AFTER_H = new RegExp(`${S}*(\\d{1,2})${S}*(?:m(?!\\p{L})|(?![\\p{L}\\p{N}/°]|[.,]\\d))`, "iuy");
const THEN = new RegExp(TO, "iuy");

/** The longest a timer is offered for: a day. What takes longer isn't timed in the kitchen. */
const LONGEST = 24 * 3600;

const inSeconds = (unit: string) => (/^h/i.test(unit) ? 3600 : /^m/i.test(unit) ? 60 : 1);

/** One time at `at`, "1 hour" of "1 hour 30 minutes": its seconds, its unit's, and where it stops. */
function one(text: string, at: number): { seconds: number; unit: number; end: number } | undefined {
  ONE.lastIndex = at;
  const m = ONE.exec(text);
  if (!m) return undefined;
  const count = m[1] ? 0.5 : m[2] ? 1 : (WORDS[m[3]!.toLowerCase()] ?? readNumber(m[3]!));
  if (count === undefined) return undefined;
  const unit = inSeconds(m[4]!);
  return { seconds: (count + (m[5] ? 0.5 : 0)) * unit, unit, end: ONE.lastIndex };
}

/** A whole time at `at`: "1 hour 30 minutes", each part of a smaller unit than the one before. */
function whole(text: string, at: number): { seconds: number; end: number } | undefined {
  const first = one(text, at);
  if (!first) return undefined;
  let { seconds, unit, end } = first;
  if (/\dh$/i.test(text.slice(at, end).replaceAll(/[ \u00a0]/g, ""))) {
    AFTER_H.lastIndex = end;
    const minutes = AFTER_H.exec(text);
    if (minutes) return { seconds: seconds + Number(minutes[1]) * 60, end: AFTER_H.lastIndex };
  }
  for (;;) {
    AND.lastIndex = end;
    AND.exec(text);
    const next = one(text, Math.max(AND.lastIndex, end));
    if (!next || next.unit >= unit) return { seconds, end };
    seconds += next.seconds;
    ({ unit, end } = next);
  }
}

/**
 * The times a step names, in seconds, each once, in its order: a range is its shorter time ("20-25
 * minutes", "45 minutes to 1 hour"), when the cook looks first. A temperature or an amount isn't one.
 */
export function timesIn(text: string): number[] {
  const found: number[] = [];
  for (let at = 0; at < text.length; ) {
    // Only from the start of a word or a number: not the 5 of "1.5", nor the "one" of "someone hour".
    const time = at > 0 && /[\p{L}\p{N}.,/⁄]/u.test(text[at - 1]!) ? undefined : whole(text, at);
    if (!time) {
      at++;
      continue;
    }
    at = time.end;
    THEN.lastIndex = at;
    const longer = THEN.exec(text) && whole(text, THEN.lastIndex);
    if (longer) at = longer.end;
    const seconds = Math.round(time.seconds);
    if (seconds > 0 && seconds <= LONGEST && !found.includes(seconds)) found.push(seconds);
  }
  return found;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "1 hour 30 minutes", "25 minutes", "30 seconds". */
export function timeText(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), Math.floor(seconds % 60)];
  return [h && plural(h, "hour"), m && plural(m, "minute"), s && plural(s, "second")].filter(Boolean).join(" ") || "0 seconds";
}

/** What's left of it, in whole seconds, the last one counted until it's over: 0 once it has ended. */
export const secondsLeft = (timer: Timer, now: number) => Math.max(0, Math.ceil((timer.ends - now) / 1000));

/** "1:05:00", "24:59", "0:07". */
export function clockText(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** How long ago it ended, to the minute, or undefined in the first one: "12 minutes ago", "2 hours 5 minutes ago". */
export function endedAgo(timer: Timer, now: number): string | undefined {
  const minutes = Math.floor((now - timer.ends) / 60_000);
  return minutes < 1 ? undefined : minutes < 24 * 60 ? `${timeText(minutes * 60)} ago` : "more than a day ago";
}

/** One minute more, from now, for one that has ended. */
export const oneMore = (timer: Timer, now: number): Timer => ({ ...timer, ends: now + 60_000 });

/** The timers in the order they matter: by when they end, those that have ended first. */
export const inOrder = (timers: readonly Timer[]) => timers.toSorted((a, b) => a.ends - b.ends);

/** What was kept, without anything that can't be read as a timer. */
export function readTimers(kept: string | null): Timer[] {
  try {
    const all = JSON.parse(kept ?? "[]") as unknown;
    if (!Array.isArray(all)) return [];
    return all.flatMap((t: Partial<Timer> | null) =>
      t && typeof t.id === "string" && typeof t.recipe === "string" && typeof t.text === "string" && Number.isFinite(t.step) && Number.isFinite(t.seconds) && Number.isFinite(t.ends)
        ? [{ id: t.id, recipe: t.recipe, step: t.step!, text: t.text, seconds: t.seconds!, ends: t.ends! }]
        : [],
    );
  } catch {
    return [];
  }
}
