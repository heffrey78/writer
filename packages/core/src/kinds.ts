import type { EntityTypeDef, EntryFieldDef } from "./ids.ts";
import type { IssueKind } from "./issue-kinds.ts";
import { modulesOf, withModules } from "./modules.ts";
import type { FileSource } from "./source.ts";

/*
 * Kinds of book (D14, D15): what makes a novel a novel, as data the base reads rather than code it
 * holds. The app's entry points register the kinds they ship (registerKind); the base never imports
 * one.
 */

/**
 * A word on screen for something in the kind's books (#22), as it reads in a title: "Chapter",
 * "Story bible". The other forms sentences need come from vocabulary().
 */
export interface Noun {
  label: string;
  /** "Chapters". */
  plural: string;
  /** What goes before it, where its first letter doesn't tell: "an" for "Hour", "a" for "Unicorn". */
  article?: "a" | "an";
  /** A shorter name, once the full one has been said: "Bible" for "Story bible". */
  short?: string;
}

/**
 * A level of sections above the pieces, such as a part or a chapter. A section is a folder with
 * _<key>.yaml in it: its ID, title and synopsis, and its children in order under the next level's
 * `list` (the pieces' at the innermost level). A level may declare statuses and fields as the piece
 * does (D23): a section's values are written in its _<key>.yaml, and its pieces read them through.
 */
export interface LevelDef extends Noun {
  key: string;
  prefix: string;
  /** The key its sections are listed under, in _order.yaml or the level above's file: "chapters". */
  list: string;
  /**
   * Whether a book may go without it, as a novel may have no parts. Only outer levels may be: a book
   * starts at one of its kind's levels and has every level after it.
   */
  optional?: boolean;
  /** Whether its sections must have a title, as a part must and a chapter needn't. */
  titled?: boolean;
  /** Prefixes its sections' IDs may still have from before the book was of this kind: a journal's months, once a novel's chapters (ch). */
  formerPrefixes?: readonly string[];
  /** The stages its sections move through, in order (D23): a session planned, prepped, played. Without them, a section has no status. */
  statuses?: readonly StatusDef[];
  /**
   * Its sections' fields (D23), declared as a piece's are: a session's party. A piece reads one from
   * its nearest section that has the level. A field is declared on a level or on the piece, never both.
   */
  fields?: readonly FieldDef[];
  /** Fields of the kind's modules its sections keep, by key, in place of the piece (a session's `when`): after its own fields. */
  moduleFields?: readonly string[];
  /**
   * The piece a new section of the innermost level starts with (D23): a session's first scene, Prep,
   * with the session's prep as its Markdown. Without it, a new section is empty.
   */
  firstPiece?: { title: string; template?: string };
  /**
   * Running a section of the innermost level piece by piece (#218), as a session is played at the
   * table: the words, and the piece statuses it moves through (`done` when a piece is through, `skip`
   * when it's left for later, `back` to put a skipped one back as it was).
   */
  play?: {
    /** The command and the page's name: "Run at the table". */
    label: string;
    /** The piece being played: "Playing now". */
    now: string;
    /** Marks it done and opens the next: "Played: next scene". */
    next: string;
    /** "Skip it". */
    skip: string;
    done: string;
    skipped: string;
    back: string;
  };
}

/**
 * Something each item of a list field may carry, as `{ id, <key>: … }` in place of a plain ID: a
 * plotline's weight and beat, a theme's strength.
 */
export type ItemProp = { key: string; label: string; onCard?: boolean } & (
  /** One of some words, the strongest first: `default` is what an item without it means (a plotline is "major"). */
  | { kind: "choice"; values: readonly string[]; default?: string }
  /** A whole number from `min` to `max`: `labels` say what each means on the card, `options` how the choice lists it. */
  | { kind: "scale"; min: number; max: number; labels: Readonly<Record<string, string>>; options: Readonly<Record<string, string>> }
  | { kind: "text" }
  /** A time in the book's calendar, written as text (D28): when a member joined. */
  | { kind: "time" }
);

/**
 * A field of a piece's front matter, declared by its kind (D15): what it holds, how the piece's card
 * shows and edits it, and how the rest of the app reads it. The kind's fields are the card's rows, in
 * order; a piece's id, title, synopsis, status and tags are every kind's.
 */
export interface FieldDef {
  /** Its key in the front matter: "characters". */
  key: string;
  /** Its row's label on the card: "Point of view", "Where". */
  label: string;
  /** What its entries are called where they're chosen and added: "Locations". Default the label. */
  group?: string;
  type:
    /** One entry of a type: a point of view. */
    | { kind: "entity"; entityType: string }
    /** Entries of a type, each an ID or `{ id, … }` carrying `item`'s properties. */
    | { kind: "entities"; entityType: string; item?: readonly ItemProp[] }
    /** Entries of the book's own types (not its kind's), all in one list: a row on the card for each type. */
    | { kind: "own-entities" }
    /** A line of text (D34): what a recipe makes, "4 servings". It names nothing, so nothing refers through it. */
    | { kind: "text" }
    /**
     * When it happens (`{ at }` or `{ day, time }`), with how long under `durationKey`, read and edited
     * together. A kind with a word for a flashback keeps under `apartKey` the one a piece isn't part of.
     */
    | { kind: "story-time"; durationKey: string; apartKey?: string };
  /** Whether mentioning an entry in a piece's prose adds it here, so the list keeps up with the text. */
  mentionAdds?: boolean;
  /**
   * Whether its entry carries the piece: whose piece it is, as a point of view is. One entry's field
   * at most: presence rings it, the timeline can run a lane for each, profiles count it.
   */
  carries?: boolean;
  /** How an entry in it is in the piece, said after the piece's title: "point of view", "set here". Default its label, in lower case. */
  role?: string;
  /** Whether the timeline can run a lane for each of its entries (by location, by plotline): the choice is named by its entry type. */
  lanes?: boolean;
  /**
   * Whether its entries are threads through the book, as plotlines are: the graph can show only
   * what's in the scenes of one, and a piece's facts say where one begins or ends.
   */
  threads?: boolean;
  /**
   * How an entry in it reads on its presence strip: where it carries the piece (its strongest, "a
   * major beat") and where it's only in it ("a minor beat"). Default: the carrier's role, and "in the scene".
   */
  marks?: { carries?: string; present?: string };
  /** Whether the book's diagram snapshots show where its entries are, piece by piece, as the characters' and themes' are. */
  snapshot?: boolean;
  /**
   * How the outline shows it: as a column of its table, and as a filter of its cards. One entry's
   * field filters by itself ("Point of view"); a list filters by its entry type, matching any field of
   * that type ("Character": in it, or its point of view).
   */
  outline?: { column?: boolean; filter?: boolean };
}

/** A stage a piece moves through, in order: idea, outlined, drafted… */
export interface StatusDef {
  key: string;
  label: string;
  description: string;
  /** Its colour on a GitHub Project's board. */
  color: "GRAY" | "BLUE" | "GREEN" | "YELLOW" | "ORANGE" | "RED" | "PINK" | "PURPLE";
}

/**
 * A group of the sidebar's pages, after Write (#61): its key, its heading in the kind's words, and its
 * pages in order. A page is named by its key: the base's are outline, story-map, relationships, notes,
 * pictures, progress, index, compare, issues and tasks; a module's is its page's path (calendar). In a format-3
 * book, issues is read as tasks (D26).
 */
export interface SidebarGroup {
  key: string;
  label: string;
  pages: readonly string[];
}

/** The sidebar of a kind that doesn't declare its own: the Novel's, Plan and Revise. A module's page goes in the group its module names. */
export const BASE_SIDEBAR: readonly SidebarGroup[] = [
  { key: "plan", label: "Plan", pages: ["outline", "story-map", "relationships", "notes", "pictures", "progress", "index"] },
  { key: "revise", label: "Revise", pages: ["compare", "issues"] },
];

/** A kind of book: its label and plural are what a book of it is called ("Novel", "Novels"). */
/**
 * The kind's default link fields (D29, #440), as its template's book.yaml declares them, and what folds
 * into each in the move (#442). A relationship or an earlier field's value folds only where the field
 * can hold it: its holder of a type that declares the field, its other end of a type the field names.
 */
export interface LinkFolds {
  /** The default link fields, by entry type: each replaces the type's field of the same key. */
  fields: Readonly<Record<string, readonly EntryFieldDef[]>>;
  folds: readonly LinkFold[];
}

/** One thing that folds into a default field: a relationship type, or an earlier field. */
export interface LinkFold {
  /** A relationship type's key. */
  relationship?: string;
  /** Or an earlier field of the kind: its value (over the book, with its changes) is the link. */
  field?: { type: string; key: string };
  /** The default field's key it folds into. */
  into: string;
  /**
   * Which end holds it: "from" (a relationship's from, or the entry with the field) by default; "to",
   * the other (an item holds who owns it; a faction's leader holds the faction, as a member).
   */
  side?: "from" | "to";
  /** A detail its items get: a leader is a member whose role is leader. */
  role?: { key: string; value: string };
}

export interface BookKind extends Noun {
  key: string;
  /** The book's own ID prefix. */
  prefix: string;
  /**
   * Prefixes the book's own ID may still have from before it was of this kind (a journal kept as a
   * novel: nv). IDs never change, so a book converted to the kind keeps its records' IDs: each level,
   * the piece and each entry type may name its former prefixes too. New IDs never use them.
   */
  formerPrefixes?: readonly string[];
  /**
   * Where the move to links (D29, #441) writes a kind of link by default, by its relationship type's
   * key: "to" puts it in the entry it ends at, under its reverse (a quest is given by someone). Any
   * other type is written where it starts. The writer may choose otherwise for each.
   */
  linkSides?: Readonly<Record<string, "from" | "to">>;
  /**
   * What the move to links folds into the kind's default link fields (#442): a relationship type and
   * an earlier field that say the same thing become one field, as a new book of the kind has it.
   */
  linkFolds?: LinkFolds;
  /**
   * The types whose entries can be within each other (D30, #465), each with the field that says so, as a
   * new book of the kind declares it. A book from before hasn't got it: it's offered there, and declared
   * when it's first used.
   */
  nesting?: readonly { type: string; field: EntryFieldDef }[];
  /** The levels of sections, outermost first. */
  levels: readonly LevelDef[];
  /** The writing unit: one file of prose (formerPrefixes as a level's). */
  piece: Noun & {
    key: string;
    prefix: string;
    list: string;
    formerPrefixes?: readonly string[];
    /** The Markdown a new piece starts with, as the editor writes it: a campaign's session prep. Without it, a new piece is empty. */
    template?: string;
    /**
     * A note the palette makes on the open piece in one action, pinned there with the caret in it:
     * `command` is what the palette calls it, and the note is titled `title`: the piece's title.
     */
    quickNote?: { command: string; title: string };
    /**
     * Its title is a heading in the compiled book, beneath its chapter's: a non-fiction book's
     * sections. Without it, pieces are set apart by the preset's break, their titles left out (a
     * novel's scenes).
     */
    headed?: boolean;
    /**
     * Its pieces come from their dates, as a journal's entries do: the phone's dropdown and the
     * outline offer no New. The tree and the palette still can, for a day gone by.
     */
    madeByDate?: boolean;
  };
  /** The words for what isn't a level or the piece: all the sections and pieces, the codex, and an entity of it. */
  words: {
    content: Noun;
    codex: Noun;
    entity: Noun;
    /** What the story map is called: "Story map". Without it, "Map". */
    map?: Noun;
    /** What story time is called, where its modules show it. Without it, "Time". */
    time?: {
      label: string;
      /** How a sentence says a thing is ordered by it: "in story time", "by date". */
      in: string;
      /** What a piece set back in it is called: "flashback". Without it, the kind's pieces are never asked whether they're part of one. */
      flashback?: string;
      /** The order it gives: "story-time order", "date order". */
      order: string;
    };
    /** What a sentence calls what's being told: "story" ("when the story changes"). Without it, the book's word. */
    subject?: string;
    /** What its Boards page says of a board while it has none, where its books have boards. Without it, one for a place, a faction or an arc. */
    board?: string;
    /** What its tasks are called (D26): a journal's and a campaign's "To do". Without it, "Task" and "Tasks". */
    tasks?: Noun;
    /** The Tasks page's heading for what's due now: "Today", "Before the next session". Without it, "Now". */
    now?: string;
    /** Its heading for what's due in the next seven days: "Coming up", "Later". Without it, "Next". */
    next?: string;
  };
  folders: {
    /** The sections and pieces. */
    content: string;
    /** The entries and relationships, and the records its modules keep (off-page events). */
    codex: string;
    notes: string;
  };
  /** The entry types every book of the kind has; a book may add its own. */
  entityTypes: readonly EntityTypeDef[];
  /** In order: a new piece starts at the first. */
  statuses: readonly StatusDef[];
  /** A piece's fields beyond those every kind has, in the order its card shows them. */
  fields: readonly FieldDef[];
  /** How its books are compiled to Word and PDF: a layout one of its modules brings ("manuscript"), else the base's plain one. */
  compileLayout?: string;
  /** What a book's issues are about: a label kind/<key> each. */
  issueKinds: readonly IssueKind[];
  /** The entry types the relationship graph shows until it's filtered, by key: a campaign's factions with its people. Without it, its types that are people. */
  graphTypes?: readonly string[];
  /** The modules its books use, by id (D14): each adds its fields after the kind's own, its checks and its records. */
  modules?: readonly string[];
  /**
   * The order of its fields with its modules', by key, where a module's shouldn't simply follow the
   * kind's own (the Novel's point of view comes first on the card). Fields it doesn't name follow.
   */
  fieldOrder?: readonly string[];
  /** The order of its entry types with its modules', by key, as `fieldOrder` orders fields. */
  entityTypeOrder?: readonly string[];
  /**
   * Its sidebar's pages after Write, by group (#61). Pages it leaves out aren't in the sidebar, but are
   * still in the palette; a module's page it doesn't name goes in its module's group. Without it, BASE_SIDEBAR.
   */
  sidebar?: readonly SidebarGroup[];
  /**
   * The page its books open on (#64), by a key as in `sidebar`: a journal's journal page (read). Without
   * it, or where the page isn't there, a book opens on its first section.
   */
  home?: string;
  /**
   * On a phone, the bottom bar's pages after where the book opens (#100), by keys as in `sidebar`:
   * three, with More after them. Without it, the first pages of its sidebar.
   */
  bar?: readonly string[];
  /**
   * The right sidebar's tab for an entry is there only while one is open, called by the entry's type
   * ("Ingredient"): for a kind whose writer seldom reads entries beside the text. Without it, it's always there.
   */
  entryTabWhenOpen?: boolean;
  /** Its pieces are read newest first (a journal's entries): lists of them, to go to one, show them so. */
  newestFirst?: boolean;
  /**
   * Entry fields whose entry lends its values (#214): an NPC's stat block, a monster whose numbers the
   * NPC shows as its own, written once. Where an entry's type declares `field`, holding one entry, its
   * profile shows that entry's `keys` (those it has), marked as from it; the named entry lists who
   * borrows them under `of`. Nothing is copied: renaming or merging the named entry keeps the link.
   */
  borrows?: readonly { field: string; label: string; of: string; keys: readonly string[] }[];
  /**
   * Its shape before its innermost level came (D23): a campaign whose sessions were its pieces, before
   * they held scenes. A book with no section of the innermost level, but with pieces in its sections,
   * is read as this until it's moved; nothing reads a book two ways at once.
   */
  before?: BookKind;
  /** Which of its shapes it is, where it has had more than one: its `before`'s says so ("sessions"). Its schemas are its own. */
  shape?: string;
  /**
   * In a kind's `before` shape: the command that moves a book to the kind's newest (D23), what it says
   * it does first, and what adding a piece of the new level asks for ("Add a scene…").
   */
  moveOn?: { label: string; says: string; adding?: string; /** What's said once it's done, where the label doesn't say. */ done?: string };
}

/** The novel kind's key: what the base falls back on where a book can't say its kind (a folder with no book.yaml). */
export const NOVEL_KIND = "novel";

const registry = new Map<string, BookKind>();

/**
 * Make a kind of book known: done by the app's entry points, for each kind they ship, after the
 * modules it lists. It's known with what its modules add.
 */
export function registerKind(kind: BookKind): void {
  const full = withModules(kind);
  if (kind.before) withModules(kind.before);
  // D23: a field is declared on a level or on the piece, never both, and on one level at most.
  const seen = new Map(full.fields.map((f) => [f.key, `the ${full.piece.label.toLowerCase()}`]));
  for (const l of full.levels) {
    for (const f of l.fields ?? []) {
      const clash = seen.get(f.key);
      if (clash) throw new Error(`The ${full.label} kind declares the field “${f.key}” on the ${l.label.toLowerCase()} and on ${clash}: a field is declared once`);
      seen.set(f.key, `the ${l.label.toLowerCase()}`);
    }
  }
  registry.set(kind.key, full);
}

/** A piece's status as it's said in passing: its label in lower case ("to try"), never the key its file holds ("to-try"). */
export const statusWord = (kind: Pick<BookKind, "statuses">, key: string): string => kind.statuses.find((s) => s.key === key)?.label.toLowerCase() ?? key;

/** The fields its levels declare (D23), outermost first, each with its level. */
export const levelFields = (kind: BookKind): { level: LevelDef; field: FieldDef }[] => kind.levels.flatMap((level) => (level.fields ?? []).map((field) => ({ level, field })));

/**
 * Every field a piece reads: its own, in the card's order, then those of its levels (D23), whose
 * values are its sections'. What the base and the modules read a piece by; a piece's file has its own.
 */
export const readFields = (kind: BookKind): readonly FieldDef[] => (kind.levels.some((l) => l.fields?.length) ? [...kind.fields, ...levelFields(kind).map((x) => x.field)] : kind.fields);

/** Every registered kind of book, in the order the entry points registered them (the Novel first). */
export const knownKinds = (): BookKind[] => [...registry.values()];

/** A registered kind of book, or undefined for one this build doesn't ship. */
export function knownKind(key: string): BookKind | undefined {
  return registry.get(key);
}

/** A registered kind of book. Throws for one no entry point registered: that's a bug, not a book's fault. */
export function kindByKey(key: string): BookKind {
  const kind = registry.get(key);
  if (!kind) throw new Error(`No kind of book “${key}” is registered: the app's entry point registers the kinds it ships`);
  return kind;
}

/** Where a kind's schemas are kept: by its key, and its shape where it has had more than one (D23). */
export const schemaKey = (kind: Pick<BookKind, "key" | "shape">): string => (kind.shape ? `${kind.key}@${kind.shape}` : kind.key);

/**
 * The shape a book of `kind` is in (D23): its `before` for a book not yet moved to the kind's
 * innermost level (no _<level>.yaml of it anywhere, but pieces in its sections), or whose files one of
 * its modules says it has yet to move on (BookModule.moveOn), else the kind.
 */
export async function shapeIn(source: Pick<FileSource, "list" | "read">, kind: BookKind): Promise<BookKind> {
  const before = kind.before;
  if (!before) return kind;
  // A shape a module moves books on from (a novel's off-page events in files of their own): the module says which are in it.
  const move = modulesOf(before).find((m) => m.moveOn)?.moveOn;
  if (move) return (await move.needed(source, before)) ? withModules(before) : kind;
  const inner = `_${kind.levels.at(-1)!.key}.yaml`;
  const outer = `_${before.levels.at(-1)!.key}.yaml`;
  let pieces = false;
  // Down the content folder as deep as the kind's levels go, stopping at its first new section.
  let dirs = [kind.folders.content];
  for (let depth = 0; depth <= kind.levels.length && dirs.length; depth++) {
    const next: string[] = [];
    for (const dir of dirs) {
      const entries = await source.list(dir);
      if (entries.some((e) => !e.dir && e.name === inner)) return kind;
      if (entries.some((e) => !e.dir && e.name === outer) && entries.some((e) => !e.dir && e.name.endsWith(".md"))) pieces = true;
      for (const e of entries) if (e.dir) next.push(`${dir}/${e.name}`);
    }
    dirs = next;
  }
  return pieces ? withModules(before) : kind;
}

/** The levels a book of the kind may start at: each optional outer level, then the first that isn't. */
export function startLevels(kind: BookKind): LevelDef[] {
  const first = kind.levels.findIndex((l) => !l.optional);
  return kind.levels.slice(0, first + 1);
}

/** A level of the kind, by its key. */
export function levelOf(kind: BookKind, key: string): LevelDef {
  const level = kind.levels.find((l) => l.key === key);
  if (!level) throw new Error(`A ${kind.label.toLowerCase()} has no level “${key}”`);
  return level;
}
