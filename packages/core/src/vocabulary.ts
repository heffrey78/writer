import type { BookKind, Noun } from "./kinds.ts";

/*
 * The words on screen (#22): each kind names its books, their levels, pieces, codex and entities in
 * its own words, and the base says them in the forms its sentences need. Never show "scene" to a
 * journal keeper.
 */

/** A noun in the forms sentences need. */
export interface Word {
  /** As a title, or to start a sentence: "Scene", "Story bible". */
  One: string;
  Many: string;
  /** Inside a sentence: "scene", "story bible" (and "NPC" as it is). */
  one: string;
  many: string;
  /** With its article: "a scene", "an entry". */
  a: string;
  /** With its article, to start a sentence: "A scene", "An entry". */
  A: string;
  /** Its short name inside a sentence, or its name if it has none: "bible" for "story bible". */
  short: string;
  /** Its short name as a title: "Bible". */
  Short: string;
  /** How many: "1 scene", "3 scenes". */
  count(n: number): string;
}

export interface Vocabulary {
  /** What a book of the kind is: "novel". */
  book: Word;
  /** The writing unit: "scene". */
  piece: Word;
  /** All the sections and pieces together: "manuscript". */
  content: Word;
  /** The reference half of the book: "story bible". */
  codex: Word;
  /** An item of the codex: "entry". */
  entity: Word;
  /** The story map, by its name in the kind: "Story map". */
  map: Word;
  /** Story time, in the kind's words: "Story time", and how sentences say it. */
  time: { One: string; in: string; In: string; order: string; flashback?: string };
  /** What's being told, inside a sentence: "story". */
  subject: string;
  /** A task (D26): "Task"; a journal's "To-do", its page "To do". */
  task: Word;
  /** The Tasks page's headings: what's due now ("Now", "Today") and in the next seven days ("Next", "Coming up"). */
  now: string;
  next: string;
  /** A level of sections, by key: "chapter". A key the kind hasn't is said as it is. */
  level(key: string): Word;
  /** The piece or a level, by key: what a section or piece in the tree is. */
  of(key: string): Word;
}

/** A label's first letter in lower case, unless the label starts as an acronym does ("NPC"). */
const inSentence = (label: string) => (/^.[A-Z]/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));

export function word(noun: Noun): Word {
  const one = inSentence(noun.label);
  const many = inSentence(noun.plural);
  const article = noun.article ?? (/^[aeiou]/i.test(noun.label) ? "an" : "a");
  return { One: noun.label, Many: noun.plural, one, many, a: `${article} ${one}`, A: `${article === "an" ? "An" : "A"} ${one}`, short: noun.short ? inSentence(noun.short) : one, Short: noun.short ?? noun.label, count: (n) => `${n} ${n === 1 ? one : many}` };
}

/**
 * Where GitHub issues are brought (D26, #310), in the kind's words: "in as tasks"; a journal's "into
 * To do", since its name for them is its page's, not a plural ("Bring your GitHub issues into To do").
 */
export const intoTasks = (task: Pick<Word, "many" | "Many">) => (/s$/.test(task.many) ? `in as ${task.many}` : `into ${task.Many}`);

/** A name in the plural, for a list of what it names: "Characters", "Witnesses", "Diaries". */
export const plural = (label: string) => (/(s|x|ch|sh)$/i.test(label) ? `${label}es` : /[^aeiou]y$/i.test(label) ? `${label.slice(0, -1)}ies` : `${label}s`);

/** An entry type's label for a list of its entries: its own plural ("People"), else its label's ("Characters"). */
export const typePlural = (type: { label: string; plural?: string }) => type.plural ?? plural(type.label);

/** Entry types' plurals in a sentence, for what is missing: "characters", "NPCs, player characters or factions"; "entries" for none. */
export function typesInSentence(types: readonly { label: string; plural?: string }[]): string {
  const said = types.map((t) => inSentence(typePlural(t)));
  return said.length > 1 ? `${said.slice(0, -1).join(", ")} or ${said.at(-1)}` : (said[0] ?? "entries");
}

const cache = new WeakMap<BookKind, Vocabulary>();

/** The kind's words. */
export function vocabulary(kind: BookKind): Vocabulary {
  let v = cache.get(kind);
  if (!v) {
    const levels = new Map(kind.levels.map((l) => [l.key, word(l)]));
    const piece = word(kind.piece);
    const time = kind.words.time ?? { label: "Time", in: "in time", order: "time order" };
    const level = (key: string) => levels.get(key) ?? word({ label: key, plural: key });
    v = {
      book: word(kind),
      piece,
      content: word(kind.words.content),
      codex: word(kind.words.codex),
      entity: word(kind.words.entity),
      map: word(kind.words.map ?? { label: "Map", plural: "Maps" }),
      time: { One: time.label, in: time.in, In: time.in.charAt(0).toUpperCase() + time.in.slice(1), order: time.order, ...(time.flashback ? { flashback: time.flashback } : {}) },
      subject: kind.words.subject ?? word(kind).one,
      task: word(kind.words.tasks ?? { label: "Task", plural: "Tasks" }),
      now: kind.words.now ?? "Now",
      next: kind.words.next ?? "Next",
      level,
      of: (key) => (key === kind.piece.key ? piece : level(key)),
    };
    cache.set(kind, v);
  }
  return v;
}
