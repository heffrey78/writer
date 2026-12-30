import { parse } from "yaml";
import type { CompileHooks, CompileLayout } from "./compile.ts";
import type { EntityTypeDef } from "./ids.ts";
import type { BookKind, FieldDef, Noun } from "./kinds.ts";
import type { Book, LogLine, ModuleRecord, Piece } from "./model.ts";
import type { FileSource } from "./source.ts";
import type { Diagnostic, Severity } from "./types.ts";

/*
 * Modules (D14): first-party features some kinds want and others don't, such as story time or
 * plotlines. A module contributes only through these extension points, and a kind lists the modules
 * its books use. The app's entry points register the modules they ship (registerModule) before the
 * kinds that list them; the base never imports one. This is a module's core half: its web half
 * (views, commands) is registered in the web app the same way.
 */

/** What a check found: a diagnostic without its code and severity, which are the check's. */
export type Finding = Omit<Diagnostic, "code" | "severity">;

/** A check a module adds to the validator: one code, its severity, and what it finds in a loaded book. */
export interface ModuleCheck {
  code: string;
  severity: Severity;
  find(book: Book): Finding[];
}

export interface BookModule {
  /** Its name in a kind's `modules`: "story-time". */
  id: string;
  label: string;
  /** The modules it builds on, which a kind that lists it must list too: off-page events need story time. */
  needs?: readonly string[];
  /** Fields it adds to a piece, after the kind's own (declared as a kind declares them). */
  fields?: readonly FieldDef[];
  /** Entry types it adds to the codex, after the kind's own: the plotline. */
  entityTypes?: readonly EntityTypeDef[];
  /** Records of its own it keeps in the codex, a file each: the off-page event. */
  records?: readonly RecordTypeDef[];
  /** Files of its own it keeps in a folder of the book's, outside the codex: the mood board. */
  files?: readonly FileTypeDef[];
  /** Logs of its own it keeps at the book's root, a line for each thing that happened: a recipe cooked. */
  logs?: readonly LogTypeDef[];
  checks?: readonly ModuleCheck[];
  /** Its diagrams for the book's diagrams/ folder, and its section of their README. */
  snapshots?: (book: Book) => ModuleSnapshots;
  /** What it says about a piece among the piece's facts, after where it stands in the book: "A flashback: 3 days before “The Betrayal”." */
  facts?: (book: Book, piece: Piece) => string[];
  /** Where things are in story time, for what the base shows of places (the story-time module's). */
  clock?: StoryClock;
  /** Compile layouts a kind may name (BookKind.compileLayout): standard manuscript format. */
  layouts?: readonly CompileLayout[];
  /** What it adds to a compiled book: how an entry reads in the notes, a line under a piece's title, and back matter (citations' bibliography). */
  compile?: CompileHooks;
  /** What a book of the kind can be made instead (a novel kept as a journal, a Journal): one commit each. */
  conversions?: readonly Conversion[];
  /**
   * For a module only an earlier shape of a kind lists (D23, `before`): whether a book is still in that
   * shape, by its files, and the move out of it, a pure function of them. The base commits what it writes.
   */
  moveOn?: {
    needed(source: Pick<FileSource, "list" | "read">, kind: BookKind): Promise<boolean>;
    run(source: FileSource, book: Book, now: Date): Promise<{ writes: { path: string; content: string | null }[]; message: string }>;
  };
}

/**
 * A kind of record a module keeps (D14): one Markdown file each in its folder of the codex, front
 * matter then prose, as an off-page event is. The base loads them, checks their IDs, references and
 * mentions, lists them among what refers to an entry and compares them; the module reads them as it
 * needs, and shows them.
 */
export interface RecordTypeDef {
  /** What the base calls it among the book's records, and its pages' address: "event", /event/<id>. */
  key: string;
  prefix: string;
  /** Its folder in the codex: "events". No entry type's may be the same. */
  folder: string;
  /** What one is called ("Off-page event"), with a short name for once that's clear ("Event"). */
  noun: Noun;
  /** What they are together, where they're listed among the codex's entries: "Off the page". */
  group: string;
  /** What's said after one's title among pieces, as in a diagram: "off page". */
  aside: string;
  /**
   * Its fields, beyond its id and title: entry lists and a story time, declared as a piece's are, so
   * the base checks and compares them as it does a piece's. From the kind, which has the entry types.
   */
  fields(kind: BookKind): FieldDef[];
  /** Front-matter keys naming a piece of the book: an event's `scene`, the scene that dramatizes it. */
  pieceLinks?: readonly string[];
  /** Whether prose may mention one, as it may an entry. */
  mentionable?: boolean;
  /** The JSON Schema of its files' front matter. */
  schema: object;
}

/**
 * A kind of file a module keeps (D14): one YAML file each in a folder of the book's own, beside the
 * notes, as a mood board is (boards/<slug>.yaml). Not story facts, so outside the codex. The base loads
 * them, checks them against their schema, checks their IDs with every other record's, and keeps the
 * pictures they show; the module reads them as it needs, and shows them.
 */
export interface FileTypeDef {
  /** What the base calls one among the book's records, and its schema's name: "board". */
  key: string;
  prefix: string;
  /** Its folder, from the book's root: "boards". */
  folder: string;
  /** The JSON Schema of its files. */
  schema: object;
  /** The pictures a file shows, as repository paths (images/…), from its data: kept while it shows them. */
  pictures?(data: Record<string, unknown>): string[];
  /** The descriptions it gives them, by path, where it gives any: the gallery's names for them (#369). */
  descriptions?(data: Record<string, unknown>): Record<string, string>;
  /**
   * The picture menu's edits of a file's text (#372), each leaving the rest of it as it was: a picture
   * added (Copy to…, with its size where it's known), every showing of one taken off (Delete from the
   * book), and one shown in place of another (Replace…, everywhere).
   */
  addPicture?(text: string, picture: { path: string; alt: string; width?: number; height?: number }): string;
  removePicture?(text: string, path: string): string;
  replacePicture?(text: string, from: string, to: string): string;
}

/**
 * A log a module keeps (D14, D34): one YAML file at the book's root, a list with an item to a line, as
 * cooked.yaml is. Lines are only added or taken out, and git merges it line by line (its union driver),
 * so two devices each add theirs without a conflict. It's read leniently, as the tasks' log is: a line
 * that isn't one of its items is kept, left out of what's read, and reported as a warning.
 */
export interface LogTypeDef {
  /** What the base calls it, and where a loaded book has its lines: "cooked", book.logs.cooked. */
  key: string;
  /** Its file: "cooked.yaml". */
  file: string;
  /** What the file says of itself on its first line, for whoever reads it without the app. */
  header: string;
  /** An item read from its YAML, or undefined for what isn't one. */
  read(item: unknown): unknown;
  /** The warning for a line that isn't one, and what one is: "a cooking ({ recipe, on, … })". */
  code: string;
  what: string;
}

/** The line a book's .gitattributes needs so two devices' additions to a log merge line by line. */
export const logUnionLine = (log: Pick<LogTypeDef, "file">): string => `${log.file} merge=union`;

/** A log's lines read, each with its line number, and a warning for each that isn't one. */
export function readModuleLog(log: LogTypeDef, text: string): { lines: LogLine[]; diagnostics: Diagnostic[] } {
  const lines: LogLine[] = [];
  const diagnostics: Diagnostic[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    let item: unknown;
    try {
      item = line.startsWith("- ") ? log.read(parse(line.slice(2))) : undefined;
    } catch {
      item = undefined;
    }
    if (item === undefined) diagnostics.push({ severity: "warning", code: log.code, file: log.file, line: i + 1, message: `Line ${i + 1} isn't ${log.what}: it's left out` });
    else lines.push({ item, line: i + 1 });
  });
  return { lines, diagnostics };
}

/** A log with `line` (as it's written, "- { … }") added, every byte before it as it was. A new log starts with its header. */
export function appendLogLine(log: Pick<LogTypeDef, "header">, text: string, line: string): string {
  const base = text === "" ? `${log.header}\n` : text.endsWith("\n") ? text : `${text}\n`;
  return `${base}${line}\n`;
}

/**
 * Making a book of one kind into another (#39): the writes that do it, on the book as format 3 has it,
 * or why it can't be. IDs never change, so the kind it becomes names the old kind's prefixes as its
 * former ones. The base runs it in one commit, and redraws the book's diagrams and puts the new kind's
 * tools in it.
 */
export interface Conversion {
  /** The kind it makes the book, by its key: "journal". */
  to: string;
  /** Its command: "Make this book a journal…". */
  label: string;
  /** What it does, said before the writer agrees. */
  says: string;
  run(source: FileSource, book: Book): Promise<{ writes: { path: string; content: string | null }[]; notes: string[] } | { refused: string }>;
}

/** The conversions a book of the kind may have: its modules'. */
export const conversionsOf = (kind: BookKind): Conversion[] => modulesOf(kind).flatMap((m) => m.conversions ?? []);

/**
 * Story time as the base reads it (#30): the time some pieces span, and the order pieces and events
 * happen in. The base reads both only through the clock, so a kind whose modules keep none shows no
 * times and reads in reading order.
 */
export interface StoryClock {
  /** The story time some pieces span, as read: from "Day 1, 09:10" to "Day 3". */
  span(book: Book, pieces: Piece[]): { from: string; to: string } | undefined;
  /** The IDs of every piece in the reading order, and of the events that have a time, in the order they happen (D32). */
  order?(book: Book): string[];
}

/** A module's diagram snapshots: files by path from the book's root, and the lines of its README section. */
export interface ModuleSnapshots {
  files: readonly (readonly [string, string])[];
  readme: readonly string[];
}

/** A module's core half, typed. */
export const defineModule = (module: BookModule): BookModule => module;

const registry = new Map<string, BookModule>();

/** Make a module known: done by the app's entry points, for each module they ship, before the kinds. */
export function registerModule(module: BookModule): void {
  registry.set(module.id, module);
}

/**
 * The modules a kind's books use, in the order it lists them. Throws for one no entry point
 * registered, or one whose needs the kind doesn't list.
 */
export function modulesOf(kind: BookKind): BookModule[] {
  const ids = kind.modules ?? [];
  return ids.map((id) => {
    const module = registry.get(id);
    if (!module) throw new Error(`The ${kind.label} kind uses the module “${id}”, which isn't registered: the app's entry point registers the modules it ships`);
    const missing = module.needs?.find((n) => !ids.includes(n));
    if (missing) throw new Error(`The ${kind.label} kind uses the module “${id}”, which needs “${missing}”: list it too`);
    return module;
  });
}

/** The record types the kind's modules keep, in the order it lists them. */
export const recordTypesOf = (kind: BookKind): RecordTypeDef[] => modulesOf(kind).flatMap((m) => m.records ?? []);

/** The file types the kind's modules keep, in the order it lists them. */
export const fileTypesOf = (kind: BookKind): FileTypeDef[] => modulesOf(kind).flatMap((m) => m.files ?? []);

/** The logs the kind's modules keep, in the order it lists them. */
export const logTypesOf = (kind: BookKind): LogTypeDef[] => modulesOf(kind).flatMap((m) => m.logs ?? []);

/** A record type of the kind's modules, by its key. */
export const recordType = (kind: BookKind, key: string): RecordTypeDef | undefined => recordTypesOf(kind).find((t) => t.key === key);

const withModulesOf = new WeakMap<BookKind, BookKind>();
const complete = new WeakSet<BookKind>();

/**
 * A kind with what its modules add: their fields after its own. A kind with no modules is itself, and
 * a complete kind stays as it is, so this can be called on any kind, as often as needed.
 */
export function withModules(kind: BookKind): BookKind {
  if (!kind.modules?.length || complete.has(kind)) return kind;
  let full = withModulesOf.get(kind);
  if (!full) {
    const fields = [...kind.fields];
    for (const module of modulesOf(kind)) {
      for (const f of module.fields ?? []) {
        const clash = fields.find((g) => g.key === f.key);
        if (clash) throw new Error(`The module “${module.id}” declares the field “${f.key}”, which the ${kind.label} kind or another of its modules already has`);
        fields.push(f);
      }
    }
    const entityTypes = [...kind.entityTypes];
    for (const module of modulesOf(kind)) {
      for (const t of module.entityTypes ?? []) {
        if (entityTypes.some((u) => u.key === t.key || u.prefix === t.prefix)) throw new Error(`The module “${module.id}” declares the entry type “${t.key}”, whose key or prefix the ${kind.label} kind or another of its modules already has`);
        entityTypes.push(t);
      }
    }
    const records: RecordTypeDef[] = [];
    for (const module of modulesOf(kind)) {
      for (const r of module.records ?? []) {
        if ([...records, ...entityTypes].some((u) => u.key === r.key || u.prefix === r.prefix || u.folder === r.folder)) {
          throw new Error(`The module “${module.id}” keeps the record type “${r.key}”, whose key, prefix or folder the ${kind.label} kind or another of its modules already has`);
        }
        records.push(r);
      }
    }
    const files: FileTypeDef[] = [];
    const folders = Object.values(kind.folders);
    for (const module of modulesOf(kind)) {
      for (const f of module.files ?? []) {
        if ([...files, ...records, ...entityTypes].some((u) => u.key === f.key || u.prefix === f.prefix) || [...files.map((g) => g.folder), ...folders].includes(f.folder)) {
          throw new Error(`The module “${module.id}” keeps the file type “${f.key}”, whose key, prefix or folder the ${kind.label} kind or another of its modules already has`);
        }
        files.push(f);
      }
    }
    // A module's field a level keeps (D23) is the level's, after its own, and not the piece's.
    const onLevels = new Set(kind.levels.flatMap((l) => l.moduleFields ?? []));
    for (const key of onLevels) if (!fields.some((f) => f.key === key)) throw new Error(`The ${kind.label} kind keeps the field “${key}” on a level, but none of its modules declares it`);
    const levels = kind.levels.map((l) => (l.moduleFields?.length ? { ...l, fields: [...(l.fields ?? []), ...l.moduleFields.map((k) => fields.find((f) => f.key === k)!)], moduleFields: [] } : l));
    full = {
      ...kind,
      levels,
      fields: ordered(
        fields.filter((f) => !onLevels.has(f.key)),
        kind.fieldOrder,
      ),
      entityTypes: ordered(entityTypes, kind.entityTypeOrder),
    };
    withModulesOf.set(kind, full);
    complete.add(full);
  }
  return full;
}

/** Things with keys in the order a kind names (`order`), those it doesn't name after, each kept where it was. */
function ordered<T extends { key: string }>(items: T[], order: readonly string[] = []): T[] {
  const at = (x: T) => (order.includes(x.key) ? order.indexOf(x.key) : order.length);
  return items.map((x, i) => ({ x, i })).sort((a, b) => at(a.x) - at(b.x) || a.i - b.i).map(({ x }) => x);
}

/** The diagram snapshots of the book's modules, in the order its kind lists them. */
export function moduleSnapshots(book: Book): ModuleSnapshots[] {
  return modulesOf(book.kind).flatMap((m) => (m.snapshots ? [m.snapshots(book)] : []));
}

/** Every check of the book's modules, run on it. */
export function moduleDiagnostics(book: Book): Diagnostic[] {
  return modulesOf(book.kind).flatMap((m) => (m.checks ?? []).flatMap((c) => c.find(book).map((f): Diagnostic => ({ severity: c.severity, code: c.code, ...f }))));
}

/** What the book's modules say about a piece, in the order its kind lists them. */
export function moduleFacts(book: Book, piece: Piece): string[] {
  return modulesOf(book.kind).flatMap((m) => m.facts?.(book, piece) ?? []);
}

/** The book's story clock: the first of its modules that keeps one, if any does. */
export const storyClock = (book: Book): StoryClock | undefined => modulesOf(book.kind).find((m) => m.clock)?.clock;
