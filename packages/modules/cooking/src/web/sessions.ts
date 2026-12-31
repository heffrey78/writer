import type { Piece } from "@writer/core";
import { useMemo } from "react";
import { create } from "zustand";
import { useNotice } from "@writer/web/novel/notice.tsx";
import { readSession, startedAgain, underWay, type Session } from "../core/index.ts";

/*
 * The sessions under way, one a recipe, kept in the page's storage as each thing is ticked: leaving
 * the page, closing Writer or a crash loses none of them. Where storage is off, they last as long as
 * the page.
 */

const key = (novelId: string, recipeId: string) => `writer:cooking:${novelId}:${recipeId}`;

const useSessions = create<{ kept: Record<string, Session | null> }>(() => ({ kept: {} }));

function stored(k: string): Session | undefined {
  try {
    return readSession(localStorage.getItem(k));
  } catch {
    return undefined;
  }
}

/** The recipe's session as it is now, if one has been kept. */
export function sessionOf(novelId: string, recipeId: string): Session | undefined {
  const k = key(novelId, recipeId);
  const here = useSessions.getState().kept[k];
  return here === undefined ? stored(k) : (here ?? undefined);
}

/** Keep the recipe's session, or (undefined, or nothing done in it) forget it. */
export function keepSession(novelId: string, recipeId: string, session: Session | undefined): void {
  const k = key(novelId, recipeId);
  useSessions.setState((s) => ({ kept: { ...s.kept, [k]: session ?? null } }));
  try {
    if (underWay(session)) localStorage.setItem(k, JSON.stringify(session));
    else localStorage.removeItem(k);
  } catch {
    // Storage may be off, or full: it's kept while the page is open.
  }
}

/** Start the recipe again, with Undo: its ticks and servings are cleared, and a note written while cooking stays. */
export function startAgain(novelId: string, recipe: Piece): void {
  const was = sessionOf(novelId, recipe.id);
  if (!was) return;
  keepSession(novelId, recipe.id, startedAgain(was, new Date()));
  useNotice.getState().show({
    message: `Started ${recipe.title} again, with nothing ticked.${was.words ? " Your note is still there." : ""}`,
    action: { label: "Undo", run: () => keepSession(novelId, recipe.id, was) },
  });
}

/** The recipe's session, followed as it changes. */
export function useSession(novelId: string, recipeId: string): Session | undefined {
  const kept = useSessions((s) => s.kept[key(novelId, recipeId)]);
  return useMemo(() => (kept === undefined ? stored(key(novelId, recipeId)) : (kept ?? undefined)), [kept, novelId, recipeId]);
}
