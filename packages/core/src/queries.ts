import { entriesNaming, fieldsOfType, itemSpan } from "./entry-fields.ts";
import { carryingField, entryIds, roleOf } from "./fields.ts";
import type { EntryFieldDef } from "./ids.ts";
import { levelFields, readFields, type FieldDef } from "./kinds.ts";
import { mentions, pieceById, pieceValues, type Note, type Book, type Entity, type EntryItem, type ModuleRecord, type Relationship, type Piece } from "./model.ts";
import { recordType, recordTypesOf } from "./modules.ts";
import { storyOrder } from "./story-order.ts";

/** How a scene refers to an entity: by a field of its kind, by key ("pov", "characters"), or a mention in its prose. */
export type SceneLink = string;

export interface Backlinks {
  /** Scenes that name the entity, in reading order (scenes outside the order last), with how. */
  scenes: { scene: Piece; via: SceneLink[] }[];
  /** Relationships it takes part in, from either end. */
  relationships: Relationship[];
  /** The modules' records that name it in their fields: off-page events it's part of. */
  records: ModuleRecord[];
  /** Entries whose declared fields name it (D18): the NPCs of a faction, the people living in a place; with what the link carries (D28). */
  entries: { entry: Entity; field: EntryFieldDef; item?: EntryItem }[];
}

/** Everywhere an entity is referred to: scene front matter, mentions in prose, relationships, the modules' records. */
export function backlinks(novel: Book, id: string): Backlinks {
  const ordered = [...novel.pieces, ...novel.allPieces.filter((s) => s.position < 0)];
  const scenes: Backlinks["scenes"] = [];
  for (const scene of ordered) {
    const values = pieceValues(novel, scene);
    const via: SceneLink[] = readFields(novel.kind).filter((f) => entryIds(f, values[f.key]).includes(id)).map((f) => f.key);
    if (mentions(scene.body).some((m) => m.id === id)) via.push("mention");
    if (via.length) scenes.push({ scene, via });
  }
  return {
    scenes,
    relationships: novel.relationships.filter((r) => r.from === id || r.to === id),
    records: recordsNaming(novel, id),
    entries: entriesNaming(novel, id),
  };
}

/** The modules' records whose fields name an entry: the off-page events it's part of. */
export function recordsNaming(novel: Book, id: string): ModuleRecord[] {
  return novel.moduleRecords.filter((r) => (recordType(novel.kind, r.type)?.fields(novel.kind) ?? []).some((f) => entryIds(f, r.fields[f.key]).includes(id)));
}

/** Every entry's records, by its ID, worked out in one pass over the records: recordsNaming for all. */
export function recordsByEntry(novel: Book): Map<string, ModuleRecord[]> {
  const out = new Map<string, ModuleRecord[]>();
  for (const r of novel.moduleRecords) {
    const ids = new Set((recordType(novel.kind, r.type)?.fields(novel.kind) ?? []).flatMap((f) => entryIds(f, r.fields[f.key])));
    for (const id of ids) out.set(id, [...(out.get(id) ?? []), r]);
  }
  return out;
}

/** Prose that mentions a record, by what it is: a piece, an entry, a module's record (by its type's key, "event"), a note. */
export interface MentionedIn {
  kind: string;
  id: string;
  title: string;
  /** A piece's: how it refers to the record ("mention"). */
  via?: string[];
}

/** The prose that mentions a record (pieces, entries, modules' records, notes), for a delete to list. A record's own prose doesn't count. */
export function mentionsOf(novel: Book, id: string): MentionedIn[] {
  const mentioned = (body: string) => mentions(body).some((m) => m.id === id);
  return [
    ...novel.allPieces.filter((s) => mentioned(s.body)).map((s) => ({ kind: "scene", id: s.id, title: s.title, via: ["mention"] })),
    ...novel.entities.filter((e) => e.id !== id && mentioned(e.body)).map((e) => ({ kind: "entity", id: e.id, title: e.name })),
    ...novel.moduleRecords.filter((r) => r.id !== id && mentioned(r.body)).map((r) => ({ kind: r.type, id: r.id, title: r.title })),
    ...novel.notes.filter((n) => mentioned(n.body)).map((n) => ({ kind: "note", id: n.id, title: n.title })),
  ];
}

/**
 * The entries and relationships with something that starts or ends at a piece or an event (D32): a field's
 * change, a link's span. For an event's delete to list, as nothing would say when they do without it.
 */
export function spansNaming(book: Book, id: string): { entries: Entity[]; relationships: Relationship[] } {
  const bounds = (x: { since?: string; until?: string }) => x.since === id || x.until === id;
  return {
    entries: book.entities.filter(
      (e) =>
        e.changes?.some(bounds) ||
        fieldsOfType(book, e.type).some((f) => f.holds === "entries" && [e.fields[f.key], ...(e.changes ?? []).filter((c) => c.field === f.key).map((c) => c.value)].some((v) => Array.isArray(v) && v.some((x: unknown) => bounds(itemSpan(x, f.item))))),
    ),
    relationships: book.relationships.filter(bounds),
  };
}

export interface RelationshipSpan {
  /** The span starts at this scene or event (null: the book's start)… */
  from: string | null;
  /** …and runs up to, not including, this one (null: the book's end). */
  until: string | null;
  /** The relationships holding throughout it. */
  relationships: Relationship[];
}

/**
 * How an entity's relationships (or, with `other`, those between the two) change through the book:
 * consecutive spans of story order (D32), split at every scene or event where one starts or ends. Bounds
 * that aren't in it are ignored, as in relationshipsAt.
 */
export function relationshipHistory(novel: Book, id: string, other?: string): RelationshipSpan[] {
  const involved = novel.relationships.filter(
    (r) => (r.from === id || r.to === id) && (other === undefined || r.from === other || r.to === other),
  );
  const order = storyOrder(novel);
  const ids = [...order.keys()];
  const position = (id: string | undefined) => (id === undefined ? undefined : order.get(id));
  const cuts = [...new Set(involved.flatMap((r) => [position(r.since), position(r.until)]).filter((p): p is number => p !== undefined))].sort((a, b) => a - b);
  const starts = [undefined, ...cuts];
  return starts.map((start, i) => {
    const end = cuts[i];
    const holds = involved.filter((r) => {
      const since = position(r.since);
      const until = position(r.until);
      const from = start ?? -1;
      return (since === undefined || since <= from) && (until === undefined || from < until);
    });
    return {
      from: start === undefined ? null : ids[start]!,
      until: end === undefined ? null : ids[end]!,
      relationships: holds,
    };
  });
}

/** The writer's notes that mention an entry or an event (heffrey78/gh-writer#205), newest first. */
export function notesMentioning(novel: Book, id: string): Note[] {
  return novel.notes
    .filter((n) => mentions(n.body).some((m) => m.id === id))
    .sort((a, b) => (b.created ?? "").localeCompare(a.created ?? "") || a.title.localeCompare(b.title));
}

/** A scene's notes (heffrey78/gh-writer#222): the one pinned there first, then newest first. */
export function notesOfScene(novel: Book, sceneId: string): Note[] {
  const pinned = (n: Note) => (n.pinned.includes(sceneId) ? 1 : 0);
  return novel.notes
    .filter((n) => n.scenes.includes(sceneId))
    .sort((a, b) => pinned(b) - pinned(a) || (b.created ?? "").localeCompare(a.created ?? "") || a.title.localeCompare(b.title));
}

/** An entry in a piece (or a module's record it mentions), with its strongest role there. */
export interface InPiece {
  id: string;
  /** The field naming it ("pov", "locations"), or "mention" where the prose only mentions it. */
  via: string;
  /** Its role there, in the kind's words: "point of view", "set here", "mentioned". */
  role: string;
}

/**
 * Everyone and everything in a piece (#149), each once: the entries its fields name, with the
 * field's role (the carrying field's, point of view, first), then those its prose mentions. In the
 * bible's type order, then the order they come in; the modules' mentionable records (off-page
 * events) after. IDs naming nothing in the book are left out.
 */
export function entriesInPiece(book: Book, pieceId: string): InPiece[] {
  const piece = pieceById(book, pieceId);
  if (!piece) return [];
  const carrying = carryingField(book.kind);
  const all = readFields(book.kind);
  const fields = carrying ? [carrying, ...all.filter((f) => f !== carrying)] : all;
  const values = pieceValues(book, piece);
  const found = new Map<string, InPiece>();
  // A field its section holds (D23) says so: "playing, from the session".
  const fromLevel = new Map(levelFields(book.kind).map(({ level, field }) => [field.key, level.label.toLowerCase()]));
  const role = (f: FieldDef) => (fromLevel.has(f.key) ? `${roleOf(f)}, from the ${fromLevel.get(f.key)}` : roleOf(f));
  for (const f of fields) for (const id of entryIds(f, values[f.key])) if (!found.has(id)) found.set(id, { id, via: f.key, role: role(f) });
  for (const m of mentions(piece.body)) if (!found.has(m.id)) found.set(m.id, { id: m.id, via: "mention", role: "mentioned" });

  const types = book.entityTypes.length;
  const records = recordTypesOf(book.kind).filter((t) => t.mentionable).map((t) => t.key);
  const rank = (id: string): number | undefined => {
    const entity = book.entities.find((e) => e.id === id);
    if (entity) {
      const t = book.entityTypes.findIndex((x) => x.key === entity.type);
      return t < 0 ? types : t;
    }
    const record = book.moduleRecords.find((r) => r.id === id);
    const r = record ? records.indexOf(record.type) : -1;
    return r < 0 ? undefined : types + 1 + r;
  };
  const ranked = [...found.values()].flatMap((x, i) => {
    const r = rank(x.id);
    return r === undefined ? [] : [{ x, r, i }];
  });
  return ranked.sort((a, b) => a.r - b.r || a.i - b.i).map(({ x }) => x);
}
