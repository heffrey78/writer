import { firstWords } from "@writer/core";

/*
 * A dictation made a task (#478): the title offered for it, and what's written, so every word is kept.
 */

/** Words short enough to be a task's title, whole: one line, without its full stop. */
const asTitle = (words: string) => (words.length <= 80 && !words.includes("\n") ? words.replace(/\.$/, "") : undefined);

/** The title offered for a task made of dictated words: all of them when they're short, else their first. */
export function titleOffered(text: string): string {
  const words = text.trim();
  return asTitle(words) ?? firstWords(words).replace(/…$/, "");
}

/** A task made of dictated words under `title`: the words are its details, unless the title says them all. */
export function taskOf(text: string, title: string): { title?: string; body?: string } {
  const words = text.trim();
  const named = title.trim();
  return { ...(named ? { title: named } : {}), ...(named && named === asTitle(words) ? {} : { body: `${words}\n` }) };
}
