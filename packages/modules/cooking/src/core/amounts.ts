/*
 * A recipe's amounts (D34, #494). An amount is the number an ingredient starts with: whole, decimal,
 * a fraction (1/2, ½, 1 1/2) or a range (2-3), and after a slash a second amount with a unit
 * (800 g / 28 oz). Pounds and ounces together (1 lb 4 oz) are one amount. Scaling multiplies it as
 * it's shown, and never writes it. Numbers elsewhere in the line stay as written.
 */

/** An ingredient's line as it's shown: its amount, scaled, and the rest of it as written. */
export interface ScaledLine {
  /** From its start to its amount's last number: "2-3", or "1600 g / 56" of "1600 g / 56 oz". "" for none. */
  amount: string;
  rest: string;
}

const GLYPHS: Record<string, number> = { "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5, "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8 };
const GLYPH = `[${Object.keys(GLYPHS).join("")}]`;
/** One number, the longest way to read it first. A fraction's top and bottom are short, so a date isn't one. */
export const NUMBER = `(?:\\d{1,4}[ \\u00a0]+\\d{1,2}[/⁄]\\d{1,2}(?!\\d)|\\d{1,2}[/⁄]\\d{1,2}(?!\\d)|\\d{1,4}[ \\u00a0]?${GLYPH}|${GLYPH}|\\d+(?:[.,]\\d+)*)`;
const RANGE = `${NUMBER}(?:(?:[ \\u00a0]*[-–—][ \\u00a0]*|[ \\u00a0]+(?:to|or)[ \\u00a0]+)${NUMBER})?`;
const FIRST = new RegExp(`^${RANGE}`, "u");
/** After the first amount and its unit, a slash and a second amount, which must have a unit of its own. */
const SECOND = new RegExp(`^([ \\u00a0]*(?:\\p{L}+\\.?(?:[ \\u00a0]\\p{L}+\\.?)?)?[ \\u00a0]*/[ \\u00a0]*)(${RANGE})(?=[ \\u00a0]*\\p{L})`, "u");
/** The ounces of an amount in pounds. */
const OUNCES = new RegExp(`^([ \\u00a0]*(?:lbs?\\.?|pounds?)[ \\u00a0]+)(${RANGE})(?=[ \\u00a0]*(?:oz|ounces?)(?!\\p{L}))`, "iu");
/** Units a hyphen may join to their number ("2-inch piece"): with any other word, the number is part of a name ("5-spice"). */
const HYPHENATED = /^[-‐‑](?!(?:inch|inches|in|cm|mm|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|cl|l|lit(?:re|er)s?|cups?|pints?)(?!\p{L}))\p{L}/iu;
/** The metric units, whose amounts read as decimals rather than fractions. */
const METRIC = /^[ \u00a0-]*(?:g|gr|grams?|grammes?|kg|kilos?|kilograms?|mg|ml|cl|dl|l|lit(?:re|er)s?|millilit(?:re|er)s?|cm|mm)(?!\p{L})/iu;
const SMALL = /^[ \u00a0-]*(?:g|gr|grams?|grammes?|ml|millilit(?:re|er)s?)(?!\p{L})/iu;

/** The fractions a cook measures in, as they're written. */
const PARTS: readonly (readonly [number, string])[] = [[0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [3 / 8, "⅜"], [1 / 2, "½"], [5 / 8, "⅝"], [2 / 3, "⅔"], [3 / 4, "¾"], [7 / 8, "⅞"], [1, ""]];

/** A comma between thousands ("1,500"), not a decimal one ("1,5", "0,125"). */
const THOUSANDS = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;

/** A number as written, read: undefined for what isn't one (1/0, 1.2.3). */
export function readNumber(text: string): number | undefined {
  const s = text.trim();
  const glyph = new RegExp(`^(\\d*)[ \\u00a0]?(${GLYPH})$`, "u").exec(s);
  if (glyph) return Number(glyph[1] || 0) + GLYPHS[glyph[2]!]!;
  const fraction = /^(?:(\d+)[ \u00a0]+)?(\d+)[/⁄](\d+)$/.exec(s);
  if (fraction) return Number(fraction[3]) ? Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3]) : undefined;
  const n = Number(THOUSANDS.test(s) ? s.replaceAll(",", "") : /^\d+,\d+$/.test(s) ? s.replace(",", ".") : s);
  return s && Number.isFinite(n) ? n : undefined;
}

/** At most three figures, or whole from 100 up, with no trailing zeros. */
const figures = (n: number) => String(n >= 100 ? Math.round(n) : Number(n.toPrecision(3)));

/**
 * A scaled number as a cook would read it: decimals for a metric amount or one written as a decimal
 * (`like`), else whole and the nearest measured fraction ("1½"). Too small for a fraction, a decimal.
 */
function show(n: number, like: string, unit: string): string {
  const comma = /^\d+,\d+$/.test(like) && !THOUSANDS.test(like);
  if (METRIC.test(unit) || comma || /^\d+\.\d+$/.test(like)) {
    const said = SMALL.test(unit) && n >= 10 ? String(Math.round(n)) : figures(n);
    return comma ? said.replace(".", ",") : said;
  }
  if (n < 1 / 10) return figures(n);
  const whole = Math.floor(n + 1e-9);
  const over = n - whole;
  const [part, glyph] = PARTS.reduce((best, p) => (Math.abs(p[0] - over) < Math.abs(best[0] - over) ? p : best));
  const units = whole + (part === 1 ? 1 : 0);
  return units ? `${units}${glyph}` : glyph || "⅛";
}

/** Every number of an amount ("2-3") scaled, what's between them as written. */
function scaled(range: string, factor: number, unit: string): string | undefined {
  const numbers = [...range.matchAll(new RegExp(NUMBER, "gu"))];
  if (!numbers.length || numbers.some((m) => readNumber(m[0]) === undefined)) return undefined;
  let out = "";
  let from = 0;
  for (const m of numbers) {
    out += range.slice(from, m.index) + show(readNumber(m[0])! * factor, m[0], unit);
    from = m.index + m[0].length;
  }
  return out + range.slice(from);
}

/** An ingredient's line with its amount scaled by `factor`; by 1, or without an amount, as written. */
export function scaleLine(line: string, factor: number): ScaledLine {
  const none = { amount: "", rest: line };
  const first = FIRST.exec(line)?.[0];
  if (!first) return none;
  let after = line.slice(first.length);
  // A name that starts with a number: 00 flour, 70% chocolate, 5-spice, 7up.
  if (/^0\d/.test(first) || /^[ \u00a0]*[%°]/.test(after) || HYPHENATED.test(after) || /^[/⁄.,]?\d/.test(after)) return none;
  const at = scaled(first, factor, after);
  if (at === undefined || !readNumber(new RegExp(NUMBER, "u").exec(first)![0])) return none;
  let amount = factor === 1 ? first : at;
  for (const more of [OUNCES, SECOND]) {
    const m = more.exec(after);
    if (!m) continue;
    const rest = after.slice(m[0].length);
    const second = scaled(m[2]!, factor, rest);
    if (second === undefined) continue;
    amount += m[1]! + (factor === 1 ? m[2]! : second);
    after = rest;
  }
  return { amount, rest: after };
}

/** What a recipe's `makes` scales from: its first number, or 1 (the recipe once) where it has none. */
export function servingsOf(makes: string | undefined): { count: number; written: boolean } {
  const n = makes ? readNumber(new RegExp(NUMBER, "u").exec(makes)?.[0] ?? "") : undefined;
  return n ? { count: n, written: true } : { count: 1, written: false };
}

/**
 * What it makes at `count`, for its page and its line in the log: "6 servings". Something it makes
 * one of ("1 loaf") is counted ("2 × 1 loaf"), as its plural isn't Writer's to guess.
 */
export function madeText(makes: string | undefined, count: number): string {
  const base = servingsOf(makes);
  if (base.written && count === base.count) return makes!.trim();
  const said = show(count, "", "");
  if (!base.written) return `${said} × ${makes?.trim() || "the recipe"}`;
  if (base.count === 1) return `${said} × ${makes!.trim()}`;
  const text = makes!.trim().replace(new RegExp(RANGE, "u"), (m) => scaled(m, count / base.count, "") ?? m);
  return count === 1 ? text.replace(/\b(serving|portion|person)s\b/iu, "$1") : text;
}

/**
 * One more serving or one fewer than `count`, stopping at `base`, the recipe as written, on the way
 * past it. At least one, or a half of something it makes one of ("1 loaf").
 */
export function nextCount(count: number, by: 1 | -1, base: number): number {
  const least = base === 1 ? 0.5 : Math.min(1, base);
  const next = by === 1 ? (count < 1 ? 1 : Math.min(count + 1, 999)) : Math.max(count - 1, count > 1 ? 1 : least, least);
  const past = by === 1 ? count < base && next > base : count > base && next < base;
  return past ? base : next;
}
