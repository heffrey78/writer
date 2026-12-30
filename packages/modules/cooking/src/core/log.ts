import { isDay, type Book, type LogTypeDef, type Note } from "@writer/core";

/*
 * Each time a recipe was cooked (D34, #495): a line in cooked.yaml, at the book's root, with the day,
 * what was made and the note of how it went. A line whose recipe or note has been deleted is kept,
 * and isn't an error: it was cooked all the same.
 */

export interface Cooking {
  recipe: string;
  /** The day it was cooked, where the cook was: "2026-12-30". */
  on: string;
  /** What was made, in words: "6 servings". */
  made?: string;
  /** The note of how it went. */
  note?: string;
}

const id = (prefix: string) => new RegExp(`^${prefix}_[0-9a-hjkmnp-tv-z]{6}$`);
const RECIPE = id("rcp");
const NOTE = id("note");

export const COOKED: LogTypeDef = {
  key: "cooked",
  file: "cooked.yaml",
  header: "# Each time a recipe was cooked. One per line; kept by Writer.",
  code: "W_COOKED",
  what: "a recipe cooked ({ recipe, on, made, note })",
  read: (item): Cooking | undefined => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return undefined;
    const { recipe, on, made, note } = item as Record<string, unknown>;
    if (typeof recipe !== "string" || !RECIPE.test(recipe) || !isDay(on)) return undefined;
    // What was made may be written as a number ("made: 6"); a note that isn't one is as if it weren't there.
    const amount = typeof made === "string" || typeof made === "number" ? String(made).trim() : "";
    return { recipe, on, ...(amount ? { made: amount } : {}), ...(typeof note === "string" && NOTE.test(note) ? { note } : {}) };
  },
};

/** Words YAML reads as the same words without quotes: "6 servings". */
const PLAIN = /^[\p{L}\p{N}½⅓⅔¼¾⅛⅜⅝⅞]+(?:[ -][\p{L}\p{N}×½⅓⅔¼¾⅛⅜⅝⅞]+)+$/u;

/** A cooking as its line in the log. */
export function cookingLine({ recipe, on, made, note }: Cooking): string {
  const words = made === undefined ? "" : `, made: ${PLAIN.test(made) && made.includes(" ") ? made : JSON.stringify(made)}`;
  return `- { recipe: ${recipe}, on: ${on}${words}${note ? `, note: ${note}` : ""} }`;
}

/** The times a recipe was cooked, the latest first, each with its note while it's there. */
export function cookingsOf(book: Pick<Book, "logs" | "notes">, recipe: string): (Cooking & { about?: Note })[] {
  return (book.logs[COOKED.key] ?? [])
    .map((l, i) => ({ ...(l.item as Cooking), i }))
    .filter((c) => c.recipe === recipe)
    .sort((a, b) => (a.on === b.on ? b.i - a.i : a.on < b.on ? 1 : -1))
    .map(({ i: _, ...c }) => {
      const about = c.note ? book.notes.find((n) => n.id === c.note) : undefined;
      return { ...c, ...(about ? { about } : {}) };
    });
}
