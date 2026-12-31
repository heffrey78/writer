import type { PictureDescription } from "./picture-descriptions.ts";
import { bracketed, type BracketRule } from "./bracketed.ts";
import type { EntityTypeDef } from "./ids.ts";
import type { BookKind } from "./kinds.ts";
import type { Day, Rule } from "./recurrence.ts";
import type { Remind, Time } from "./reminders.ts";
import { storyOrder } from "./story-order.ts";
import type {
  StoryTime,
  CompileFile,
  Diagnostic,
  NovelFile,
  RelationshipRecord,
  RelationshipTypeFile,
  PieceStatus,
} from "./types.ts";

/** A book loaded into memory. Collections are in reading order where that applies. */
export interface Book {
  /** What kind of book it is: data, so it travels with the model to the browser. */
  kind: BookKind;
  /** Its manifest's file: book.yaml. */
  manifest: string;
  config: NovelFile | undefined;
  entityTypes: EntityTypeDef[];
  relationshipTypes: RelationshipTypeFile[];
  /**
   * The levels of its kind the book uses, outermost first, as its _order.yaml says: a novel in parts
   * uses part and chapter, one without them only chapter. Empty when there's no order to go by.
   */
  levels: string[];
  /** Sections and pieces listed in order files, in reading order: each section before what it holds. */
  sections: Section[];
  pieces: Piece[];
  /** Every section and piece found on disk, including ones missing from order files. */
  allSections: Section[];
  allPieces: Piece[];
  entities: Entity[];
  relationships: Relationship[];
  /** The records its kind's modules keep in the codex (an off-page event), in the order their types and files are found. */
  moduleRecords: ModuleRecord[];
  /** The files its kind's modules keep in folders of their own (a mood board), by type, then file name. */
  moduleFiles: ModuleFile[];
  /** The logs its kind's modules keep at its root (cooked.yaml), by the log's key, each line it could read in the file's order. */
  logs: Record<string, LogLine[]>;
  /** The writer's notes (notes/, D12), not story facts. */
  notes: Note[];
  /** Work on the book (tasks/, D26). */
  tasks: Task[];
  /** Ticked occurrences of repeating tasks (tasks/_done.yaml), by task ID, each occurrence once, in the log's order. */
  ticks: Record<string, TaskTick[]>;
  layouts: Record<string, { nodes: Record<string, { x: number; y: number }> }>;
  /** compile.yaml, if there is one. */
  compile?: CompileFile;
  /** Words in pieces that look like an entry's name but aren't it there ("Not a name here", D19): the index's not-names.yaml. */
  notNames: NotName[];
  /** Entries that look alike but aren't the same ("They're different", D19), each pair in order: the index's different.yaml. */
  different: [string, string][];
  /** What pictures show, where nothing that shows them says (D36): images/_descriptions.yaml. */
  pictureDescriptions: PictureDescription[];
  /** Diagnostics found while loading (parse, schema and structure problems). */
  diagnostics: Diagnostic[];
}

/** A section of the book at one of its kind's levels, such as a part or a chapter. */
export interface Section {
  id: string;
  /** Its level's key in the book's kind: "part", "chapter". */
  level: string;
  /** A level that's `titled` always has one ("" when the file has none). */
  title?: string;
  synopsis?: string;
  /** Its status, where its level declares statuses (D23): as its file has it, else the level's first. */
  status?: string;
  /** The values of its level's declared fields (D23), as its file has them, by key. */
  fields: Record<string, unknown>;
  /** What it holds, in order, as its file lists them: sections of the next level, or pieces. */
  childIds: string[];
  /** The section it's in; none at the book's outermost level. */
  parentId?: string;
  /** Its folder, and the _<level>.yaml in it. */
  dir: string;
  file: string;
}

export interface ThemeRef {
  id: string;
  strength?: number;
  note?: string;
}

export interface Piece {
  id: string;
  title: string;
  synopsis?: string;
  status: PieceStatus;
  characters: string[];
  locations: string[];
  /** Entries of custom types (not characters, locations, plotlines or themes) in the scene. */
  entities: string[];
  themes: ThemeRef[];
  tags: string[];
  /**
   * The values of its kind's declared fields (BookKind.fields), as its front matter has them, by key:
   * what the card, the validator, comparisons and commit messages read. The properties above are the
   * Novel's same fields, typed, for the code that reads them as a novel's (until its modules own them).
   */
  fields: Record<string, unknown>;
  sectionId?: string;
  /** Position in reading order, or -1 if the scene is not in any order file. */
  position: number;
  body: string;
  bodyLine: number;
  file: string;
}

/** A value in an entry's `fields:`: text, a number, yes/no, or (format 3: an entries field) a list of IDs. */
/** An item of an entries field that carries something (D28): its entry's ID and what it says of it ("role: leader"). */
export type EntryItem = { readonly id: string } & { readonly [key: string]: string | number };

/** One item of a list value: text, a number, a choice or a time; an entry's ID, or an entry with what it carries. */
export type ListItem = string | number | EntryItem;

export type FieldValue = string | number | boolean | readonly ListItem[];

/** A field's new value from a piece on (D18, #140): `null` takes the field off from there. */
export interface FieldChange {
  field: string;
  value: FieldValue | null;
  /** The piece it holds from, inclusive. */
  since: string;
}

export interface Entity {
  id: string;
  /** Entity type key, e.g. "character". */
  type: string;
  name: string;
  aliases: string[];
  summary?: string;
  /** A picture: a repository path (the app saves them under images/). */
  image?: string;
  /** Where thumbnails of the picture centre: x and y, fractions of its width and height. */
  imageFocus?: [number, number];
  /** Its fields, by key: those its type declares and any of its own (D18). */
  fields: Record<string, FieldValue>;
  /** Its fields' changes over the book (format 3), as its file lists them: `fields` is the start's. */
  changes?: FieldChange[];
  /** When it happened, and for how long, as its file has them (D31): an event's, whose type says it is one (`is: "happening"`). */
  when?: StoryTime;
  duration?: string;
  tags: string[];
  body: string;
  bodyLine: number;
  file: string;
}

export interface Relationship extends RelationshipRecord {
  file: string;
  /** Index within relationships.yaml, for diagnostics. */
  index: number;
}

/**
 * A record a module keeps (D14): a file of its own in its type's folder of the codex, such as an
 * off-page event in bible/events/.
 */
export interface ModuleRecord {
  /** Its type's key (RecordTypeDef): "event". */
  type: string;
  id: string;
  title: string;
  /** Its front matter but its id and title, by key, as the file has it: its type's fields and links. */
  fields: Record<string, unknown>;
  /** Markdown prose with mentions. */
  body: string;
  bodyLine: number;
  file: string;
}

/** A file a module keeps in a folder of its own (FileTypeDef, D14): boards/<slug>.yaml. */
export interface ModuleFile {
  /** Its type's key: "board". */
  type: string;
  id: string;
  title: string;
  /** The file's data, as parsed: the module reads it. */
  data: Record<string, unknown>;
  /** The pictures it shows, as repository paths: its type says which. */
  pictures: string[];
  file: string;
}

/**
 * The colors a writer may give a note (D24, #222), as the note's file names them. The file keeps the name,
 * never a shade: each theme draws each name, in light and dark, in a shade that reads.
 */
export const NOTE_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "gray"] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export function isNoteColor(v: unknown): v is NoteColor {
  return typeof v === "string" && (NOTE_COLORS as readonly string[]).includes(v);
}

/** A writer's note: notes/<slug>.md (D12). */
export interface Note {
  id: string;
  /** Its title, or, without one (`untitled`), its first words, as Keep shows a note. */
  title: string;
  /** No title in its file: `title` is its first words (or "Untitled note" while it has none). */
  untitled?: true;
  tags: string[];
  /** The scenes it belongs to (heffrey78/gh-writer#222). */
  scenes: string[];
  /** The scenes, of those, where it's pinned to the top of their notes. */
  pinned: string[];
  /** The ISO date the app made it. */
  created?: string;
  /** The event or scene it was promoted to, when kept. */
  became?: string;
  /** The color the writer gave it (D24); a name this Writer doesn't know reads as none. */
  color?: NoteColor;
  body: string;
  bodyLine: number;
  file: string;
}

export type TaskStatus = "open" | "done" | "dropped";

/**
 * A task: tasks/<slug>.md (D26). Its fields as the file has them, read: a field Writer can't read is
 * reported (E_SCHEMA) and left out. Nothing worked out from them (the next occurrence, overdue, a
 * reminder's instant) is here or in the file.
 */
export interface Task {
  id: string;
  /** As written; without one, the app shows its first words. */
  title?: string;
  /** `open` unless the file says otherwise. For a repeating task, `done` ends the series. */
  status: TaskStatus;
  /** Its due day; for a repeating task, the day its series starts. */
  due?: Day;
  repeat?: Rule;
  /** The last day a series may fall on. */
  until?: Day;
  /** Its time of day, in minutes after midnight, on the wall clock. */
  at?: Time;
  /** The IANA zone its time is in, when the writer named one (a task fixed to another place); otherwise the device's own. */
  zone?: string;
  remind?: Remind[];
  /** The day a one-off task was done. */
  done?: Day;
  /** One of the book's kinds of task, by key. */
  kind?: string;
  /** The piece it's about, and the passage in it. */
  piece?: string;
  quote?: string;
  /** Entries it's about, beyond those its prose mentions. */
  entries: string[];
  created?: string;
  body: string;
  bodyLine: number;
  file: string;
}

/** A line of a module's log: its item as the module reads it, and where it is. */
export interface LogLine {
  item: unknown;
  line: number;
}

/** An occurrence of a repeating task, ticked done or skipped: a line of tasks/_done.yaml. */
export interface TaskTick {
  task: string;
  on: Day;
  skipped?: boolean;
  /** Its line in the log. */
  line: number;
}

/** What a record is: the base's kinds of record, or a module's record type's key ("event"). */
export type RecordKind = "book" | "section" | "piece" | "entity" | "relationship" | "note" | "task" | (string & {});

export interface RecordRef {
  kind: RecordKind;
  id: string;
  file: string;
  /** Entity type key, for entities. */
  type?: string;
  /** Level key, for sections. */
  level?: string;
}

/** Every record with an ID, in discovery order. Duplicate IDs appear more than once. */
export function allRecords(novel: Book): RecordRef[] {
  const out: RecordRef[] = [];
  if (novel.config?.id) out.push({ kind: "book", id: novel.config.id, file: novel.manifest });
  // Outer levels first: of two sections with one ID, the outer one is found first.
  const depth = (s: Section) => novel.kind.levels.findIndex((l) => l.key === s.level);
  for (const s of [...novel.allSections].sort((a, b) => depth(a) - depth(b))) out.push({ kind: "section", id: s.id, file: s.file, level: s.level });
  for (const s of novel.allPieces) out.push({ kind: "piece", id: s.id, file: s.file });
  for (const e of novel.entities) out.push({ kind: "entity", id: e.id, file: e.file, type: e.type });
  for (const r of novel.relationships) out.push({ kind: "relationship", id: r.id, file: r.file });
  for (const r of novel.moduleRecords) out.push({ kind: r.type, id: r.id, file: r.file });
  for (const n of novel.notes) out.push({ kind: "note", id: n.id, file: n.file });
  for (const t of novel.tasks) out.push({ kind: "task", id: t.id, file: t.file });
  for (const f of novel.moduleFiles) out.push({ kind: f.type, id: f.id, file: f.file });
  return out;
}

/** Index of records by ID (first occurrence wins). */
export function indexById(novel: Book): Map<string, RecordRef> {
  const map = new Map<string, RecordRef>();
  for (const r of allRecords(novel)) if (!map.has(r.id)) map.set(r.id, r);
  return map;
}

export function entityById(novel: Book, id: string): Entity | undefined {
  return novel.entities.find((e) => e.id === id);
}

export function pieceById(novel: Book, id: string): Piece | undefined {
  return novel.allPieces.find((s) => s.id === id);
}

/** The innermost level of the book's kind: the one whose sections hold the pieces. */
export const pieceLevel = (book: Book) => book.kind.levels.at(-1)!.key;

/** The book's sections at a level, in reading order. */
export const sectionsAt = (book: Book, level: string) => book.sections.filter((s) => s.level === level);

/** The sections that hold the pieces (a novel's chapters), in reading order. */
export const pieceSections = (book: Book) => sectionsAt(book, pieceLevel(book));

/**
 * Sections or pieces in the order they're listed to go to one: newest first in a kind whose pieces are
 * read so (a journal's), else in reading order. The book's order files keep reading order either way.
 */
export const listedOrder = <T>(book: Book, list: readonly T[]): T[] => (book.kind.newestFirst ? [...list].reverse() : [...list]);

/** The sections one level out from the pieces' (a novel's parts), in reading order: none in a book without that level. */
export function outerSections(book: Book): Section[] {
  const level = book.kind.levels.at(-2);
  return level ? sectionsAt(book, level.key) : [];
}

/** A section by its ID, listed or not. */
export const sectionById = (book: Book, id: string | undefined) => (id === undefined ? undefined : book.allSections.find((s) => s.id === id));

/**
 * What a piece is called where it's chosen from all of them (#216): its title, and where another has
 * the same title its section's too ("Prep, in Session 2"), as a campaign's sessions each have a Prep.
 */
export function pieceName(book: Book, piece: Pick<Piece, "id" | "title" | "sectionId">): string {
  const title = piece.title || "Untitled";
  if (!book.allPieces.some((p) => p.id !== piece.id && p.title === piece.title)) return title;
  const section = sectionById(book, piece.sectionId);
  return section?.title ? `${title}, in ${section.title}` : title;
}

/** The sections a piece is in, its own first, then each one out (D23): where it reads its levels' fields. */
export function sectionsOf(book: Book, piece: Piece): Section[] {
  const byId = sectionsById(book);
  const out: Section[] = [];
  for (let s = piece.sectionId === undefined ? undefined : byId.get(piece.sectionId); s; s = s.parentId === undefined ? undefined : byId.get(s.parentId)) out.push(s);
  return out;
}

const byIdOf = new WeakMap<Book, Map<string, Section>>();
function sectionsById(book: Book): Map<string, Section> {
  let m = byIdOf.get(book);
  if (!m) byIdOf.set(book, (m = new Map(book.allSections.map((s) => [s.id, s]))));
  return m;
}

/**
 * The section a piece reads field `key` from (D23): its nearest section whose level declares it. None
 * for a field the piece declares itself, or one no level of its kind declares.
 */
export function fieldSection(book: Book, piece: Piece, key: string): Section | undefined {
  const levels = book.kind.levels.filter((l) => l.fields?.some((f) => f.key === key)).map((l) => l.key);
  return levels.length ? sectionsOf(book, piece).find((s) => levels.includes(s.level)) : undefined;
}

const valuesOf = new WeakMap<Piece, Record<string, unknown>>();

/**
 * A piece's values as it reads them (D23): its own fields, with those its kind declares on a level
 * from its nearest section of that level, a scene's party being its session's. What views and
 * modules read a piece's fields by; what's written in the piece's file is `piece.fields`.
 */
export function pieceValues(book: Book, piece: Piece): Record<string, unknown> {
  if (!book.kind.levels.some((l) => l.fields?.length)) return piece.fields;
  let v = valuesOf.get(piece);
  if (!v) {
    v = { ...piece.fields };
    const sections = sectionsOf(book, piece);
    for (const level of book.kind.levels) {
      if (!level.fields?.length) continue;
      const s = sections.find((x) => x.level === level.key);
      for (const f of level.fields) {
        const keys = f.type.kind === "story-time" ? [f.key, f.type.durationKey] : [f.key];
        for (const k of keys) if (s?.fields[k] !== undefined) v[k] = s.fields[k];
      }
    }
    valuesOf.set(piece, v);
  }
  return v;
}

/** One of a piece's values as it reads it (D23): see pieceValues. */
export const fieldAt = (book: Book, piece: Piece, key: string): unknown => pieceValues(book, piece)[key];

/** A section's label in the book's kind: "Part", "Chapter". */
export const levelLabel = (book: Book, level: string) => book.kind.levels.find((l) => l.key === level)?.label ?? level;

/**
 * Relationships in effect at a scene: `since` is inclusive, `until` exclusive.
 * Read in story order (D32); a bound that isn't in it is ignored (the validator reports it).
 */
export function relationshipsAt(novel: Book, sceneId: string): Relationship[] {
  const order = storyOrder(novel);
  const place = (id: string | undefined) => (id === undefined ? undefined : order.get(id));
  const at = place(sceneId);
  if (at === undefined) return [];
  return novel.relationships.filter((r) => {
    const since = place(r.since);
    const until = place(r.until);
    return (since === undefined || since <= at) && (until === undefined || at < until);
  });
}

const MENTION: BracketRule = { open: "[", stop: /[\]\n]/g, close: /\]\(#([a-z]{2,8}_[0-9a-hjkmnp-tv-z]{6})\)/y, empty: true };

export interface Mention {
  text: string;
  id: string;
  /** 1-based line within the body. */
  line: number;
}

/** A picture in Markdown prose: `![alt](src "caption")` (D10). */
export interface Picture {
  alt: string;
  src: string;
  caption?: string;
  /** 1-based line within the body. */
  line: number;
}

const PICTURE: BracketRule = { open: "![", stop: /[\]\n]/g, close: /\]\(\s*(?:<(?=[^\s)>]))?(?=[^\s)>])/y, targetEnd: /[\s)>]/g, rest: />?(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?\s*\)/y, empty: true };

/** The pictures in Markdown prose. */
export function pictures(body: string): Picture[] {
  const out: Picture[] = [];
  body.split("\n").forEach((lineText, i) => {
    for (const m of bracketed(lineText, PICTURE)) {
      const caption = m.rest![1] ?? m.rest![2];
      out.push({ alt: m.inside, src: m.target, ...(caption ? { caption } : {}), line: i + 1 });
    }
  });
  return out;
}

/**
 * The repository path of a picture's `src`, written from the repository root as github.com reads it
 * (`/images/map.jpg` → `images/map.jpg`), or undefined for anything outside `images/`.
 */
export function picturePath(src: string): string | undefined {
  let path: string;
  try {
    path = decodeURI(src);
  } catch {
    return undefined;
  }
  if (!path.startsWith("/images/") || path.includes("\\") || /(^|\/)\.\.?(\/|$)/.test(path.slice(1))) return undefined;
  return path.slice(1);
}

/** A picture shown in prose, by its repository path under images/: what a gallery's card shows of a note (#202). */
export interface ShownPicture {
  path: string;
  alt: string;
  caption?: string;
}

/** The pictures under images/ in Markdown prose (a note's, say), in order: the reader compile and the server use. */
export function shownPictures(body: string): ShownPicture[] {
  return pictures(body).flatMap((p) => {
    const path = picturePath(p.src);
    return path ? [{ path, alt: p.alt, ...(p.caption ? { caption: p.caption } : {}) }] : [];
  });
}

/**
 * The pictures `book` shows, as repository paths: its cover, its entries' pictures, those in the
 * prose of its pieces, notes and modules' records (#200), and those its modules' files show (a mood
 * board's, #206). `except`: the entry whose own
 * picture doesn't count ("novel" for the cover), as it changes.
 */
export function picturesShown(book: Book, { except }: { except?: string } = {}): Set<string> {
  const shown = new Set<string>();
  if (book.config?.cover && except !== "novel") shown.add(book.config.cover);
  for (const e of book.entities) if (e.image && e.id !== except) shown.add(e.image);
  for (const r of [...book.allPieces, ...book.notes, ...book.moduleRecords]) {
    for (const p of pictures(r.body)) {
      const path = picturePath(p.src);
      if (path) shown.add(path);
    }
  }
  for (const f of book.moduleFiles) for (const path of f.pictures) shown.add(path);
  return shown;
}

/** Entity mentions (`[Name](#id)`) in Markdown prose. */
export function mentions(body: string): Mention[] {
  const out: Mention[] = [];
  body.split("\n").forEach((lineText, i) => {
    for (const m of bracketed(lineText, MENTION)) out.push({ text: m.inside, id: m.close[1]!, line: i + 1 });
  });
  return out;
}

/**
 * A word in a piece that looks like an entry's name but isn't it there (D19): the sentence it's in, as
 * core's passages give it, and which plain occurrence of the entry's names in that sentence (from 0).
 */
export interface NotName {
  entry: string;
  piece: string;
  sentence: string;
  nth: number;
}
