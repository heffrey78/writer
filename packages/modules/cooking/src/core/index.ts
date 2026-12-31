import { defineModule, type BookModule, type Piece } from "@writer/core";
import { COOKED } from "./log.ts";

/*
 * Cooking from a recipe (D14, D34): its text read as ingredients and steps, its amounts scaled as
 * they're shown (#494), and each time it was cooked a line in cooked.yaml (#495). In the compiled
 * book, what a recipe makes and takes is under its title.
 */

export { madeText, nextCount, readNumber, scaleLine, servingsOf, type ScaledLine } from "./amounts.ts";
export { COOKED, cookingLine, cookingsOf, type Cooking } from "./log.ts";
export { readRecipe, type Line, type Recipe } from "./recipe.ts";
export { clockText, endedAgo, inOrder, oneMore, readTimers, secondsLeft, timesIn, timeText, type Timer } from "./timers.ts";
export { begun, currentStep, newSession, readSession, startedAgain, tick, ticked, underWay, type Session } from "./session.ts";

const text = (piece: Piece, key: string) => {
  const value = piece.fields[key];
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
};

/** What a recipe makes, as its card has it, or undefined. */
export const makesOf = (piece: Piece): string | undefined => text(piece, "makes") || undefined;

/** "Makes 4 servings · Takes 40 minutes", from its card's details: "" for neither. */
export function makesAndTakes(piece: Piece): string {
  const [makes, takes] = [text(piece, "makes"), text(piece, "takes")];
  return [makes && `Makes ${makes}`, takes && `Takes ${takes}`].filter(Boolean).join(" · ");
}

export const cooking: BookModule = defineModule({
  id: "cooking",
  label: "Cooking from a recipe",
  logs: [COOKED],
  compile: {
    underTitle: (_book, piece) => {
      const line = makesAndTakes(piece);
      return line ? [{ text: line, em: true }] : undefined;
    },
  },
});
