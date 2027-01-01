import {
  canNest,
  idsWithin,
  nestingCycles,
  nestingField,
  nestingProblem,
  backlinks,
  knownSet,
  manifestWithSet,
  planSet,
  readmeWithSet,
  setsFor,
  type SetPlan,
  editFrontMatter,
  fieldLabel,
  fieldTypes,
  HOLDS,
  LISTABLE,
  typePlural,
  type EntryFieldDef,
  type FieldChange,
  editYaml,
  addLinkEdits, withLink,
  bookLinks,
  changeLinkEdits,
  linkKinds,
  LINKS_FORMAT,
  relationshipsMovePlan,
  type FoldChoice, type LabelFold,
  type LinkSide,
  type RelationshipsMovePlan,
  linkText,
  linkThere,
  linkWhere,
  withNestingOffers,
  boundName,
  spansNaming,
  storyOrder,
  typesThatAre,
  type Link,
  type LinkChanges,
  type LinkRequest,
  mentionsOf,
  proseText,
  firstWords,
  UNTITLED_NOTE,
  indexById,
  loadBook,
  localDateTime,
  noteAboutText,
  mentionOf,
  proseAsSummary,
  entriesNamedBy,
  recordTypesOf,
  writtenField,
  nextSeriesSlot,
  SERIES,
  ID_PATTERN,
  RECORD_PREFIXES,
  reservedPrefixes,
  slugify,
  uniqueFileName,
  uniqueId,
  vocabulary,
  writtenItemProp,
  isNoteColor,
  NOTE_COLORS,
  type Book,
  type Entity,
  type NoteColor,
  type NotName,
  type Passage,
  mentionEdits,
  passagesOf,
  readFrontMatter,
  swapEdits,
  swapMentions,
  swapped,
  DIFFERENT_HEADER,
  differentLine,
  judgedDifferent,
  judgementFiles,
  NOT_NAMES_HEADER,
  notNameLine,
  ownDescriptions,
  pair,
  PICTURE_DESCRIPTIONS_FILE,
  pictures,
  picturesShown,
  readDifferent,
  readNotNames,
  setPictureDescription,
  unionLines,
  type FieldValue,
  type ItemProp,
  type EntityTypeDef,
  type Relationship,
  type StoryTime,
  type SeriesSlot,
  type SidebarFile,
  type YamlEdit,
  type YamlPath,
} from "@writer/core";
import { parse, stringify } from "yaml";
import { GITATTRIBUTES, hashText, IMAGES_DIR, MAX_IMAGE_BYTES, sniffImage } from "./files.ts";
import type { ManuscriptOperations } from "./manuscript.ts";
import { migrateBook, toolWrites } from "./migrate.ts";
import { undoneDescriptions } from "./picture-descriptions.ts";
import { OperationError, transaction, unionWrites, type FileWrite, type OperationResult } from "./operations.ts";
import { bookSource, filesPort, gitPort } from "./ports.ts";

/** Whether something may start or end at `id` (D32): a piece of the book's, or an entry that's an event. */
const isBound = (novel: Book, id: string): boolean => novel.allPieces.some((p) => p.id === id) || isEventEntry(novel, id);
const isEventEntry = (novel: Book, id: string): boolean => {
  const entry = novel.entities.find((e) => e.id === id);
  return !!entry && typesThatAre(novel, "happening").includes(entry.type);
};

/** The book's tools brought up to date, where something now starts or ends at an event: older ones refuse it (D32). */
const boundWrites = async (root: string, novel: Book, ...ids: unknown[]): Promise<FileWrite[]> => (ids.some((id) => typeof id === "string" && isEventEntry(novel, id)) ? toolWrites(root) : []);

/**
 * A list in an entry's fields (an entries field, D18), or a value that changes over the book, goes with
 * the book's tools brought up to date (none when they are), so its validator reads it.
 */
async function listWrites(root: string, novel: Book, fields: EntityFields["fields"], changes?: EntityFields["changes"], timed = false): Promise<FileWrite[]> {
  const list = Object.entries(fields ?? {}).find(([, v]) => Array.isArray(v));
  // An event's time (D31): only its front matter can hold one, and older tools don't know it does.
  if (!list && !changes?.length && !timed) return [];
  for (const c of changes ?? []) {
    if (!c || typeof c.field !== "string" || !/^[a-z][a-z0-9_]*$/.test(c.field)) throw new OperationError("BAD_REQUEST", "A change names a field by its key.");
    if (!isBound(novel, c.since)) throw new OperationError("BAD_REQUEST", `A change holds from ${vocabulary(novel.kind).piece.a} or an event there is, not “${String(c.since)}”.`);
  }
  return toolWrites(root);
}

/**
 * An entry's fields changed from `before` to `after`, as edits of the keys that changed alone, so the
 * rest of `fields:` (its comments, its layout, its order) stays byte for byte. Fields renamed or
 * reordered are written whole, in their new order.
 */
export function fieldEdits(before: Record<string, unknown>, after: Record<string, unknown>): YamlEdit[] {
  const was = Object.keys(before), now = Object.keys(after);
  if (!now.length) return was.length ? [{ path: ["fields"], remove: true }] : [];
  const kept = now.filter((k) => was.includes(k));
  const inOrder = kept.every((k, i) => k === was.filter((x) => now.includes(x))[i]) && now.slice(kept.length).every((k) => !was.includes(k)) && now.slice(0, kept.length).every((k) => was.includes(k));
  if (!inOrder) return [{ path: ["fields"], value: after }];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  // Set before removed, so fields: never empties on the way (it would be left as {} in flow style).
  return [
    ...now.filter((k) => !same(before[k], after[k])).flatMap((k) => listEdits(["fields", k], before[k], after[k]) ?? [{ path: ["fields", k], value: after[k] }]),
    ...was.filter((k) => !now.includes(k)).map((k): YamlEdit => ({ path: ["fields", k], remove: true })),
  ];
}

/**
 * A list changed item by item, so the comments and layout of the items that stay are kept: details
 * set or taken off, items added at its end, and items taken out. None (it's written whole) where its
 * items were put in another order, one is there twice, or it wasn't a list, or isn't one now.
 */
function listEdits(path: YamlPath, before: unknown, after: unknown): YamlEdit[] | undefined {
  if (!Array.isArray(before) || !Array.isArray(after) || !before.length || !after.length) return undefined;
  const isItem = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;
  const key = (x: unknown) => JSON.stringify(isItem(x) ? x["id"] : x);
  const was = before.map(key), now = after.map(key);
  if (new Set(was).size !== was.length || new Set(now).size !== now.length) return undefined;
  const kept = was.filter((k) => now.includes(k));
  if (!kept.every((k, i) => k === now[i])) return undefined;
  const changed = kept.flatMap((k, j): YamlEdit[] => {
    const i = was.indexOf(k), from: unknown = before[i], to: unknown = after[j];
    if (JSON.stringify(from) === JSON.stringify(to)) return [];
    if (!isItem(from) || !isItem(to)) return [{ path: [...path, i], value: to }];
    return [...new Set([...Object.keys(from), ...Object.keys(to)])]
      .filter((p) => JSON.stringify(from[p]) !== JSON.stringify(to[p]))
      .map((p): YamlEdit => (to[p] === undefined ? { path: [...path, i, p], remove: true } : { path: [...path, i, p], value: to[p] }));
  });
  // Added before any is taken out, so the list never empties on the way; taken out from its end, so the places before hold.
  const added = after.slice(kept.length).map((value: unknown, i): YamlEdit => ({ path: [...path, before.length + i], value }));
  const removed = was.flatMap((k, i) => (now.includes(k) ? [] : [i])).reverse().map((i): YamlEdit => ({ path: [...path, i], remove: true }));
  return [...changed, ...added, ...removed];
}

/** Refuse a time on an entry whose type isn't one of events (D31): nothing would read it. Taking one off is always allowed. */
function checkTime(type: EntityTypeDef | undefined, fields: EntityFields): void {
  if ((fields.when || fields.duration) && type?.is !== "happening") throw new OperationError("BAD_REQUEST", `Only an event has a time: ${type ? `${typePlural(type)} aren't events` : "this isn't one"}.`);
}

/** An event's time from `before` to `after`: only what changed of a date, or of a day and its time, so a comment beside the rest stays. */
function whenEdits(before: StoryTime | undefined, after: StoryTime | null): YamlEdit[] {
  if (!after) return before ? [{ path: ["when"], remove: true }] : [];
  if (!before || "at" in before !== "at" in after) return [{ path: ["when"], value: after }];
  const [was, now] = [before as Record<string, unknown>, after as Record<string, unknown>];
  return ["at", "day", "time"].flatMap((k): YamlEdit[] => (was[k] === now[k] ? [] : now[k] === undefined ? [{ path: ["when", k], remove: true }] : [{ path: ["when", k], value: now[k] }]));
}

/** A type's field declarations as the app sends them, checked and written plainly: only what each says. */
function checkFieldList(novel: Book, ofType: string, fields: unknown): EntryFieldDef[] {
  if (!Array.isArray(fields)) throw new OperationError("BAD_REQUEST", "A type's fields are a list.");
  const seen = new Set<string>();
  let nesting: string | undefined;
  return fields.map((raw: unknown): EntryFieldDef => {
    const f = (raw ?? {}) as Partial<EntryFieldDef>;
    const key = typeof f.key === "string" ? f.key : "";
    if (!/^[a-z][a-z0-9_]*$/.test(key)) throw new OperationError("BAD_REQUEST", `A field's key is lowercase letters, digits and _, starting with a letter: not “${key}”.`);
    if (seen.has(key)) throw new OperationError("BAD_REQUEST", `There are two fields “${key}”.`);
    seen.add(key);
    if (!f.holds || !HOLDS.includes(f.holds)) throw new OperationError("BAD_REQUEST", `What “${key}” holds isn't one Writer knows.`);
    const options = f.holds === "choice" ? [...new Set((f.options ?? []).map((o) => String(o).trim()).filter(Boolean))] : [];
    if (f.holds === "choice" && !options.length) throw new OperationError("BAD_REQUEST", `“${key}” is a choice: it needs its options.`);
    const entry = f.holds === "entry" || f.holds === "entries";
    const types = entry ? [...new Set(fieldTypes(f) ?? [])] : [];
    for (const type of types) if (!novel.entityTypes.some((t) => t.key === type)) throw new OperationError("BAD_REQUEST", `No entity type “${type}”.`);
    // D30: a type nests by one field, which holds one entry of its own type.
    if (f.nests) {
      const name = f.label?.trim() || fieldLabel({ key });
      const own = novel.entityTypes.find((t) => t.key === ofType)?.label.toLowerCase() ?? ofType;
      if (!canNest({ holds: f.holds, ...(f.type ? { type: f.type } : {}), ...(f.changes ? { changes: true } : {}), ...(f.symmetric ? { symmetric: true } : {}) }, ofType)) throw new OperationError("BAD_REQUEST", `“${name}” says what each ${own} is within, so it holds one ${own} and doesn't change over the book.`);
      if (nesting !== undefined) throw new OperationError("BAD_REQUEST", `“${nesting}” and “${name}” both say what each ${own} is within: only one field can.`);
      nesting = name;
    }
    const style = entry && f.style ? { ...(f.style.color ? { color: f.style.color } : {}), ...(f.style.line ? { line: f.style.line } : {}) } : {};
    return {
      key,
      ...(typeof f.label === "string" && f.label.trim() && f.label.trim() !== fieldLabel({ key }) ? { label: f.label.trim() } : {}),
      holds: f.holds,
      ...(options.length ? { options } : {}),
      ...(types.length ? { type: types.length === 1 ? types[0]! : types } : {}),
      ...(f.card ? { card: true } : {}),
      ...(f.changes ? { changes: true } : {}),
      ...(typeof f.heading === "string" && f.heading.trim() ? { heading: f.heading.trim() } : {}),
      ...(f.list && LISTABLE.includes(f.holds) ? { list: true } : {}),
      ...(entry && !f.symmetric && typeof f.reverse === "string" && f.reverse.trim() ? { reverse: f.reverse.trim() } : {}),
      // D29, as book.yaml writes it: two-way, the reverse on cards, the graph's say and its style.
      ...(entry && f.symmetric ? { symmetric: true } : {}),
      ...((entry && !f.symmetric && f.reverseCard ? { reverse_card: true } : {}) as object),
      ...(f.nests ? { nests: true } : {}),
      ...(entry && f.graph === false ? { graph: false } : {}),
      ...(Object.keys(style).length ? { style } : {}),
      ...(f.holds === "entries" && f.item?.length ? { item: checkItemProps(key, f.item) } : {}),
    };
  });
}

/**
 * What an entries field's items carry (D28), as the app sends it: each detail checked and written as the
 * declaration has it (its `card: false`, a scale's range and labels), never its worked-out options.
 */
function checkItemProps(field: string, props: readonly ItemProp[]): ItemProp[] {
  const seen = new Set<string>();
  return props.map((p) => {
    if (!/^[a-z][a-z0-9_]*$/.test(p.key ?? "") || p.key === "id") throw new OperationError("BAD_REQUEST", `A detail of “${field}” is named in lowercase letters, digits and _, and isn't “id”: not “${String(p.key)}”.`);
    if (seen.has(p.key)) throw new OperationError("BAD_REQUEST", `“${field}” has two details “${p.key}”.`);
    seen.add(p.key);
    const label = typeof p.label === "string" ? p.label.trim() : "";
    switch (p.kind) {
      case "choice": {
        const values = [...new Set(p.values.map((v) => String(v).trim()).filter(Boolean))];
        if (!values.length) throw new OperationError("BAD_REQUEST", `“${p.key}” is a choice: it needs its words.`);
        return writtenItemProp({ key: p.key, label, kind: "choice", values, ...(p.default && values.includes(p.default) ? { default: p.default } : {}), onCard: p.onCard !== false }) as unknown as ItemProp;
      }
      case "scale":
        if (!Number.isInteger(p.min) || !Number.isInteger(p.max) || p.min > p.max) throw new OperationError("BAD_REQUEST", `“${p.key}” is a scale: it needs whole numbers from low to high.`);
        return writtenItemProp({ key: p.key, label, kind: "scale", min: p.min, max: p.max, labels: p.labels ?? {}, options: {}, onCard: p.onCard !== false }) as unknown as ItemProp;
      case "text":
      case "time":
        return writtenItemProp({ key: p.key, label, kind: p.kind, onCard: p.onCard !== false }) as unknown as ItemProp;
      default:
        throw new OperationError("BAD_REQUEST", `What “${String((p as { key?: unknown }).key)}” carries isn't one Writer knows.`);
    }
  });
}

/** What an entity's front matter holds, apart from its ID. */
export interface EntityFields {
  name?: string;
  aliases?: string[];
  summary?: string | null;
  image?: string | null;
  image_focus?: [number, number] | null;
  fields?: Record<string, FieldValue>;
  /** Its fields' values from pieces on (D18, format 3), the whole list; null removes it. */
  changes?: FieldChange[] | null;
  /** When it happened, and for how long (D31): an event's; null removes it. */
  when?: StoryTime | null;
  duration?: string | null;
  tags?: string[];
}

export interface RelationshipFields {
  from?: string;
  to?: string;
  type?: string;
  since?: string | null;
  until?: string | null;
  note?: string | null;
}

/** A writer's note's fields (null removes one); `note` is its prose. */
export interface NoteFields {
  title?: string;
  tags?: string[] | null;
  /** The scenes it belongs to (heffrey78/gh-writer#222); taking a scene off takes its pin too. */
  scenes?: string[] | null;
  /** On a new note: the scenes, of its own, it's pinned in, taking the pin from the note pinned there before. */
  pinned?: string[];
  /** The color the writer gave it (D24); null takes it off. */
  color?: NoteColor | null;
  note?: string | null;
}

export interface EntityTypeFields {
  key: string;
  prefix: string;
  label: string;
  folder?: string;
  color?: string;
  /** Its entries are events (D31): each has a time of its own. */
  is?: "happening";
}

export interface RelationshipTypeFields {
  key: string;
  label: string;
  inverse_label?: string;
  symmetric?: boolean;
  from_types?: string[];
  to_types?: string[];
  /** How it's drawn: a palette slot and a line. */
  style?: { color?: SeriesSlot; line?: "solid" | "dashed" | "dotted" };
}

const LINES = ["solid", "dashed", "dotted"];

/** A style as the app may save it: only palette slots (never the status colours) and the three lines. */
function checkStyle(style: RelationshipTypeFields["style"]): void {
  if (!style) return;
  if (style.color !== undefined && !SERIES.some((s) => s.slot === style.color)) throw new OperationError("BAD_REQUEST", `“${style.color}” isn't one of the palette's colours.`);
  if (style.line !== undefined && !LINES.includes(style.line)) throw new OperationError("BAD_REQUEST", `A line is solid, dashed or dotted.`);
}

/** A commit message's prefix: the kind's short name for its codex, "Bible". */
const codex = (novel: Book) => vocabulary(novel.kind).codex.Short;

/** Where the book's relationships are: relationships.yaml in its kind's codex folder. */
const relationshipsFile = (novel: Book) => `${novel.kind.folders.codex}/relationships.yaml`;

/**
 * The story bible's changes, each one commit: entities of any type, relationships (including a change
 * at a scene), and the entity and relationship types themselves. `exclusive` holds writes off while
 * an operation runs.
 */
export class BibleOperations {
  readonly root: string;
  #exclusive: <T>(fn: () => Promise<T>) => Promise<T>;

  constructor(root: string, exclusive: <T>(fn: () => Promise<T>) => Promise<T>) {
    this.root = root;
    this.#exclusive = exclusive;
  }

  /**
   * Add an entity of `type` (an entity type key, built-in or custom). `wanted` is an ID the app picked
   * (for a mention written before the file): it must have the type's prefix and be unused, except
   * that asking again for one already made with that type and name (a retry) returns it unchanged.
   */
  createEntity(type: string, fields: EntityFields & { name: string }, notes = "", wanted?: string): Promise<OperationResult & { id: string; file: string }> {
    return this.#run(async (novel) => {
      const def = novel.entityTypes.find((t) => t.key === type);
      if (!def) throw new OperationError("BAD_REQUEST", `No entity type “${type}”.`);
      const name = required(fields.name, "name");
      checkTime(def, fields);
      const tools = await listWrites(this.root, novel, fields.fields, null, !!(fields.when || fields.duration));
      const ids = new Set(indexById(novel).keys());
      if (wanted !== undefined) {
        const made = novel.entities.find((e) => e.id === wanted);
        if (made && made.type === type && made.name === name) return { commit: null, files: [], id: made.id, file: made.file };
        if (ID_PATTERN.exec(wanted)?.[1] !== def.prefix || ids.has(wanted)) throw new OperationError("BAD_REQUEST", `“${wanted}” can't be a new ${def.label.toLowerCase()}'s ID.`);
      }
      const id = wanted ?? uniqueId(def.prefix, ids);
      const folder = `${novel.kind.folders.codex}/${def.folder}`;
      const taken = new Set(novel.entities.filter((e) => e.file.startsWith(`${folder}/`)).map((e) => e.file.slice(folder.length + 1)));
      const file = `${folder}/${uniqueFileName(slugify(name), ".md", taken)}`;
      const front = stringify({ id, ...clean({ ...fields, name }) }, { lineWidth: 0 });
      const content = `---\n${front}---\n${notes ? `\n${notes.trimEnd()}\n` : ""}`;
      const first = await this.#firstUse(novel, def);
      const result = await transaction(this.root, [{ path: file, content, base: null }, ...(first.length ? first : tools)], `${codex(novel)}: add ${name}`);
      return { ...result, id, file };
    });
  }

  /**
   * The first entry of a type the book's kind gained after the book was written (EntityTypeDef.later: its
   * events) writes the type's fields in book.yaml, with the book's tools, which don't know the type yet.
   */
  async #firstUse(novel: Book, def: EntityTypeDef): Promise<FileWrite[]> {
    if (!def.later || novel.config?.entity_fields?.[def.key] !== undefined) return [];
    const manifest = await this.#read(novel.manifest);
    const content = editYaml(manifest, [{ path: ["entity_fields", def.key], value: (def.fields ?? []).map(writtenField) }]);
    return [{ path: novel.manifest, content, base: hashText(manifest) }, ...(await toolWrites(this.root))];
  }

  /** An event of the book's, or why not. */
  #event(novel: Book, id: string): Entity {
    const event = novel.entities.find((e) => e.id === id);
    if (!event || !isEventEntry(novel, id)) throw new OperationError("NOT_FOUND", `No event “${id}”.`);
    return event;
  }

  /**
   * Write an event as a piece (D31): a new one at the end of `section`, with the event's name as its title,
   * its summary as the synopsis, its time, and the entries it names in the piece's fields of their types.
   * The event is kept, its field that holds a piece naming the new one (declared first where its type
   * has none), or removed: refused (REFERENCED) while anything refers to it.
   */
  writeEvent(id: string, { section, keep }: { section: string; keep: boolean }, manuscript: ManuscriptOperations): Promise<OperationResult & { piece: string; file: string }> {
    return this.#run(async (novel) => {
      const event = this.#event(novel, id);
      if (!keep) {
        const references = this.#references(novel, id);
        if (references.length) throw new OperationError("REFERENCED", `“${event.name}” is referred to in ${references.length} place${references.length === 1 ? "" : "s"}, so it's kept.`, { references });
      }
      const named = [...new Set(entriesNamedBy(novel, event).flatMap((n) => n.ids))].flatMap((x) => novel.entities.find((e) => e.id === x) ?? []);
      const builtin = new Set(novel.entityTypes.filter((t) => t.builtin).map((t) => t.key));
      const front: Record<string, unknown> = { synopsis: event.summary };
      for (const { key, type } of novel.kind.fields) {
        // A kind that keeps the time on a section (a campaign's session) has none on its pieces: the section's holds.
        if (type.kind === "story-time") Object.assign(front, { [key]: event.when, [type.durationKey]: event.duration });
        else if (type.kind === "entities" || type.kind === "own-entities") front[key] = named.filter((e) => (type.kind === "entities" ? e.type === type.entityType : !builtin.has(e.type))).map((e) => e.id);
      }
      const piece = await manuscript.sceneWrites(novel, section, { title: event.name, front: clean(front) });
      const text = await this.#read(event.file);
      const writes: FileWrite[] = [...piece.writes];
      if (!keep) writes.push({ path: event.file, content: null, base: hashText(text) });
      else {
        const fields = novel.entityTypes.find((t) => t.key === event.type)?.fields ?? [];
        let holder = fields.find((f) => f.holds === "piece")?.key;
        if (!holder) {
          holder = "written_as";
          for (let n = 2; fields.some((f) => f.key === holder); n++) holder = `written_as_${n}`;
          writes.push(...(await this.#rewriteFields(novel, [event.type], (_, now) => [...now, { key: holder!, holds: "piece" }])));
        }
        writes.push({ path: event.file, content: editFrontMatter(text, [{ path: ["fields", holder], value: piece.id }]), base: hashText(text) });
      }
      const message = `${vocabulary(novel.kind).content.One}: write “${event.name}” as ${vocabulary(novel.kind).piece.a}${keep ? "" : ", removing the event"}`;
      return { ...(await transaction(this.root, writes, message)), piece: piece.id, file: piece.file };
    });
  }

  /**
   * Make a note an event of the type `type` (D31): its title the event's name. A note of one plain line
   * is the event's summary, and the note is kept, naming the event, or removed. A longer one is always
   * kept, as what's said about the event: it starts with a mention of it (D20).
   */
  eventFromNote(noteId: string, { type, keep }: { type: string; keep: boolean }): Promise<OperationResult & { id: string; file: string }> {
    return this.#run(async (novel) => {
      const note = this.findNote(novel, noteId);
      const def = novel.entityTypes.find((t) => t.key === type && t.is === "happening");
      if (!def) throw new OperationError("BAD_REQUEST", `No type of event “${type}”.`);
      const id = uniqueId(def.prefix, new Set(indexById(novel).keys()));
      const summary = proseAsSummary(note.body);
      const folder = `${novel.kind.folders.codex}/${def.folder}`;
      const taken = new Set(novel.entities.filter((e) => e.file.startsWith(`${folder}/`)).map((e) => e.file.slice(folder.length + 1)));
      const file = `${folder}/${uniqueFileName(slugify(note.title), ".md", taken)}`;
      // An untitled note's title is its first words: not said twice.
      const front = stringify({ id, name: note.title, ...(summary && summary !== note.title ? { summary } : {}) }, { lineWidth: 0 });
      const longer = !!note.body.trim() && summary === undefined;
      const became = await this.noteBecame(novel, (path) => this.#read(path), noteId, id, keep || longer);
      if (longer) became.content = withProse(became.content as string, `${mentionOf({ id, name: note.title })}\n\n${note.body.replace(/^(?:[ \t]*\r?\n)+/, "")}`);
      const writes: FileWrite[] = [{ path: file, content: `---\n${front}---\n`, base: null }, became, ...(await this.#firstUse(novel, def))];
      return { ...(await transaction(this.root, writes, `Notes: make “${note.title}” an event${became.content === null ? ", removing the note" : ""}`)), id, file };
    });
  }

  /** Change an entity's fields (null removes one). A new name moves its file to match; nothing else changes. */
  updateEntity(id: string, base: string, changes: EntityFields): Promise<OperationResult & { file: string }> {
    return this.#run(async (novel) => {
      const entity = novel.entities.find((e) => e.id === id);
      if (!entity) throw new OperationError("NOT_FOUND", `No entity “${id}”.`);
      const { writes, file } = await this.#entityWrites(novel, entity, base, changes);
      this.#checkNesting(novel, [{ entity, fields: changes.fields }]);
      writes.push(...(await listWrites(this.root, novel, changes.fields, changes.changes, !!(changes.when || changes.duration))));
      const message = changes.name && changes.name !== entity.name ? `${codex(novel)}: rename ${entity.name} to ${changes.name}` : `${codex(novel)}: edit ${entity.name}`;
      return { ...(await transaction(this.root, writes, message)), file };
    });
  }

  /**
   * Change many entries at once (the index's table: a tag added to each, a field set on each), every
   * file checked against its base and written in one commit, named for what changed and on whom.
   */
  editEntries(edits: { id: string; base: string; changes: EntityFields }[]): Promise<OperationResult> {
    return this.#run(async (novel) => {
      if (!Array.isArray(edits) || !edits.length) throw new OperationError("BAD_REQUEST", "Nothing to change.");
      const writes: FileWrite[] = [];
      const entries: Entity[] = [];
      for (const edit of edits) {
        const entity = novel.entities.find((e) => e.id === edit?.id);
        if (!entity) throw new OperationError("NOT_FOUND", `No entity “${String(edit?.id)}”.`);
        if (entries.includes(entity)) throw new OperationError("BAD_REQUEST", `“${entity.name}” is changed twice.`);
        entries.push(entity);
        writes.push(...(await this.#entityWrites(novel, entity, String(edit.base ?? ""), edit.changes ?? {})).writes);
      }
      // Together: two that swap places make no cycle, though one alone would.
      this.#checkNesting(novel, edits.map((e, i) => ({ entity: entries[i]!, fields: e.changes?.fields })));
      // The book's tools once, however many entries hold a list.
      const lists = edits.find((e) => Object.values(e.changes?.fields ?? {}).some(Array.isArray) || e.changes?.changes?.length || e.changes?.when || e.changes?.duration);
      if (lists) writes.push(...(await listWrites(this.root, novel, lists.changes.fields, lists.changes.changes, true)));
      return transaction(this.root, writes, `${codex(novel)}: ${describeEdits(novel, edits, entries)}`);
    });
  }

  /** An entity's file with `changes` made, moved to match a new name; checked against `base`. */
  async #entityWrites(novel: Book, entity: Entity, base: string, changes: EntityFields): Promise<{ writes: FileWrite[]; file: string }> {
    const text = await this.#read(entity.file);
    if (hashText(text) !== base) throw new OperationError("STALE", `“${entity.name}” changed since it was read.`, { path: entity.file });
    if (changes.name !== undefined) required(changes.name, "name");
    checkTime(novel.entityTypes.find((t) => t.key === entity.type), changes);
    const edits = Object.entries(changes).flatMap(([key, value]): YamlEdit[] =>
      key === "when" ? whenEdits(entity.when, value as StoryTime | null) : value === null ? [{ path: [key], remove: true }] : key === "fields" ? fieldEdits(entity.fields, value as Record<string, unknown>) : [{ path: [key], value }],
    );
    const content = editFrontMatter(text, edits);
    if (changes.name && changes.name !== entity.name) {
      const folder = entity.file.slice(0, entity.file.lastIndexOf("/"));
      const taken = new Set(novel.entities.filter((e) => e.file.startsWith(`${folder}/`) && e.id !== entity.id).map((e) => e.file.slice(folder.length + 1)));
      const renamed = `${folder}/${uniqueFileName(slugify(changes.name), ".md", taken)}`;
      if (renamed !== entity.file) return { writes: [{ path: entity.file, content: null, base }, { path: renamed, content, base: null }], file: renamed };
    }
    return { writes: [{ path: entity.file, content, base }], file: entity.file };
  }

  /** Everything that refers to an entry: pieces, links, records, other entries, what starts or ends at it, and notes. */
  #references(novel: Book, id: string) {
    const links = backlinks(novel, id);
    const spans = spansNaming(novel, id);
    return [
      ...links.scenes.map((s) => ({ kind: "scene", id: s.scene.id, title: s.scene.title, via: s.via })),
      ...links.relationships.map((r) => ({ kind: "relationship", id: r.id, type: r.type, other: r.from === id ? r.to : r.from })),
      ...links.records.map((r) => ({ kind: r.type, id: r.id, title: r.title })),
      ...links.entries.map(({ entry, field }) => ({ kind: "entity", id: entry.id, title: entry.name, field: fieldLabel(field) })),
      // What starts or ends at it, where it's an event (D32), and isn't said above.
      ...spans.relationships.filter((r) => !links.relationships.includes(r)).map((r) => ({ kind: "relationship", id: r.id, type: r.type, other: r.from })),
      ...spans.entries.filter((e) => e.id !== id && !links.entries.some((l) => l.entry === e)).map((e) => ({ kind: "entity", id: e.id, title: e.name })),
      ...mentionsOf(novel, id).filter((r) => r.kind === "note"),
      // A note made into it, where it's an event.
      ...novel.notes.filter((n) => n.became === id && !mentionsOf(novel, id).some((r) => r.id === n.id)).map((n) => ({ kind: "note", id: n.id, title: n.title })),
    ];
  }

  /**
   * Remove an entity's file. If anything refers to it (scenes, prose, relationships, modules' records), it's
   * refused with every reference unless `confirm`; references are then left for the validator to report.
   */
  deleteEntity(id: string, base: string, confirm = false): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const entity = novel.entities.find((e) => e.id === id);
      if (!entity) throw new OperationError("NOT_FOUND", `No entity “${id}”.`);
      const references = this.#references(novel, id);
      if (references.length && !confirm) {
        throw new OperationError("REFERENCED", `“${entity.name}” is referred to in ${references.length} place${references.length === 1 ? "" : "s"}.`, { references });
      }
      // Its picture stays in the book, on the Pictures page (D36).
      return transaction(this.root, [{ path: entity.file, content: null, base }], `${codex(novel)}: remove ${entity.name}`);
    });
  }

  /**
   * Give an entity a picture (or a new one): `bytes` (JPEG or PNG, already resized by the app) saved
   * in images/ under a name from the entity's (images/ada-varn.jpg, with a suffix if taken), and its
   * `image` and `image_focus` set, in one commit. A picture it had before stays in the book (D36), unless
   * this is the same one cropped again (`recrop`), which takes its place where nothing else shows it.
   */
  setPicture(id: string, base: string, bytes: Uint8Array, focus?: [number, number], { recrop = false }: { recrop?: boolean } = {}): Promise<OperationResult & { file: string; image: string }> {
    return this.#run(async (novel) => {
      const entity = novel.entities.find((e) => e.id === id);
      if (!entity) throw new OperationError("NOT_FOUND", `No entity “${id}”.`);
      const text = await this.#read(entity.file);
      if (hashText(text) !== base) throw new OperationError("STALE", `“${entity.name}” changed since it was read.`, { path: entity.file });
      const own = recrop ? this.#ownPicture(novel, entity.image, id) : undefined;
      const image = await this.imagePath(slugify(entity.name), checkImage(bytes), own);
      const content = editFrontMatter(text, [{ path: ["image"], value: image }, focus ? { path: ["image_focus"], value: checkFocus(focus) } : { path: ["image_focus"], remove: true }]);
      const writes: FileWrite[] = [{ path: image, content: bytes }, { path: entity.file, content, base }];
      if (own && own !== image) {
        writes.push({ path: own, content: null });
        // The same picture under another name keeps the description it was given.
        const said = ownDescriptions(novel).get(own);
        const lines = said && (await this.#read(PICTURE_DESCRIPTIONS_FILE));
        if (said && lines) writes.push({ path: PICTURE_DESCRIPTIONS_FILE, content: setPictureDescription(setPictureDescription(lines, own, null), image, said), base: hashText(lines) });
      }
      const message = entity.image ? `${codex(novel)}: change the picture of ${entity.name}` : `${codex(novel)}: add a picture of ${entity.name}`;
      return { ...(await transaction(this.root, writes, message)), file: entity.file, image };
    });
  }

  /** Take an entity's picture away: its `image` and `image_focus` cleared, in one commit. Its file stays in the book (D36). */
  removePicture(id: string, base: string): Promise<OperationResult & { file: string }> {
    return this.#run(async (novel) => {
      const entity = novel.entities.find((e) => e.id === id);
      if (!entity) throw new OperationError("NOT_FOUND", `No entity “${id}”.`);
      const text = await this.#read(entity.file);
      if (hashText(text) !== base) throw new OperationError("STALE", `“${entity.name}” changed since it was read.`, { path: entity.file });
      if (!entity.image) return { commit: null, files: [], file: entity.file };
      const content = editFrontMatter(text, [{ path: ["image"], remove: true }, { path: ["image_focus"], remove: true }]);
      return { ...(await transaction(this.root, [{ path: entity.file, content, base }], `${codex(novel)}: remove the picture of ${entity.name}`)), file: entity.file };
    });
  }

  /** Give the book a cover (or a new one): images/cover.jpg (or .png) and `cover:` in book.yaml, in one commit. The one before stays in the book (D36). */
  setCover(bytes: Uint8Array): Promise<OperationResult & { cover: string }> {
    return this.#run(async (novel) => {
      const old = novel.config?.cover;
      const cover = await this.imagePath("cover", checkImage(bytes));
      const writes: FileWrite[] = [{ path: cover, content: bytes }, { path: novel.manifest, content: editYaml(await this.#read(novel.manifest), [{ path: ["cover"], value: cover }]) }];
      return { ...(await transaction(this.root, writes, old ? "Change the book's cover" : "Add a cover to the book")), cover };
    });
  }

  /** Take the cover away: `cover:` out of book.yaml, in one commit. Its file stays in the book (D36). */
  removeCover(): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const old = novel.config?.cover;
      if (!old) return { commit: null, files: [] };
      const writes: FileWrite[] = [{ path: novel.manifest, content: editYaml(await this.#read(novel.manifest), [{ path: ["cover"], remove: true }]) }];
      return transaction(this.root, writes, "Remove the book's cover");
    });
  }

  /** Add a relationship. */
  createRelationship(fields: RelationshipFields & { from: string; to: string; type: string }): Promise<OperationResult & { id: string }> {
    return this.#run(async (novel) => {
      // A moved book's links are its entries' (D29): its relationships' IDs retired, none is made again.
      if ((novel.config?.schema_version ?? 3) >= LINKS_FORMAT) throw new OperationError("BAD_REQUEST", "This book's links are written in its entries now: add a link instead.");
      this.#checkRelationship(novel, fields);
      const id = uniqueId(RECORD_PREFIXES.relationship, new Set(indexById(novel).keys()));
      const record = { id, ...clean(fields) };
      const content = await this.#appendRelationship(novel, record);
      const result = await transaction(this.root, [{ path: relationshipsFile(novel), content }, ...(await boundWrites(this.root, novel, fields.since, fields.until))], `${codex(novel)}: ${this.#describe(novel, fields)}`);
      return { ...result, id };
    });
  }

  /** Add several relationships (one of a type from each of many entries, say), in one commit. */
  addRelationships(records: (RelationshipFields & { from: string; to: string; type: string })[]): Promise<OperationResult & { ids: string[] }> {
    return this.#run(async (novel) => {
      if (!Array.isArray(records) || !records.length) throw new OperationError("BAD_REQUEST", "Nothing to add.");
      const taken = new Set(indexById(novel).keys());
      const ids: string[] = [];
      let content: string | undefined;
      for (const fields of records) {
        this.#checkRelationship(novel, fields ?? {});
        const id = uniqueId(RECORD_PREFIXES.relationship, taken);
        taken.add(id);
        ids.push(id);
        content = await this.#appendRelationship(novel, { id, ...clean(fields) }, content);
      }
      const first = records[0]!;
      const message = records.length === 1 ? this.#describe(novel, first) : `${records.length} “${first.type}” relationships`;
      return { ...(await transaction(this.root, [{ path: relationshipsFile(novel), content: content! }, ...(await boundWrites(this.root, novel, ...records.flatMap((r) => [r.since, r.until])))], `${codex(novel)}: add ${message}`)), ids };
    });
  }

  /**
   * Undo `commit` (one of the app's own, just made): each of its `files` put back as it was before it,
   * byte for byte, in one commit. Refused if any of them has changed since the commit, so nothing
   * written after it is lost.
   */
  undo(commit: string, files: string[]): Promise<OperationResult> {
    return this.#exclusive(async () => {
      const git = gitPort();
      const info = await git.commitInfo(this.root, commit).catch(() => null);
      const parent = info?.parents[0];
      if (!info || !parent) throw new OperationError("NOT_FOUND", "There's nothing to undo there.");
      if (!Array.isArray(files) || !files.length) throw new OperationError("BAD_REQUEST", "Nothing to undo.");
      const writes: FileWrite[] = [];
      for (const path of files) {
        if (typeof path !== "string") throw new OperationError("BAD_REQUEST", "A file is named by its path.");
        // How git merges the book's files isn't the writer's change to undo.
        if (path === GITATTRIBUTES) continue;
        const [after, before] = [await git.readFile(this.root, commit, path), await git.readFile(this.root, parent, path)];
        // The pictures' own descriptions a line at a time, since later changes move others (D36).
        if (path === PICTURE_DESCRIPTIONS_FILE) {
          writes.push(await undoneDescriptions(this.root, before, after));
          continue;
        }
        const now = await filesPort().read(filesPort().join(this.root, path));
        if (!sameBytes(now ?? null, after)) throw new OperationError("STALE", `“${path}” changed since, so it wasn't undone.`, { path });
        // Text as text (written back as the same bytes), a picture as its bytes.
        writes.push({ path, content: before === null ? null : path.startsWith(`${IMAGES_DIR}/`) ? before : new TextDecoder("utf-8", { ignoreBOM: true }).decode(before) });
      }
      const subject = info.message.split("\n")[0]!.trim();
      return transaction(this.root, writes, `Undo “${subject}”`);
    });
  }

  /** Edit a relationship's fields in place (null removes one). */
  updateRelationship(id: string, changes: RelationshipFields): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const { index, relationship } = this.#find(novel, id);
      this.#checkRelationship(novel, { ...relationship, ...nullsToUndefined(changes) });
      const text = await this.#read(relationshipsFile(novel));
      const content = editYaml(
        text,
        Object.entries(changes).map(([key, value]) => (value === null ? { path: ["relationships", index, key], remove: true as const } : { path: ["relationships", index, key], value })),
      );
      return transaction(this.root, [{ path: relationshipsFile(novel), content }, ...(await boundWrites(this.root, novel, changes.since, changes.until))], `${codex(novel)}: edit ${this.#describe(novel, relationship)}`);
    });
  }

  /**
   * Change a relationship from scene `at` on: the current record ends there, and a new one (with the new
   * type or note) starts there and runs as long as the old one did.
   */
  changeRelationship(id: string, at: string, changes: { type?: string; note?: string | null }): Promise<OperationResult & { id: string }> {
    return this.#run(async (novel) => {
      const { index, relationship } = this.#find(novel, id);
      this.#checkSpan(novel, relationship.since, at, "The change must come after the relationship starts.");
      this.#checkSpan(novel, at, relationship.until, "The change must come before the relationship ends.");
      const next = clean({
        from: relationship.from,
        to: relationship.to,
        type: changes.type ?? relationship.type,
        since: at,
        until: relationship.until,
        note: changes.note === undefined ? relationship.note : changes.note,
      });
      this.#checkRelationship(novel, next as RelationshipFields);
      const newId = uniqueId(RECORD_PREFIXES.relationship, new Set(indexById(novel).keys()));
      const ended = editYaml(await this.#read(relationshipsFile(novel)), [{ path: ["relationships", index, "until"], value: at }]);
      const content = await this.#appendRelationship(novel, { id: newId, ...next }, ended);
      const result = await transaction(this.root, [{ path: relationshipsFile(novel), content }, ...(await boundWrites(this.root, novel, at))], `${codex(novel)}: ${this.#describe(novel, relationship)} becomes ${next.type} at “${boundName(novel, at)}”`);
      return { ...result, id: newId };
    });
  }

  /** End a relationship at scene `at` (it no longer holds from there). */
  endRelationship(id: string, at: string): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const { index, relationship } = this.#find(novel, id);
      this.#checkSpan(novel, relationship.since, at, "The end must come after the relationship starts.");
      const content = editYaml(await this.#read(relationshipsFile(novel)), [{ path: ["relationships", index, "until"], value: at }]);
      return transaction(this.root, [{ path: relationshipsFile(novel), content }, ...(await boundWrites(this.root, novel, at))], `${codex(novel)}: ${this.#describe(novel, relationship)} ends at “${boundName(novel, at)}”`);
    });
  }

  deleteRelationship(id: string): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const { index, relationship } = this.#find(novel, id);
      const content = editYaml(await this.#read(relationshipsFile(novel)), [{ path: ["relationships", index], remove: true }]);
      return transaction(this.root, [{ path: relationshipsFile(novel), content }], `${codex(novel)}: remove ${this.#describe(novel, relationship)}`);
    });
  }

  /**
   * Add a link by its kind, between two entries in the kind's own direction (D29, #437): written once,
   * where the kind of link lives. A field's in its holding entry's file (a two-way field's in the file of
   * the end it was added from, where that end's type has it); a relationship type's in relationships.yaml.
   * Refused, writing nothing, where the same link is there already over a shared span, from either end.
   */
  async addLink(req: LinkRequest): Promise<OperationResult & { file: string }> {
    const { heldIn, ...result } = await this.addLinks([req]);
    return { ...result, file: heldIn[0]! };
  }

  /**
   * Add several links in one commit (#554), each checked and written as `addLink` says, with the ones
   * before it there already. One that's refused refuses them all: nothing is written. `heldIn`: the
   * files the links are in.
   */
  addLinks(reqs: readonly LinkRequest[]): Promise<OperationResult & { heldIn: string[] }> {
    return this.#run(async (book) => {
      if (!Array.isArray(reqs) || !reqs.length) throw new OperationError("BAD_REQUEST", "Nothing to add.");
      // A kind's field for entries within entries (D30), first used in a book from before it: declared
      // with the link, in the one commit.
      const known = new Set(linkKinds(book).map((k) => k.key));
      let novel = reqs.some((r) => !known.has(r?.kind)) ? withNestingOffers(book) : book;
      const taken = new Set(indexById(novel).keys());
      const declared = new Map<string, EntryFieldDef>();
      // Each file as it's read, and with the links so far.
      const texts = new Map<string, { base: string; text: string }>();
      const textOf = async (path: string) => {
        if (!texts.has(path)) {
          const text = await this.#read(path);
          texts.set(path, { base: text, text });
        }
        return texts.get(path)!;
      };
      for (const req of reqs) {
        const where = linkWhere(novel, req);
        if ("problem" in where) throw new OperationError("BAD_REQUEST", where.problem);
        for (const at of [req.since, req.until]) this.#checkBound(novel, at);
        this.#checkSpan(novel, req.since, req.until, "A link ends after it begins.");
        const there = linkThere(novel, req);
        if (there) throw new OperationError("BAD_REQUEST", `That's there already: ${linkText(novel, there, req.from)}.`);
        if ("relationship" in where) {
          const fields = { from: where.from, to: where.to, type: where.relationship, ...(req.since ? { since: req.since } : {}), ...(req.until ? { until: req.until } : {}), ...(req.note?.trim() ? { note: req.note.trim() } : {}) };
          this.#checkRelationship(novel, fields);
          const id = uniqueId(RECORD_PREFIXES.relationship, taken);
          taken.add(id);
          const file = await textOf(relationshipsFile(novel));
          file.text = await this.#appendRelationship(novel, { id, ...fields }, file.text);
          novel = { ...novel, relationships: [...novel.relationships, { id, ...fields, file: relationshipsFile(novel), index: novel.relationships.length }] };
          continue;
        }
        const { entry, field } = where;
        const edits = addLinkEdits(entry, field, req, where.other);
        if ("problem" in edits) throw new OperationError("BAD_REQUEST", edits.problem);
        if (!known.has(req.kind)) declared.set(entry.type, field);
        const file = await textOf(entry.file);
        file.text = editFrontMatter(file.text, edits);
        // The next may go in the same entry: it has this one by then.
        novel = { ...novel, entities: novel.entities.map((e) => (e.id === entry.id ? withLink(e, field, req, where.other) : e)) };
      }
      const declares = declared.size ? await this.#rewriteFields(book, [...declared.keys()], (type, now) => [...now, declared.get(type)!]) : [];
      const writes = [...texts].map(([path, { base, text }]) => ({ path, content: text, base: hashText(base) }));
      const said = `${codex(novel)}: ${this.#linkWords(novel, reqs[0]!)}${reqs.length > 1 ? `, and ${reqs.length - 1} more` : ""}`;
      return { ...(await transaction(this.root, [...declares, ...writes, ...(await boundWrites(this.root, novel, ...reqs.flatMap((r) => [r.since, r.until])))], said)), heldIn: [...texts.keys()] };
    });
  }

  /**
   * Change a link where it's written (#437): its begin and end, its note, its item's details; null takes
   * one off. `base` is the hash of the file it's written in, where the caller read it: refused if that
   * file changed since.
   */
  changeLink(id: string, changes: LinkChanges, base?: string): Promise<OperationResult> {
    return this.#linkEdit(id, base, (novel, link) => {
      // Only what's new is checked: a link's note can be changed though the event it starts at has lost its time.
      for (const at of [changes.since === link.since ? undefined : changes.since, changes.until === link.until ? undefined : changes.until]) this.#checkBound(novel, at);
      this.#checkSpan(novel, changes.since === undefined ? link.since : changes.since, changes.until === undefined ? link.until : changes.until, "A link ends after it begins.");
      return { changes, words: `edit ${linkText(novel, link).replace(": ", " ")}` };
    });
  }

  /** End a link at a piece or an event, `at` (#437, D32): it no longer holds from there. */
  endLink(id: string, at: string, base?: string): Promise<OperationResult> {
    return this.#linkEdit(id, base, (novel, link) => {
      this.#checkBound(novel, at);
      this.#checkSpan(novel, link.since, at, "The end must come after the link begins.");
      return { changes: { until: at }, words: `${linkText(novel, link).replace(": ", " ")} ends at “${boundName(novel, at)}”` };
    });
  }

  /** Take a link out where it's written (#437). */
  removeLink(id: string, base?: string): Promise<OperationResult> {
    return this.#linkEdit(id, base, (novel, link) => ({ changes: "remove", words: `remove ${linkText(novel, link).replace(": ", " ")}` }));
  }

  /** A link found by its ID, changed (or taken out) in the file it's written in, as one commit. */
  #linkEdit(id: string, base: string | undefined, plan: (novel: Book, link: Link) => { changes: LinkChanges | "remove"; words: string }): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const link = bookLinks(novel).find((l) => l.id === id);
      if (!link) throw new OperationError("NOT_FOUND", "That link isn't there any more.");
      const { changes, words } = plan(novel, link);
      const message = `${codex(novel)}: ${words}`;
      const tools = changes === "remove" ? [] : await boundWrites(this.root, novel, changes.since, changes.until);
      if (link.relationship) {
        const path = relationshipsFile(novel);
        const text = await this.#read(path);
        if (base !== undefined && hashText(text) !== base) throw new OperationError("STALE", `“${path}” changed since it was read.`, { path });
        const at = ["relationships", link.relationship.index];
        const edits: YamlEdit[] =
          changes === "remove"
            ? [{ path: at, remove: true }]
            : (["since", "until", "note"] as const).flatMap((k): YamlEdit[] => (changes[k] === undefined ? [] : changes[k] === null || changes[k] === "" ? [{ path: [...at, k], remove: true }] : [{ path: [...at, k], value: changes[k] }]));
        return transaction(this.root, [{ path, content: editYaml(text, edits), base: hashText(text) }, ...tools], message);
      }
      const entry = novel.entities.find((e) => e.id === link.from)!;
      const text = await this.#read(entry.file);
      if (base !== undefined && hashText(text) !== base) throw new OperationError("STALE", `“${entry.name}” changed since it was read.`, { path: entry.file });
      const edits = changeLinkEdits(entry, link, changes);
      if ("problem" in edits) throw new OperationError("BAD_REQUEST", edits.problem);
      if (!edits.length) return { commit: null, files: [] };
      return transaction(this.root, [{ path: entry.file, content: editFrontMatter(text, edits), base: hashText(text) }, ...tools], message);
    });
  }

  /** A link to add, as a commit says it: "Voss Member of The Tide Choir". */
  #linkWords(novel: Book, req: Pick<LinkRequest, "kind" | "from" | "to">): string {
    const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
    const label = linkKinds(novel).find((k) => k.key === req.kind)?.label ?? req.kind;
    return `${name(req.from)} ${label} ${name(req.to)}`;
  }

  /**
   * Add a writer's note (D12): notes/<slug>.md, dated today, with `note` as its prose. Without a title,
   * as Keep makes one, it's notes/<id>.md with none, its first words its title, until settleNote names
   * the file from them.
   */
  createNote(fields: NoteFields): Promise<OperationResult & { id: string; file: string }> {
    return this.#run(async (novel) => {
      const titled = fields.title !== undefined && fields.title !== null && fields.title.trim() !== "";
      const title = titled ? required(fields.title, "title") : undefined;
      const pinned = fields.pinned ?? [];
      if (pinned.some((s) => !fields.scenes?.includes(s))) throw new OperationError("BAD_REQUEST", `A note is pinned only in ${vocabulary(novel.kind).piece.many} it's on.`);
      const { id, file, write } = this.newNote(novel, { ...fields, title });
      // A scene has one pinned note: the one there before is unpinned in the same commit.
      const unpinned: FileWrite[] = [];
      for (const other of novel.notes.filter((n) => n.pinned.some((s) => pinned.includes(s)))) {
        const text = await this.#read(other.file);
        const pins = other.pinned.filter((s) => !pinned.includes(s));
        unpinned.push({ path: other.file, content: editFrontMatter(text, [pins.length ? { path: ["pinned"], value: pins } : { path: ["pinned"], remove: true }]), base: hashText(text) });
      }
      // Untitled, the book's validator is brought up to date with it, so it reads a note without a title.
      const tools = title ? [] : await toolWrites(this.root);
      const what = title ?? (firstWords(fields.note ?? "") || UNTITLED_NOTE);
      return { ...(await transaction(this.root, [write, ...unpinned, ...tools], `Notes: add “${what}”`)), id, file };
    });
  }

  /**
   * A new note's file, for a change that writes one among others: a module's too (a recipe cooked,
   * #495). It's named from its title; without one, it has a placeholder's name until the note is left.
   */
  newNote(novel: Book, fields: NoteFields): { id: string; file: string; write: FileWrite } {
    const id = uniqueId(RECORD_PREFIXES.note, new Set(indexById(novel).keys()));
    const file = fields.title ? this.#noteFileName(novel, fields.title) : this.#placeholderFile(novel, id);
    const front = editYaml("", [
      { path: ["id"], value: id },
      ...(fields.title ? [{ path: ["title"], value: fields.title }] : []),
      ...(fields.tags?.length ? [{ path: ["tags"], value: fields.tags }] : []),
      ...(fields.scenes?.length ? [{ path: ["scenes"], value: this.#checkScenes(novel, fields.scenes) }] : []),
      ...(fields.pinned?.length ? [{ path: ["pinned"], value: fields.pinned }] : []),
      // Local date and time to the second, so a day's notes still list newest first.
      { path: ["created"], value: localDateTime(new Date()) },
    ]);
    return { id, file, write: { path: file, content: withProse(`---\n${front}---\n`, fields.note ?? ""), base: null } };
  }

  /**
   * A note left (closed, or another opened), as Keep settles one. Untitled and empty, nothing of it set
   * (tags, pieces, color), it's removed: nothing was written. Untitled with words, its file, still
   * notes/<id>.md, is named from its first words, once, so later edits don't move it again. Titled anew
   * while it was open (`named`), its file follows the title, as a new title always moved it: deferred to
   * here, so the file doesn't move under the words being written. Its ID never changes. `file` is null
   * when it was removed.
   */
  settleNote(id: string, { base, named = false }: { base?: string; named?: boolean } = {}): Promise<OperationResult & { file: string | null }> {
    return this.#run(async (novel) => {
      const note = this.findNote(novel, id);
      const text = await this.#read(note.file);
      if (base !== undefined && hashText(text) !== base) throw new OperationError("STALE", `“${note.title}” changed since it was read.`, { path: note.file });
      const placeholder = note.file === this.#placeholderFile(novel, note.id);
      const untitled = note.untitled === true;
      const words = firstWords(note.body);
      if (untitled && !note.body.trim() && !note.tags.length && !note.scenes.length && !note.color && !note.became) {
        return { ...(await transaction(this.root, [{ path: note.file, content: null, base: hashText(text) }], `Notes: remove an empty note`)), file: null };
      }
      const file = untitled ? (placeholder && words ? this.#noteFileName(novel, words, note.file) : note.file) : named ? this.#noteFileName(novel, note.title, note.file) : note.file;
      if (file === note.file) return { commit: null, files: [], file };
      const writes: FileWrite[] = [{ path: note.file, content: null, base: hashText(text) }, { path: file, content: text, base: null }];
      if (untitled) writes.push(...(await toolWrites(this.root)));
      return { ...(await transaction(this.root, writes, `Notes: name “${note.title}”`)), file };
    });
  }

  /** Change a note's title (its file moves to match), tags, scenes, color or prose (`note`). `base`: the file's hash as read. */
  updateNote(id: string, changes: NoteFields, { base }: { base?: string } = {}): Promise<OperationResult & { file: string }> {
    return this.#run(async (novel) => {
      const note = this.findNote(novel, id);
      if (changes.title !== undefined) required(changes.title, "title");
      if (changes.color != null && !isNoteColor(changes.color)) throw new OperationError("BAD_REQUEST", `A note's color is one of ${NOTE_COLORS.join(", ")}, not “${String(changes.color)}”.`);
      const text = await this.#read(note.file);
      if (base !== undefined && hashText(text) !== base) throw new OperationError("STALE", `“${note.title}” changed since it was read.`, { path: note.file });
      const edits: YamlEdit[] = [];
      if (changes.title !== undefined) edits.push({ path: ["title"], value: changes.title.trim() });
      if (changes.tags !== undefined) edits.push(changes.tags?.length ? { path: ["tags"], value: changes.tags } : { path: ["tags"], remove: true });
      if (changes.color !== undefined) edits.push(changes.color ? { path: ["color"], value: changes.color } : { path: ["color"], remove: true });
      if (changes.scenes !== undefined) {
        const scenes = this.#checkScenes(novel, changes.scenes ?? []);
        const pinned = note.pinned.filter((id) => scenes.includes(id));
        edits.push(scenes.length ? { path: ["scenes"], value: scenes } : { path: ["scenes"], remove: true });
        if (pinned.length !== note.pinned.length) edits.push(pinned.length ? { path: ["pinned"], value: pinned } : { path: ["pinned"], remove: true });
      }
      let content = editFrontMatter(text, edits);
      if (changes.note !== undefined) content = withProse(content, changes.note ?? "");
      const title = changes.title?.trim() || note.title;
      const file = title !== note.title ? this.#noteFileName(novel, title, note.file) : note.file;
      const writes: FileWrite[] = file === note.file ? [{ path: note.file, content, base: hashText(text) }] : [{ path: note.file, content: null, base: hashText(text) }, { path: file, content, base: null }];
      const message = title !== note.title ? `Notes: rename “${note.title}” to “${title}”` : `Notes: edit “${title}”`;
      return { ...(await transaction(this.root, writes, message)), file };
    });
  }

  /**
   * Pin a note to the top of a scene's notes, or unpin it (heffrey78/gh-writer#222). A scene has one pinned note: pinning
   * this one unpins the scene's other, in the same commit. Pinning in a scene the note isn't on puts it there.
   */
  pinNote(id: string, scene: string, pinned: boolean): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const note = this.findNote(novel, id);
      this.#checkScenes(novel, [scene]);
      const writes: FileWrite[] = [];
      const edit = async (n: Book["notes"][number], scenes: string[], pins: string[]) => {
        const text = await this.#read(n.file);
        const edits: YamlEdit[] = [];
        if (scenes.join() !== n.scenes.join()) edits.push(scenes.length ? { path: ["scenes"], value: scenes } : { path: ["scenes"], remove: true });
        if (pins.join() !== n.pinned.join()) edits.push(pins.length ? { path: ["pinned"], value: pins } : { path: ["pinned"], remove: true });
        if (edits.length) writes.push({ path: n.file, content: editFrontMatter(text, edits), base: hashText(text) });
      };
      if (pinned) {
        for (const other of novel.notes) if (other.id !== id && other.pinned.includes(scene)) await edit(other, other.scenes, other.pinned.filter((s) => s !== scene));
        await edit(note, note.scenes.includes(scene) ? note.scenes : [...note.scenes, scene], note.pinned.includes(scene) ? note.pinned : [...note.pinned, scene]);
      } else await edit(note, note.scenes, note.pinned.filter((s) => s !== scene));
      const title = novel.allPieces.find((s) => s.id === scene)?.title ?? scene;
      return transaction(this.root, writes, pinned ? `Notes: pin “${note.title}” in “${title}”` : `Notes: unpin “${note.title}” in “${title}”`);
    });
  }

  deleteNote(id: string, { base }: { base?: string } = {}): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const note = this.findNote(novel, id);
      const text = await this.#read(note.file);
      if (base !== undefined && hashText(text) !== base) throw new OperationError("STALE", `“${note.title}” changed since it was read.`, { path: note.file });
      return transaction(this.root, [{ path: note.file, content: null, base: hashText(text) }], `Notes: remove “${note.title}”`);
    });
  }

  /**
   * Promote a note to a scene (heffrey78/gh-writer#205): a new one at the end of `chapter`, its title the note's and its
   * prose the synopsis, its pictures (#200) the scene's prose, each on its own line as the note had it. The note is kept, `became` naming the scene, or removed; one commit. What a
   * module makes of a note (an off-page event) is its own, with noteBecame.
   */
  promoteNote(id: string, chapter: string, { keep }: { keep: boolean }, manuscript: ManuscriptOperations): Promise<OperationResult & { id: string; file: string }> {
    return this.#run(async (novel) => {
      const note = this.findNote(novel, id);
      const synopsis = proseText(note.body).replace(/\s+/g, " ").trim();
      const lines = note.body.split("\n");
      const shown = [...new Set(pictures(note.body).map((p) => p.line))].map((n) => lines[n - 1]!.trim());
      const scene = await manuscript.sceneWrites(novel, chapter, { title: note.title, front: synopsis ? { synopsis } : {}, ...(shown.length ? { body: `${shown.join("\n\n")}\n` } : {}) });
      const writes = [...scene.writes, await this.noteBecame(novel, (path) => this.#read(path), id, scene.id, keep)];
      const message = `Notes: write “${note.title}” as ${vocabulary(novel.kind).piece.a}${keep ? "" : ", removing the note"}`;
      return { ...(await transaction(this.root, writes, message)), id: scene.id, file: scene.file };
    });
  }

  /** What becomes of a note made into something (`made`, its ID): kept, `became` naming it, or removed. */
  async noteBecame(novel: Book, read: (path: string) => Promise<string | undefined>, id: string, made: string, keep: boolean): Promise<FileWrite> {
    const note = this.findNote(novel, id);
    const text = (await read(note.file)) ?? "";
    return keep ? { path: note.file, content: editFrontMatter(text, [{ path: ["became"], value: made }]), base: hashText(text) } : { path: note.file, content: null, base: hashText(text) };
  }

  /**
   * Move the book on, on its own, in one commit: its kind's earlier shape to the newest (`shape`, D23),
   * and entries' notes into the book's notes (`entryNotes`, D20).
   */
  migrate({ entryNotes = false, shape = false, links = false, sides, choices, labels, leaveOut }: { entryNotes?: boolean; shape?: boolean; links?: boolean; sides?: Record<string, LinkSide>; choices?: Record<string, FoldChoice>; labels?: Record<string, LabelFold>; leaveOut?: string[] } = {}): Promise<OperationResult & { migrated: boolean }> {
    return this.#exclusive(async () => {
      const { migration, result } = await migrateBook(this.root, undefined, { entryNotes, shape, links, ...(sides ? { sides } : {}), ...(choices ? { choices } : {}), ...(labels ? { labels } : {}), ...(leaveOut ? { leaveOut } : {}) });
      if (migration.status === "refused") throw new OperationError("BAD_REQUEST", migration.reason);
      return { ...(result ?? { commit: null, files: [] }), migrated: migration.status === "migrate" };
    });
  }

  /** What moving the book's relationships into its entries would do, as `sides` and `choices` ask (#443); undefined when it has none to move. */
  async linksMove({ sides, choices, labels, leaveOut }: { sides?: Record<string, LinkSide>; choices?: Record<string, FoldChoice>; labels?: Record<string, LabelFold>; leaveOut?: string[] } = {}): Promise<RelationshipsMovePlan | undefined> {
    const source = bookSource(this.root);
    const novel = await loadBook(source);
    if ((novel.config?.schema_version ?? 3) >= LINKS_FORMAT || (!novel.relationships.length && !novel.relationshipTypes.length)) return undefined;
    return relationshipsMovePlan(source, { ...(sides ? { sides } : {}), ...(choices ? { choices } : {}), ...(labels ? { labels } : {}), ...(leaveOut ? { leaveOut } : {}) });
  }

  /**
   * A change of a module's (D14), one commit: `fn` gives the writes and their message from the book as
   * it is, reading its files with `read`.
   */
  change<T extends object>(
    fn: (novel: Book, read: (path: string) => Promise<string | undefined>) => Promise<{ writes: FileWrite[]; message: string; extra: T }>,
    options: { undoable?: boolean } = {},
  ): Promise<OperationResult & T> {
    return this.#exclusive(async () => {
      const source = bookSource(this.root);
      const { writes, message, extra } = await fn(await loadBook(source), (path) => source.read(path));
      return { ...(await transaction(this.root, writes, message, options)), ...extra };
    });
  }

  /** Scene IDs that are scenes, each once; anything else is refused. */
  #checkScenes(novel: Book, ids: string[]): string[] {
    for (const id of ids) if (!novel.allPieces.some((s) => s.id === id)) throw new OperationError("BAD_REQUEST", `No ${vocabulary(novel.kind).piece.one} “${id}”.`);
    return [...new Set(ids)];
  }

  findNote(novel: Book, id: string) {
    const note = novel.notes.find((n) => n.id === id);
    if (!note) throw new OperationError("NOT_FOUND", `No note “${id}”.`);
    return note;
  }

  /** notes/<slug>.md for a title, unused by any other note (`own` is the note's file now, free to keep). */
  /** An untitled note's file until it settles: its ID, so nothing else is named so. */
  #placeholderFile(novel: Book, id: string): string {
    return `${novel.kind.folders.notes}/${id}.md`;
  }

  #noteFileName(novel: Book, title: string, own?: string): string {
    const folder = novel.kind.folders.notes;
    const taken = new Set(novel.notes.filter((n) => n.file !== own).map((n) => n.file.slice(folder.length + 1)));
    return `${folder}/${uniqueFileName(slugify(title), ".md", taken)}`;
  }

  /** A module's record file for a title, in its type's folder of the codex, unused by any other of the type (`own` is the record's file now, free to keep). */
  recordFileName(novel: Book, type: { key: string; folder: string }, title: string, own?: string): string {
    const folder = `${novel.kind.folders.codex}/${type.folder}`;
    const taken = new Set(novel.moduleRecords.filter((r) => r.type === type.key && r.file !== own && r.file.startsWith(`${folder}/`)).map((r) => r.file.slice(folder.length + 1)));
    return `${folder}/${uniqueFileName(slugify(title), ".md", taken)}`;
  }

  /**
   * Set the book's targets in book.yaml: the length to reach, by when, and the words a day aimed for
   * (null removes one). One commit.
   */
  updateTarget(changes: { words?: number | null; date?: string | null; daily?: number | null }): Promise<OperationResult> {
    return this.#run(async (novel) => {
      for (const key of ["words", "daily"] as const) {
        const v = changes[key];
        if (v !== undefined && v !== null && !(Number.isInteger(v) && v > 0)) throw new OperationError("BAD_REQUEST", `${key === "words" ? "The target length" : "The daily goal"} is a whole number of words, more than none.`);
      }
      if (changes.date !== undefined && changes.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(changes.date)) throw new OperationError("BAD_REQUEST", "The date is YYYY-MM-DD.");
      const current = { ...(novel.config?.target ?? {}) } as Record<string, unknown>;
      for (const [k, v] of Object.entries(changes)) if (v !== undefined) (v === null ? delete current[k] : (current[k] = v));
      // An empty target goes altogether, rather than leaving `target: {}`.
      const edits = Object.keys(current).length ? editsAt(["target"], changes as Record<string, unknown>) : [{ path: ["target"], remove: true as const }];
      const content = editYaml(await this.#read(novel.manifest), edits.filter((e) => !("value" in e) || e.value !== undefined));
      return transaction(this.root, [{ path: novel.manifest, content }], "Set the book's targets");
    });
  }

  /**
   * Set the writer's arrangement of the sidebar in book.yaml (#63), or remove it (null: the kind's
   * again). One commit.
   */
  updateSidebar(sidebar: SidebarFile | null): Promise<OperationResult> {
    return this.#run(async (novel) => {
      if (sidebar !== null) {
        if (typeof sidebar !== "object" || Array.isArray(sidebar)) throw new OperationError("BAD_REQUEST", "The sidebar is its groups' pages and the pages hidden, by key, or null.");
        const keys = (v: unknown) => Array.isArray(v) && v.every((k) => typeof k === "string" && /^[a-z][a-z0-9-]*$/.test(k));
        const { groups, hidden, bar, ...rest } = sidebar as Record<string, unknown>;
        const groupsOk = groups === undefined || (typeof groups === "object" && groups !== null && !Array.isArray(groups) && Object.entries(groups).every(([k, v]) => keys([k]) && keys(v)));
        if (Object.keys(rest).length || !groupsOk || (hidden !== undefined && !keys(hidden)) || (bar !== undefined && !keys(bar))) throw new OperationError("BAD_REQUEST", "The sidebar is its groups' pages, the pages hidden and a phone's bar, by key.");
      }
      const edit = sidebar === null ? { path: ["sidebar"], remove: true as const } : { path: ["sidebar"], value: sidebar };
      const content = editYaml(await this.#read(novel.manifest), [edit]);
      return transaction(this.root, [{ path: novel.manifest, content }], sidebar === null ? "The sidebar as the book's kind has it" : "Arrange the sidebar");
    });
  }

  /**
   * Edit the book's manifest (book.yaml), keeping its comments and layout: a module's
   * settings, such as when Day 1 is. One commit, with `message`.
   */
  editManifest(edits: YamlEdit[], message: string): Promise<OperationResult> {
    return this.#run(async (novel) => transaction(this.root, [{ path: novel.manifest, content: editYaml(await this.#read(novel.manifest), edits) }], message));
  }

  /** Add a custom entity type to book.yaml. Its folder is bible/<folder> (default: the key, plural). */
  createEntityType(fields: EntityTypeFields): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const key = required(fields.key, "key");
      if (!/^[a-z][a-z0-9_-]*$/.test(key)) throw new OperationError("BAD_REQUEST", "A type's key is lowercase letters, digits, - or _.");
      if (!/^[a-z]{2,8}$/.test(fields.prefix)) throw new OperationError("BAD_REQUEST", "A prefix is 2 to 8 lowercase letters.");
      if (novel.entityTypes.some((t) => t.key === key)) throw new OperationError("BAD_REQUEST", `There's already a type “${key}”.`);
      if (reservedPrefixes(novel.kind).has(fields.prefix) || novel.entityTypes.some((t) => t.prefix === fields.prefix)) {
        throw new OperationError("BAD_REQUEST", `The prefix “${fields.prefix}” is taken.`);
      }
      const folder = fields.folder ?? `${key}s`;
      if ([...novel.entityTypes, ...recordTypesOf(novel.kind)].some((t) => t.folder === folder)) {
        throw new OperationError("BAD_REQUEST", `Another type keeps its ${vocabulary(novel.kind).entity.many} in “${folder}” already.${recordTypesOf(novel.kind).some((t) => t.folder === folder) ? ` ${novel.kind.moveOn ? `${novel.kind.moveOn.label.replace(/…$/, "")} first, and the ${vocabulary(novel.kind).book.one} has events.` : ""}` : ""}`);
      }
      const def = clean({ key, prefix: fields.prefix, folder, label: required(fields.label, "label"), color: fields.color, is: fields.is === "happening" ? fields.is : undefined });
      const content = await this.#appendToList(novel.manifest, "entity_types", def);
      return transaction(this.root, [{ path: novel.manifest, content }, ...(def.is ? await toolWrites(this.root) : [])], `${codex(novel)}: add the ${fields.label} type`);
    });
  }

  /** The book's own tools brought up to date, where they aren't: written with what older ones don't read (a date that's only a year, D31). */
  updateTools(): Promise<OperationResult> {
    return this.#run(async () => transaction(this.root, await toolWrites(this.root), "Update Writer's tools"));
  }

  /** Change a custom entity type's label or colour. */
  updateEntityType(key: string, changes: { label?: string; color?: string | null }): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const custom = (novel.config?.entity_types ?? []) as { key: string }[];
      const index = custom.findIndex((t) => t.key === key);
      if (index < 0) throw new OperationError("NOT_FOUND", `No custom entity type “${key}”.`);
      const content = editYaml(await this.#read(novel.manifest), editsAt(["entity_types", index], changes));
      return transaction(this.root, [{ path: novel.manifest, content }], `${codex(novel)}: edit the ${key} type`);
    });
  }

  /**
   * Set the fields a type declares (D18, #164), in order: the book's own type's under its entry in
   * entity_types, a kind's type's under entity_fields, the whole list. `renames` moves a field's values
   * to its new key in every entry of the type that has one, in place. One commit, with the book's tools
   * brought up to date so its Action reads the declarations. A book in an older format is refused: it
   * has no place for them. `events` says whether the type's entries are events (D31), for one of the
   * book's own; left out, it stays as it is.
   */
  setTypeFields(type: string, fields: EntryFieldDef[], renames: { from: string; to: string }[] = [], events?: boolean): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const def = novel.entityTypes.find((t) => t.key === type);
      if (!def) throw new OperationError("NOT_FOUND", `No entity type “${type}”.`);
      const list = checkFieldList(novel, type, fields);
      const keys = new Set(list.map((f) => f.key));
      for (const r of renames) if (!keys.has(r.to) || r.from === r.to) throw new OperationError("BAD_REQUEST", `“${r.from}” can only be renamed to one of the type's fields.`);
      this.#checkNests(novel, type, list, renames);
      const at = def.builtin ? ["entity_fields", type] : ["entity_types", (novel.config?.entity_types ?? []).findIndex((t) => t.key === type), "fields"];
      const happens = def.is === "happening";
      if (events !== undefined && events !== happens && def.builtin) throw new OperationError("BAD_REQUEST", `Whether ${typePlural(def)} are events is the kind of book's to say.`);
      const is: YamlEdit[] = events === undefined || events === happens ? [] : [events ? { path: [...at.slice(0, -1), "is"], value: "happening" } : { path: [...at.slice(0, -1), "is"], remove: true }];
      const writes: FileWrite[] = [{ path: novel.manifest, content: editYaml(await this.#read(novel.manifest), [...is, { path: at, value: list }]) }];
      for (const entity of novel.entities.filter((e) => e.type === type)) {
        const moves = renames.filter((r) => entity.fields[r.from] !== undefined && entity.fields[r.to] === undefined);
        if (!moves.length) continue;
        const renamed = Object.fromEntries(Object.entries(entity.fields).map(([k, v]) => [moves.find((r) => r.from === k)?.to ?? k, v]));
        const text = await this.#read(entity.file);
        writes.push({ path: entity.file, content: editFrontMatter(text, fieldEdits(entity.fields, renamed)), base: hashText(text) });
      }
      writes.push(...(await toolWrites(this.root)));
      const renamedIn = writes.length > 1 && renames.length ? `, renaming ${renames.map((r) => `“${r.from}”`).join(", ")} in its entries` : "";
      return transaction(this.root, writes, `${codex(novel)}: the fields of ${typePlural(def)}${renamedIn}`);
    });
  }

  /** A type's fields as they'd be, refused where one that now nests (D30) would find entries within each other already. */
  #checkNests(novel: Book, type: string, fields: EntryFieldDef[], renames: { from: string; to: string }[] = []): void {
    const nests = fields.find((f) => f.nests);
    if (!nests || nestingField(novel, type)?.key === nests.key) return;
    const was = renames.find((r) => r.to === nests.key)?.from;
    const entities = novel.entities.map((e) => (e.type === type && was !== undefined && e.fields[nests.key] === undefined && e.fields[was] !== undefined ? { ...e, fields: { ...e.fields, [nests.key]: e.fields[was] } } : e));
    const [cycle] = nestingCycles({ entityTypes: novel.entityTypes.map((t) => (t.key === type ? { ...t, fields } : t)), entities }).filter((c) => c[0]!.type === type);
    if (cycle) throw new OperationError("BAD_REQUEST", `“${fieldLabel(nests)}” can't say what's within what yet: ${[...cycle, cycle[0]!].map((e) => e.name).join(" is within ")}. Change it in one of them first.`);
  }

  /** Refuse entries' fields that would put one within itself (D30): each entry's fields as they'd be, all of them or none for those not changing. */
  #checkNesting(novel: Book, changes: readonly { entity: Entity; fields: EntityFields["fields"] }[]): void {
    const parents = new Map<string, string | undefined>();
    for (const { entity, fields } of changes) {
      const key = nestingField(novel, entity.type)?.key;
      if (key === undefined || fields === undefined) continue;
      const to = fields?.[key];
      if (to !== entity.fields[key]) parents.set(entity.id, typeof to === "string" ? to : undefined);
    }
    const problem = nestingProblem(novel, parents);
    if (problem) throw new OperationError("BAD_REQUEST", problem);
  }

  /** Where a type's fields are declared in book.yaml: entity_fields for a kind's own type, its entry of entity_types for the book's. */
  #fieldsPath(novel: Book, type: string): YamlPath {
    const def = novel.entityTypes.find((t) => t.key === type)!;
    return def.builtin ? ["entity_fields", type] : ["entity_types", (novel.config?.entity_types ?? []).findIndex((t) => t.key === type), "fields"];
  }

  /**
   * book.yaml with each type's fields made `fields(type, its fields now)`, comments and layout kept:
   * where the book declares the type's fields, only the field added, taken out or changed key by key
   * is written; where it takes its kind's, the whole list, as setTypeFields does. One write, with the
   * book's tools brought up to date.
   */
  async #rewriteFields(novel: Book, types: readonly string[], fields: (type: string, now: readonly EntryFieldDef[]) => EntryFieldDef[]): Promise<FileWrite[]> {
    const manifest = await this.#read(novel.manifest);
    let text = manifest;
    for (const type of types) {
      const now = novel.entityTypes.find((t) => t.key === type)!.fields ?? [];
      const path = this.#fieldsPath(novel, type);
      const after = checkFieldList(novel, type, fields(type, now));
      this.#checkNests(novel, type, after);
      const declared = path.reduce<unknown>((at, k) => (at !== null && typeof at === "object" ? (at as Record<string | number, unknown>)[k] : undefined), parse(text));
      if (!Array.isArray(declared) || declared.length !== now.length) {
        text = editYaml(text, [{ path, value: after }]);
        continue;
      }
      const before = checkFieldList(novel, type, now) as unknown as Record<string, unknown>[];
      const written = after as unknown as Record<string, unknown>[];
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      const edits: YamlEdit[] = [];
      if (written.length > before.length) edits.push({ path: [...path, before.length], value: written.at(-1) });
      else if (written.length < before.length) edits.push({ path: [...path, before.findIndex((f, i) => !same(f, written[i]))], remove: true });
      else
        before.forEach((f, i) => {
          const to = written[i]!;
          for (const k of new Set([...Object.keys(f), ...Object.keys(to)])) if (!same(f[k], to[k])) edits.push(to[k] === undefined ? { path: [...path, i, k], remove: true } : { path: [...path, i, k], value: to[k] });
        });
      text = editYaml(text, edits);
    }
    return [{ path: novel.manifest, content: text, base: hashText(manifest) }, ...(await toolWrites(this.root))];
  }

  /**
   * A new kind of link (D29, #439): one entry or entries field, declared on the type that holds it, or
   * for a two-way field on each type it may hold, so a link between any two of them has a file to be
   * written in. One commit.
   */
  addLinkKind(holders: string[], field: EntryFieldDef): Promise<OperationResult & { kind: string }> {
    return this.#run(async (novel) => {
      if (field.holds !== "entry" && field.holds !== "entries") throw new OperationError("BAD_REQUEST", "A kind of link is a field holding an entry, or several.");
      const types = [...new Set(holders)];
      if (!types.length) throw new OperationError("BAD_REQUEST", "Say which type holds the link.");
      for (const type of types) {
        const def = novel.entityTypes.find((t) => t.key === type);
        if (!def) throw new OperationError("NOT_FOUND", `No entity type “${type}”.`);
        if ((def.fields ?? []).some((f) => f.key === field.key)) throw new OperationError("BAD_REQUEST", `${typePlural(def)} have a field “${field.key}” already: name the kind of link another way.`);
      }
      if (field.symmetric && types.some((t) => !(fieldTypes(field) ?? []).includes(t))) throw new OperationError("BAD_REQUEST", "A two-way link is held by the types it links.");
      const writes = await this.#rewriteFields(novel, types, (_, now) => [...now, field]);
      const kind = field.symmetric ? `*.${field.key}` : `${types[0]}.${field.key}`;
      return { ...(await transaction(this.root, writes, `${codex(novel)}: a new kind of link, “${fieldLabel(field)}”`)), kind };
    });
  }

  /** The types declaring a field kind of link (`<type>.<key>`, or a two-way `*.<key>` on each type that has it), and its key. */
  #kindHolders(novel: Book, kind: string): { key: string; types: string[]; label: string } {
    const found = linkKinds(novel).find((k) => k.key === kind);
    if (!found?.field) throw new OperationError("NOT_FOUND", found ? `“${found.label}” is a relationship type: it's changed with the book's relationship types until the book is moved.` : `There's no kind of link “${kind}”.`);
    const key = found.field.key;
    const types = found.symmetric ? novel.entityTypes.filter((t) => (t.fields ?? []).some((f) => f.key === key && f.symmetric)).map((t) => t.key) : [found.field.type];
    return { key, types, label: found.label };
  }

  /**
   * Change a field kind of link where it's declared (#439): its label, its reverse, its look, whether
   * the graph draws it and whether the card at its other end shows it. A two-way kind changes on every
   * type that declares it, in one commit. null takes a key off.
   */
  changeLinkKind(kind: string, changes: { label?: string | null; reverse?: string | null; style?: EntryFieldDef["style"] | null; graph?: boolean; reverseCard?: boolean }): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const { key, types, label } = this.#kindHolders(novel, kind);
      const changed = (f: EntryFieldDef): EntryFieldDef => {
        const out: Record<string, unknown> = { ...f };
        for (const [k, v] of Object.entries(changes)) {
          if (v === undefined) continue;
          if (v === null || (k === "graph" && v === true) || (k === "reverseCard" && v === false)) delete out[k];
          else out[k] = typeof v === "string" ? v.trim() : v;
        }
        return out as unknown as EntryFieldDef;
      };
      const writes = await this.#rewriteFields(novel, types, (_, now) => now.map((f) => (f.key === key ? changed(f) : f)));
      return transaction(this.root, writes, `${codex(novel)}: the kind of link “${changes.label?.trim() || label}”`);
    });
  }

  /** Remove a field kind of link (#439), refused while links of it are written, saying how many. */
  removeLinkKind(kind: string): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const { key, types, label } = this.#kindHolders(novel, kind);
      const count = new Set(bookLinks(novel).filter((l) => l.kind === kind).map((l) => `${l.from}>${l.to}`)).size;
      if (count) throw new OperationError("BAD_REQUEST", `${count === 1 ? "One link" : `${count} links`} of “${label}” ${count === 1 ? "is" : "are"} written: remove ${count === 1 ? "it" : "them"} first.`);
      const writes = await this.#rewriteFields(novel, types, (_, now) => now.filter((f) => f.key !== key));
      return transaction(this.root, writes, `${codex(novel)}: remove the kind of link “${label}”`);
    });
  }

  /** The sets of types (#196) the book's kind has, each with what adding it would do to the book's types now. */
  sets(): Promise<{ key: string; label: string; description: string; plan: SetPlan }[]> {
    return this.#run(async (novel) => setsFor(novel.kind).map((set) => ({ key: set.key, label: set.label, description: set.description, plan: planSet(set, novel.entityTypes) })));
  }

  /**
   * Add a set of types to the book (#213): its fields after each type's own and its types of its own
   * in book.yaml, comments and layout kept, and its attribution in the README. `use` names fields
   * (`type.key`) the book has to take as the set has them. Changes no entry's file. One commit, with
   * the book's tools brought up to date so its Action reads the declarations.
   */
  addSet(key: string, use: string[] = []): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const set = knownSet(key);
      if (!set || set.kind !== novel.kind.key) throw new OperationError("NOT_FOUND", `A ${vocabulary(novel.kind).book.one} has no set of types “${key}”.`);
      const taken = novel.entityTypes.filter((t) => !t.builtin && set.types.some((x) => x.key !== t.key && x.prefix === t.prefix));
      if (taken.length) throw new OperationError("BAD_REQUEST", `The prefix of ${taken.map((t) => t.label).join(", ")} is one the set needs.`);
      const plan = planSet(set, novel.entityTypes, use);
      const builtin = (type: string) => novel.entityTypes.find((t) => t.key === type)?.builtin ?? false;
      const manifest = await this.#read(novel.manifest);
      const writes: FileWrite[] = [{ path: novel.manifest, content: manifestWithSet(manifest, set, plan, builtin), base: hashText(manifest) }];
      const readme = await this.#read("README.md");
      const credited = readmeWithSet(readme, set);
      if (credited !== undefined) writes.push({ path: "README.md", content: credited, ...(readme ? { base: hashText(readme) } : { base: null }) });
      writes.push(...(await toolWrites(this.root)));
      return transaction(this.root, writes, `${codex(novel)}: add the ${set.label} set`);
    });
  }

  createRelationshipType(fields: RelationshipTypeFields): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const key = required(fields.key, "key");
      if (!/^[a-z][a-z0-9_-]*$/.test(key)) throw new OperationError("BAD_REQUEST", "A type's key is lowercase letters, digits, - or _.");
      if (novel.relationshipTypes.some((t) => t.key === key)) throw new OperationError("BAD_REQUEST", `There's already a relationship type “${key}”.`);
      for (const t of [...(fields.from_types ?? []), ...(fields.to_types ?? [])]) {
        if (!novel.entityTypes.some((e) => e.key === t)) throw new OperationError("BAD_REQUEST", `No entity type “${t}”.`);
      }
      checkStyle(fields.style);
      // Its own colour from the start, the first no type uses, so adding a type never repaints the others.
      const style = { color: fields.style?.color ?? nextSeriesSlot(novel), line: fields.style?.line ?? "solid" };
      const content = await this.#appendToList(novel.manifest, "relationship_types", clean({ ...fields, label: required(fields.label, "label"), style }));
      return transaction(this.root, [{ path: novel.manifest, content }], `${codex(novel)}: add the “${fields.label}” relationship`);
    });
  }

  updateRelationshipType(key: string, changes: Partial<Omit<RelationshipTypeFields, "key">>): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const index = novel.relationshipTypes.findIndex((t) => t.key === key);
      if (index < 0) throw new OperationError("NOT_FOUND", `No relationship type “${key}”.`);
      const { style, ...rest } = changes;
      checkStyle(style);
      // The style's own lines, so the rest of the type is left as written.
      const styleEdits = Object.entries(style ?? {}).map(([k, value]) => ({ path: ["relationship_types", index, "style", k], value }));
      const content = editYaml(await this.#read(novel.manifest), [...editsAt(["relationship_types", index], rest), ...styleEdits]);
      return transaction(this.root, [{ path: novel.manifest, content }], `${codex(novel)}: edit the “${key}” relationship`);
    });
  }

  /**
   * Link all (#137, #172): every place an entry's names are written as plain words (those Not a name
   * here leaves out aside) made a mention of it, `[words](#id)`, as the editor writes one; each piece
   * lists it as a mention there would (its characters, its locations); one commit. Only those bytes
   * change. `pieces` narrows it to some; refused if a piece changed since `bases` (its hash) was read.
   */
  linkNames(entry: string, pieces?: string[], bases: Record<string, string> = {}): Promise<OperationResult & { linked: number }> {
    return this.#run(async (novel) => {
      const target = novel.entities.find((e) => e.id === entry);
      if (!target) throw new OperationError("NOT_FOUND", `No entity “${entry}”.`);
      const byPiece = new Map<string, Passage[]>();
      for (const p of passagesOf(novel, entry)) {
        if (p.linked || !p.raw || (pieces && !pieces.includes(p.piece.id))) continue;
        // Plain words only: a mention's text can't hold brackets or a line break.
        if (/[[\]\n]/.test(p.piece.body.slice(...p.raw))) continue;
        byPiece.set(p.piece.id, [...(byPiece.get(p.piece.id) ?? []), p]);
      }
      const writes: FileWrite[] = [];
      let linked = 0;
      for (const passages of byPiece.values()) {
        const piece = passages[0]!.piece;
        const text = await this.#read(piece.file);
        const base = hashText(text);
        if (bases[piece.id] !== undefined && bases[piece.id] !== base) throw new OperationError("STALE", `“${piece.title}” changed since it was read.`, { path: piece.file });
        if (!text.endsWith(piece.body)) throw new OperationError("STALE", `“${piece.title}” changed since it was read.`, { path: piece.file });
        let body = piece.body;
        for (const p of [...passages].sort((x, y) => y.raw![0] - x.raw![0])) {
          body = `${body.slice(0, p.raw![0])}[${body.slice(...p.raw!)}](#${entry})${body.slice(p.raw![1])}`;
          linked++;
        }
        const file = text.slice(0, text.length - piece.body.length) + body;
        writes.push({ path: piece.file, content: editFrontMatter(file, mentionEdits(novel, file, piece.body, body)), base });
      }
      if (!writes.length) return { commit: null, files: [], linked: 0 };
      const w = vocabulary(novel.kind);
      return { ...(await transaction(this.root, writes, `${codex(novel)}: link ${target.name} in ${w.piece.count(writes.length)}`)), linked };
    });
  }

  /**
   * Merge `other` into `keep`, two entries of one type (#137, #173): every reference to `other` (in
   * prose, pieces' fields, entries' fields and changes, modules' records, notes, relationships, the
   * diagrams' layouts and the index's judgements) made one to `keep`, a list naming both left with one;
   * relationships between the two, and those that become twins of another, dropped. `keep` gains
   * `other`'s name and other names as other names, its tags, the fields it lacks, and its summary, time and
   * picture if it has none; `other`'s file goes. Neither has notes of its own (D20): notes that mention
   * `other` mention `keep` instead, and notes still in `other`'s file, not yet moved, become a note about
   * `keep`. One commit, refused if either entry's file changed since `bases` were read; undone by undo().
   */
  mergeEntries(keep: string, other: string, bases: { keep: string; other: string }): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const [k, o] = [novel.entities.find((e) => e.id === keep), novel.entities.find((e) => e.id === other)];
      if (!k || !o) throw new OperationError("NOT_FOUND", `No entity “${!k ? keep : other}”.`);
      if (k === o) throw new OperationError("BAD_REQUEST", "An entry can't be merged into itself.");
      if (k.type !== o.type) throw new OperationError("BAD_REQUEST", "Only entries of one type are merged.");
      const writes = new Map<string, FileWrite>();
      const text = async (path: string) => {
        const w = writes.get(path);
        if (w) return w.content as string | null;
        const bytes = await filesPort().read(filesPort().join(this.root, path));
        if (bytes === undefined) return null;
        const t = new TextDecoder().decode(bytes);
        writes.set(path, { path, content: t, base: hashText(bytes) });
        return t;
      };
      const put = (path: string, content: string | null) => {
        const w = writes.get(path)!;
        writes.set(path, { ...w, content });
      };
      for (const [id, path, base] of [[keep, k.file, bases?.keep], [other, o.file, bases?.other]] as const) {
        const t = await text(path);
        if (t === null || hashText(t) !== base) throw new OperationError("STALE", `“${novel.entities.find((e) => e.id === id)!.name}” changed since it was read.`, { path });
      }

      // The one kept: the other's names, tags, the fields it lacks, its summary and picture if it has none.
      const names = [...k.aliases, ...[o.name, ...o.aliases].filter((n) => n !== k.name && !k.aliases.includes(n))].filter((n, i, all) => all.indexOf(n) === i);
      const edits: YamlEdit[] = [];
      if (names.length !== k.aliases.length) edits.push({ path: ["aliases"], value: names });
      const tags = [...new Set([...k.tags, ...o.tags])];
      if (tags.length !== k.tags.length) edits.push({ path: ["tags"], value: tags });
      if (!k.summary?.trim() && o.summary?.trim()) edits.push({ path: ["summary"], value: o.summary });
      if (!k.when && o.when) edits.push({ path: ["when"], value: o.when }, ...(!k.duration && o.duration ? [{ path: ["duration"], value: o.duration }] : []));
      if (!k.image && o.image) edits.push({ path: ["image"], value: o.image }, ...(o.imageFocus ? [{ path: ["image_focus"], value: o.imageFocus }] : []));
      // Merged with one it was within, or one within it, at any depth, the one kept has the outer one's place (D30): never its own.
      const nests = nestingField(novel, k.type)?.key;
      const inside = nests !== undefined && idsWithin(novel, other).has(keep);
      const contains = idsWithin(novel, keep);
      const outer = nests === undefined ? undefined : o.fields[nests];
      const outside = typeof outer === "string" && outer !== keep && !contains.has(outer);
      const lacking = Object.entries(o.fields).filter(([key]) => k.fields[key] === undefined && (key !== nests || outside));
      if (inside) {
        const { [nests]: _, ...rest } = k.fields;
        const own = !outside ? rest : Object.fromEntries(Object.entries(k.fields).map(([key, v]) => [key, key === nests ? outer : v]));
        edits.push(...fieldEdits(k.fields, swapped({ ...own, ...Object.fromEntries(lacking) }, other, keep) as Record<string, unknown>));
      } else if (lacking.length) edits.push(...(Object.keys(k.fields).length ? lacking.map(([key, v]): YamlEdit => ({ path: ["fields", key], value: swapped(v, other, keep) })) : [{ path: ["fields"], value: swapped(Object.fromEntries(lacking), other, keep) }]));
      put(k.file, editFrontMatter((await text(k.file))!, edits));
      put(o.file, null);
      // Notes the other kept in its file, from before D20: a note about the one kept, so no word goes with the file.
      if (o.body.trim()) {
        const id = uniqueId(RECORD_PREFIXES.note, new Set(indexById(novel).keys()));
        const path = this.#noteFileName(novel, o.name);
        writes.set(path, { path, content: noteAboutText(k, id, localDateTime(new Date()), swapMentions(o.body.trim(), other, keep)), base: null });
      }

      // Every other file that names it.
      const files = new Set([...novel.allPieces.map((p) => p.file), ...novel.entities.filter((e) => e !== o).map((e) => e.file), ...novel.notes.map((n) => n.file), ...novel.moduleRecords.map((r) => r.file), novel.manifest]);
      for (const path of files) {
        const t = await text(path);
        if (t === null || !t.includes(other)) continue;
        const front = readFrontMatter(t);
        let next = front ? editFrontMatter(t, swapEdits(front, other, keep)) : t;
        const split = next.indexOf("\n---", 3);
        next = front && split > 0 ? next.slice(0, split) + swapMentions(next.slice(split), other, keep) : path.endsWith(".md") ? swapMentions(next, other, keep) : editYaml(next, swapEdits(parse(next), other, keep));
        if (next !== t) put(path, next);
      }

      // Relationships: the other's made the kept one's; between the two, or the twin of another, dropped.
      const relFile = relationshipsFile(novel);
      if (novel.relationships.some((r) => r.from === other || r.to === other)) {
        const relEdits: YamlEdit[] = [];
        const drop: number[] = [];
        const key = (r: Relationship) => JSON.stringify([r.from, r.to, r.type, r.since ?? null, r.until ?? null, r.note ?? null]);
        const seen = new Set(novel.relationships.filter((r) => r.from !== other && r.to !== other).map(key));
        for (const r of novel.relationships) {
          if (r.from !== other && r.to !== other) continue;
          const moved = { ...r, from: r.from === other ? keep : r.from, to: r.to === other ? keep : r.to };
          if (moved.from === moved.to || seen.has(key(moved))) drop.push(r.index);
          else {
            seen.add(key(moved));
            if (r.from === other) relEdits.push({ path: ["relationships", r.index, "from"], value: keep });
            if (r.to === other) relEdits.push({ path: ["relationships", r.index, "to"], value: keep });
          }
        }
        relEdits.push(...drop.sort((a, b) => b - a).map((i): YamlEdit => ({ path: ["relationships", i], remove: true })));
        put(relFile, editYaml((await text(relFile))!, relEdits));
      }

      // Where diagrams placed it: gone with it.
      const layouts = await text("diagrams/layouts.yaml");
      if (layouts?.includes(other)) {
        const gone = Object.entries(novel.layouts).filter(([, l]) => other in (l.nodes ?? {})).map(([d]): YamlEdit => ({ path: ["layouts", d, "nodes", other], remove: true }));
        put("diagrams/layouts.yaml", editYaml(layouts, gone));
      }

      // The index's judgements: a word not the other is not the kept one either; a pair with the other goes.
      const judgements = judgementFiles(novel.kind);
      const notNames = await text(judgements.notNames);
      if (notNames?.includes(other)) put(judgements.notNames, notNames.split(`entry: ${other},`).join(`entry: ${keep},`));
      const different = await text(judgements.different);
      if (different?.includes(other)) put(judgements.different, different.split(/(?<=\n)/).filter((l) => !l.includes(other)).join(""));

      // Only the files whose text changed, and the other's file, deleted.
      const out: FileWrite[] = [];
      for (const w of writes.values()) {
        if (w.content === null) out.push(w);
        else if (hashText(w.content as string) !== w.base) out.push(w);
      }
      return transaction(this.root, out, `${codex(novel)}: merge ${o.name} into ${k.name}`);
    });
  }

  // ——— The index's judgements (D19) ———

  /**
   * Keep that a word in a piece isn't the entry it looks like ("Not a name here"): a line added to the
   * index's not-names.yaml (made, with its header, if there's none), and the book's .gitattributes told
   * to merge that file line by line. Asked again, nothing changes.
   */
  notAName(judgement: NotName): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const entry = novel.entities.find((e) => e.id === judgement?.entry);
      const piece = novel.allPieces.find((p) => p.id === judgement?.piece);
      if (!entry || !piece) throw new OperationError("BAD_REQUEST", "A word that isn't a name is in a piece there is, and looks like an entry there is.");
      const n: NotName = { entry: entry.id, piece: piece.id, sentence: String(judgement.sentence ?? ""), nth: judgement.nth };
      if (!n.sentence.trim() || !Number.isInteger(n.nth) || n.nth < 0) throw new OperationError("BAD_REQUEST", "A word that isn't a name is found by its sentence and which time the name comes in it.");
      if (novel.notNames.some((x) => x.entry === n.entry && x.piece === n.piece && x.sentence === n.sentence && x.nth === n.nth)) return { commit: null, files: [] };
      const file = judgementFiles(novel.kind).notNames;
      const message = `${codex(novel)}: a word in “${piece.title || vocabulary(novel.kind).piece.one}” isn't ${entry.name}`;
      return transaction(this.root, [await this.#addLine(file, NOT_NAMES_HEADER, notNameLine(n)), ...(await this.#unionWrites(novel))], message);
    });
  }

  /** It's a name there after all: the judgement's line taken out. */
  forgetNotAName(judgement: NotName): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const file = judgementFiles(novel.kind).notNames;
      const write = await this.#removeLines(file, (line) => {
        const n = readNotNames(line, file).items[0];
        return !!n && n.entry === judgement?.entry && n.piece === judgement.piece && n.sentence === judgement.sentence && n.nth === judgement.nth;
      });
      const name = novel.entities.find((e) => e.id === judgement?.entry)?.name ?? "it";
      return write ? transaction(this.root, [write], `${codex(novel)}: offer ${name} there again`) : { commit: null, files: [] };
    });
  }

  /** Keep that two entries of a type look alike but aren't the same ("They're different"): a line in the index's different.yaml. */
  areDifferent(a: string, b: string): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const [x, y] = [novel.entities.find((e) => e.id === a), novel.entities.find((e) => e.id === b)];
      if (!x || !y || x === y) throw new OperationError("BAD_REQUEST", "They're different: two entries there are.");
      if (judgedDifferent(novel, a, b)) return { commit: null, files: [] };
      const file = judgementFiles(novel.kind).different;
      return transaction(this.root, [await this.#addLine(file, DIFFERENT_HEADER, differentLine([a, b])), ...(await this.#unionWrites(novel))], `${codex(novel)}: ${x.name} and ${y.name} are different`);
    });
  }

  /** They might be the same after all: the pair's line taken out. */
  forgetDifferent(a: string, b: string): Promise<OperationResult> {
    return this.#run(async (novel) => {
      const file = judgementFiles(novel.kind).different;
      const [x, y] = pair(a, b);
      const write = await this.#removeLines(file, (line) => {
        const p = readDifferent(line, file).items[0];
        return !!p && p[0] === x && p[1] === y;
      });
      const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
      return write ? transaction(this.root, [write], `${codex(novel)}: ${name(a)} and ${name(b)} might be the same`) : { commit: null, files: [] };
    });
  }

  /** `file` with `line` added at its end (made with `header` if it isn't there), checked against what was read. */
  async #addLine(file: string, header: string, line: string): Promise<FileWrite> {
    const bytes = await filesPort().read(filesPort().join(this.root, file));
    if (bytes === undefined) return { path: file, content: header + line, base: null };
    const text = new TextDecoder().decode(bytes);
    return { path: file, content: `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}`, base: hashText(bytes) };
  }

  /** `file` without the lines `drop` says to take out, or undefined if none is there. */
  async #removeLines(file: string, drop: (line: string) => boolean): Promise<FileWrite | undefined> {
    const bytes = await filesPort().read(filesPort().join(this.root, file));
    if (bytes === undefined) return undefined;
    const text = new TextDecoder().decode(bytes);
    const lines = text.split(/(?<=\n)/);
    const kept = lines.filter((l) => !(l.trim().startsWith("- ") && drop(l)));
    return kept.length === lines.length ? undefined : { path: file, content: kept.join(""), base: hashText(bytes) };
  }

  /** The book's .gitattributes with the judgements' files merged line by line (git's union driver), if it doesn't say so yet. */
  #unionWrites(novel: Book): Promise<FileWrite[]> {
    return unionWrites(this.root, unionLines(novel.kind));
  }

  // ——— Helpers ———

  /**
   * `image` (the picture of entity `owner`), if a new crop of it may take its place: a file in images/ that
   * nothing else shows. A picture kept elsewhere is the author's.
   */
  #ownPicture(novel: Book, image: string | undefined, owner: string): string | undefined {
    if (!image?.startsWith(`${IMAGES_DIR}/`) || image.split("/").some((s) => s === ".." || s === "." || s.startsWith("."))) return undefined;
    // Shown by anything else (the cover, another entry, a picture in the prose of a piece or a note), it stays.
    return picturesShown(novel, { except: owner }).has(image) ? undefined : image;
  }

  /** images/<slug><ext>, with a suffix if another file has the name; `replacing` (the picture it takes over) doesn't count. */
  async imagePath(slug: string, ext: string, replacing?: string): Promise<string> {
    const names = (await filesPort().list(filesPort().join(this.root, IMAGES_DIR))).map((e) => e.path);
    const taken = new Set(names.filter((n) => `${IMAGES_DIR}/${n}` !== replacing));
    return `${IMAGES_DIR}/${uniqueFileName(slug, ext, taken)}`;
  }

  #run<T>(fn: (novel: Book) => Promise<T>): Promise<T> {
    return this.#exclusive(async () => fn(await loadBook(bookSource(this.root))));
  }

  async #read(path: string): Promise<string> {
    const bytes = await filesPort().read(filesPort().join(this.root, path));
    return bytes === undefined ? "" : new TextDecoder().decode(bytes);
  }

  #find(novel: Book, id: string): { index: number; relationship: Relationship } {
    const relationship = novel.relationships.find((r) => r.id === id);
    if (!relationship) throw new OperationError("NOT_FOUND", `No relationship “${id}”.`);
    return { index: relationship.index, relationship };
  }

  #checkRelationship(novel: Book, r: RelationshipFields): void {
    for (const end of [r.from, r.to]) {
      if (!end || !novel.entities.some((e) => e.id === end)) throw new OperationError("BAD_REQUEST", `No entity “${end ?? ""}”.`);
    }
    if (!r.type || !novel.relationshipTypes.some((t) => t.key === r.type)) throw new OperationError("BAD_REQUEST", `No relationship type “${r.type ?? ""}”.`);
    for (const at of [r.since, r.until]) if (at && !isBound(novel, at)) throw new OperationError("BAD_REQUEST", `No ${vocabulary(novel.kind).piece.one} or event “${at}”.`);
    this.#checkSpan(novel, r.since ?? undefined, r.until ?? undefined, "A relationship must start before it ends.");
  }

  /** What a link is to start or end at: a piece in the book's order, or an event that has a time to be placed by (D32). */
  #checkBound(novel: Book, id: string | null | undefined): void {
    if (!id || storyOrder(novel).has(id)) return;
    if (isEventEntry(novel, id)) throw new OperationError("BAD_REQUEST", `“${boundName(novel, id)}” has no time yet, so nothing can start or end at it: say when it happened first.`);
    throw new OperationError("BAD_REQUEST", `No ${vocabulary(novel.kind).piece.one} or event “${id}”.`);
  }

  /** `first` must come strictly before `second` in the story (D32), where both are given and placed in it. */
  #checkSpan(novel: Book, first: string | null | undefined, second: string | null | undefined, message: string): void {
    if (!first || !second) return;
    const order = storyOrder(novel);
    const a = order.get(first) ?? -1;
    const b = order.get(second) ?? -1;
    // An event that has lost its time is read as if it weren't there: nothing to be before or after.
    if ([[first, a], [second, b]].some(([id, at]) => at === -1 && isEventEntry(novel, id as string))) return;
    if (a >= 0 && b >= 0 && a < b) return;
    // Right by reading order: say why it isn't in the story.
    const read = (id: string) => novel.pieces.findIndex((p) => p.id === id);
    const flashback = a >= 0 && b >= 0 && first !== second && read(first) >= 0 && read(first) < read(second);
    throw new OperationError("BAD_REQUEST", flashback ? `${message} “${boundName(novel, second)}” happens before “${boundName(novel, first)}”.` : message);
  }

  #describe(novel: Book, r: { from?: string; to?: string; type?: string }): string {
    const name = (id?: string) => novel.entities.find((e) => e.id === id)?.name ?? id ?? "?";
    return `${name(r.from)} ${r.type} ${name(r.to)}`;
  }

  /** relationships.yaml with `record` appended (written fresh, in block style, when the list is empty). */
  async #appendRelationship(novel: Book, record: Record<string, unknown>, text?: string): Promise<string> {
    return this.#appendToList(relationshipsFile(novel), "relationships", record, text);
  }

  async #appendToList(path: string, key: string, item: Record<string, unknown>, text?: string): Promise<string> {
    const current = text ?? (await this.#read(path));
    const data = (current.trim() ? (parse(current) ?? {}) : {}) as Record<string, unknown>;
    const items = Array.isArray(data[key]) ? (data[key] as unknown[]) : [];
    if (items.length) return editYaml(current, [{ path: [key, items.length], value: item }]);
    // An empty list (`relationships: []`) or none: filled in as a block list.
    return editYaml(current, [{ path: [key], value: [item] }]);
  }

}

/** The extension for image bytes the app sent: JPEG or PNG, within GitHub's limit. */
export function checkImage(bytes: Uint8Array): ".jpg" | ".png" {
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new OperationError("BAD_REQUEST", "The image is larger than GitHub's 100 MB limit.");
  const format = sniffImage(bytes);
  if (!format) throw new OperationError("BAD_REQUEST", "That isn't a JPEG or PNG image.");
  return format.ext;
}

/** A focal point within the picture, rounded to three places. */
function checkFocus(focus: [number, number]): [number, number] {
  if (!Array.isArray(focus) || focus.length !== 2 || !focus.every((n) => typeof n === "number" && n >= 0 && n <= 1)) {
    throw new OperationError("BAD_REQUEST", "A focal point is two fractions, x and y, from 0 to 1.");
  }
  return [Math.round(focus[0] * 1000) / 1000, Math.round(focus[1] * 1000) / 1000];
}

export function required(value: string | undefined, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new OperationError("BAD_REQUEST", `A ${field} is required.`);
  return value.trim();
}

/** A Markdown file with its prose replaced, and its front matter kept byte for byte. */
export function withProse(text: string, prose: string): string {
  const m = /^(\uFEFF?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$))/m.exec(text);
  const front = m && m.index === 0 ? m[1]! : "";
  return `${front}${front.endsWith("\n") || !front ? "" : "\n"}${prose.trim() ? `\n${prose.trim()}\n` : ""}`;
}

/** Fields with undefined, null and empty values left out. */
export function clean(fields: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)));
}

function nullsToUndefined(fields: RelationshipFields): RelationshipFields {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v === null ? undefined : v])) as RelationshipFields;
}

function editsAt(path: (string | number)[], changes: Record<string, unknown>) {
  return Object.entries(changes).map(([key, value]) => (value === null ? { path: [...path, key], remove: true as const } : { path: [...path, key], value }));
}

function sameBytes(a: Uint8Array | null, b: Uint8Array | null): boolean {
  if (a === null || b === null) return a === b;
  return a.byteLength === b.byteLength && a.every((x, i) => x === b[i]);
}

/** A batch of edits in the writer's words: "set Eyes on Ada Varn and Ben Varn", "tag 5 characters “pov”", "edit Ada Varn and Ben Varn". */
function describeEdits(novel: Book, edits: { changes: EntityFields }[], entries: Entity[]): string {
  const types = new Set(entries.map((e) => e.type));
  const type = types.size === 1 ? novel.entityTypes.find((t) => types.has(t.key)) : undefined;
  const whom =
    entries.length <= 3
      ? entries.map((e) => e.name).join(entries.length === 2 ? " and " : ", ").replace(/, ([^,]*)$/, " and $1")
      : `${entries.length} ${type ? typePlural(type).toLowerCase() : vocabulary(novel.kind).entity.many}`;
  const only = (key: keyof EntityFields) => edits.every((e) => Object.keys(e.changes).length === 1 && e.changes[key] !== undefined);
  if (only("tags")) {
    const added = edits.map((e, i) => (e.changes.tags ?? []).filter((t) => !entries[i]!.tags.includes(t)));
    const tag = added[0]?.length === 1 && added.every((a) => a.length <= 1 && (!a.length || a[0] === added[0]![0])) ? added[0]![0] : undefined;
    if (tag) return `tag ${whom} “${tag}”`;
  }
  if (only("fields")) {
    const keysChanged = edits.map((e, i) => {
      const before = entries[i]!.fields, after = e.changes.fields ?? {};
      return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    });
    const key = keysChanged[0]?.length === 1 && keysChanged.every((k) => k.length <= 1 && (!k.length || k[0] === keysChanged[0]![0])) ? keysChanged[0]![0] : undefined;
    if (key) {
      const def = novel.entityTypes.find((t) => types.has(t.key))?.fields?.find((f) => f.key === key);
      const label = fieldLabel(def ?? { key });
      return edits.every((e) => (e.changes.fields ?? {})[key] === undefined) ? `clear ${label} on ${whom}` : `set ${label} on ${whom}`;
    }
  }
  return `edit ${whom}`;
}
