import type { Line } from "./recipe.ts";

/*
 * A recipe being cooked (#494): what's ticked and how much is being made. It's kept on the device
 * until it's finished, never in the book's files. A tick is kept by its line's words, so it stays
 * where the recipe is changed around it.
 */

export interface Session {
  /** When it was started, as an ISO time. */
  started: string;
  /** What it's making, in what the recipe's `makes` counts; absent while that's as written. */
  count?: number;
  /** The keys of the lines ticked (Line.key). */
  ingredients: string[];
  steps: string[];
  /** On finishing (#495), until it's saved: the words of how it went, and the status chosen for the recipe. */
  words?: string;
  status?: string;
}

export const newSession = (now: Date): Session => ({ started: now.toISOString(), ingredients: [], steps: [] });

/** What was kept, or undefined for what can't be read as a session. */
export function readSession(kept: string | null): Session | undefined {
  try {
    const s = JSON.parse(kept ?? "null") as Partial<Session> | null;
    if (!s || typeof s.started !== "string" || Number.isNaN(Date.parse(s.started))) return undefined;
    const keys = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : []);
    const count = typeof s.count === "number" && Number.isFinite(s.count) && s.count > 0 ? { count: s.count } : {};
    const words = typeof s.words === "string" && s.words ? { words: s.words } : {};
    const status = typeof s.status === "string" && s.status ? { status: s.status } : {};
    return { started: s.started, ...count, ingredients: keys(s.ingredients), steps: keys(s.steps), ...words, ...status };
  } catch {
    return undefined;
  }
}

/** Whether anything has been done in it: a page only looked at isn't a session to come back to. */
export const underWay = (s: Session | undefined): s is Session => !!s && (s.count !== undefined || s.ingredients.length > 0 || s.steps.length > 0 || !!s.words || !!s.status);

/** The session with a line ticked, or its tick taken back. */
export function tick(session: Session, list: "ingredients" | "steps", key: string, on: boolean): Session {
  const without = session[list].filter((k) => k !== key);
  return { ...session, [list]: on ? [...without, key] : without };
}

/** How many of the lines there now are ticked. */
export const ticked = (lines: readonly Line[], keys: readonly string[]) => lines.filter((l) => keys.includes(l.key)).length;

/** The step to do now: the first not ticked. */
export const currentStep = (steps: readonly Line[], keys: readonly string[]) => steps.find((s) => !keys.includes(s.key));
