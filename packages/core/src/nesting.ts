import { CARD_FIELDS, fieldLabel, fieldsOfType } from "./entry-fields.ts";
import { fieldTypes, isId, type EntryFieldDef } from "./ids.ts";
import type { Book, Entity } from "./model.ts";

/*
 * Entries within entries (D30, #406): the Belfry is within Saltmere. It's written once, in the field of
 * the Belfry's that says it `nests`; what Saltmere contains is read back from there. A hand edit or a
 * merge can leave a cycle: the validator reports it, and nothing here loops on one.
 */

type NestingBook = Pick<Book, "entityTypes" | "entities">;

/** Whether a declaration is one that may nest: it holds one entry, of its own type alone, that doesn't change at a piece. */
export function canNest(f: Pick<EntryFieldDef, "holds" | "type" | "changes" | "symmetric">, type: string): boolean {
  const types = fieldTypes(f);
  return f.holds === "entry" && types?.length === 1 && types[0] === type && !f.changes && !f.symmetric;
}

/** The field of a type that says what its entries are within, if it has one. */
export function nestingField(book: Pick<Book, "entityTypes">, type: string): EntryFieldDef | undefined {
  return fieldsOfType(book, type).find((f) => f.nests);
}

interface Nesting {
  byId: ReadonlyMap<string, Entity>;
  /** What each entry is within, where that's an entry of its type there is. */
  parent: ReadonlyMap<string, string>;
  children: ReadonlyMap<string, readonly Entity[]>;
}

/** Read once per book: a book is read whole each time it changes, so its object is the key (as entry-presence.ts). */
const read = new WeakMap<object, Nesting>();
function nestingOf(book: NestingBook): Nesting {
  const known = read.get(book);
  if (known) return known;
  const byId = new Map(book.entities.map((e) => [e.id, e]));
  const keys = new Map(book.entityTypes.map((t) => [t.key, nestingField(book, t.key)?.key]));
  const parent = new Map<string, string>();
  const children = new Map<string, Entity[]>();
  for (const e of book.entities) {
    const key = keys.get(e.type);
    const id = key === undefined ? undefined : e.fields[key];
    if (typeof id !== "string" || !isId(id) || byId.get(id)?.type !== e.type) continue;
    parent.set(e.id, id);
    const siblings = children.get(id);
    if (siblings) siblings.push(e);
    else children.set(id, [e]);
  }
  const nesting = { byId, parent, children };
  read.set(book, nesting);
  return nesting;
}

/** From an entry up through what it's within: itself first, each once, so a cycle ends where it would begin again. */
function upFrom(parent: (id: string) => string | undefined, id: string): string[] {
  const seen = new Set<string>();
  for (let at: string | undefined = id; at !== undefined && !seen.has(at); at = parent(at)) seen.add(at);
  return [...seen];
}

/** An entry's path, outermost first and itself last: Saltmere, The Belfry. Itself alone where it's within nothing. */
export function nestingPath(book: NestingBook, id: string): Entity[] {
  const { byId, parent } = nestingOf(book);
  return upFrom((x) => parent.get(x), id).reverse().flatMap((x) => byId.get(x) ?? []);
}

/** The entries directly within one, in the book's order. */
export function directlyWithin(book: NestingBook, id: string): readonly Entity[] {
  return nestingOf(book).children.get(id) ?? [];
}

/** The IDs of everything within an entry, at any depth, without itself. */
export function idsWithin(book: NestingBook, id: string): ReadonlySet<string> {
  const { children } = nestingOf(book);
  const found = new Set<string>();
  const next = [id];
  for (let at = next.pop(); at !== undefined; at = next.pop())
    for (const e of children.get(at) ?? [])
      if (e.id !== id && !found.has(e.id)) {
        found.add(e.id);
        next.push(e.id);
      }
  return found;
}

/** Each cycle of entries within each other, once, starting at the first of them in the book's order. */
export function nestingCycles(book: NestingBook): Entity[][] {
  const { byId, parent } = nestingOf(book);
  const done = new Set<string>();
  const cycles: Entity[][] = [];
  for (const e of book.entities) {
    const seen = new Set<string>();
    let at: string | undefined = e.id;
    while (at !== undefined && !done.has(at) && !seen.has(at)) {
      seen.add(at);
      at = parent.get(at);
    }
    if (at !== undefined && seen.has(at)) {
      const ids = [...seen].slice([...seen].indexOf(at));
      const first = book.entities.findIndex((x) => ids.includes(x.id));
      const from = ids.indexOf(book.entities[first]!.id);
      cycles.push([...ids.slice(from), ...ids.slice(0, from)].map((id) => byId.get(id)!));
    }
    for (const id of seen) done.add(id);
  }
  return cycles;
}

/** An entry as a tree shows it: under what it's within, `level` from 1, its place among those beside it. */
export interface NestingRow {
  entity: Entity;
  level: number;
  /** What it's shown under. */
  parent?: string;
  position: number;
  of: number;
  /** Whether anything is under it, shown or closed away. */
  opens: boolean;
  /** Whether it's one of the entries asked for: what those are within is shown too, for its place. */
  asked: boolean;
}

/**
 * Entries of a type as a tree (#466), each under what it's within, in the order given; what they're within
 * is there too, asked for or not, where the first of what's asked for within it would be. What's under an
 * entry in `closed` is left out. Entries within each other in a cycle are shown under the first of them.
 */
export function nestingTree(book: NestingBook, entries: readonly Entity[], closed: ReadonlySet<string> = new Set()): NestingRow[] {
  const { byId, parent } = nestingOf(book);
  const tops = new Set(nestingCycles(book).map((c) => c[0]!.id));
  const over = (id: string) => (tops.has(id) ? undefined : parent.get(id));
  const at = new Map(entries.map((e, i) => [e.id, i]));
  const place = new Map(at);
  const under = new Map<string | undefined, string[]>();
  const placed = new Set<string>();
  entries.forEach((e, i) => {
    for (let id: string | undefined = e.id; id !== undefined; id = over(id)) {
      if (!place.has(id)) place.set(id, i);
      if (placed.has(id)) break;
      placed.add(id);
      const siblings = under.get(over(id));
      if (siblings) siblings.push(id);
      else under.set(over(id), [id]);
    }
  });
  const rows: NestingRow[] = [];
  const add = (of: string | undefined, level: number) => {
    const ids = (under.get(of) ?? []).sort((a, b) => place.get(a)! - place.get(b)!);
    ids.forEach((id, i) => {
      const opens = under.has(id);
      rows.push({ entity: byId.get(id)!, level, ...(of === undefined ? {} : { parent: of }), position: i + 1, of: ids.length, opens, asked: at.has(id) });
      if (opens && !closed.has(id)) add(id, level + 1);
    });
  };
  add(undefined, 1);
  return rows;
}

/**
 * Why these entries can't be put within those, said for the writer, or undefined where they can: each
 * entry's new parent by its ID (undefined takes it out). A cycle the change has no part in doesn't stop it.
 */
export function nestingProblem(book: NestingBook, parents: ReadonlyMap<string, string | undefined>): string | undefined {
  const { byId, parent } = nestingOf(book);
  const up = (id: string) => (parents.has(id) ? parents.get(id) : parent.get(id));
  const name = (id: string) => byId.get(id)?.name ?? id;
  for (const [id, to] of parents) {
    if (to === undefined) continue;
    if (to === id) return `${name(id)} can't be within itself.`;
    const path = upFrom(up, to);
    const at = path.indexOf(id);
    if (at < 0) continue;
    const label = fieldLabel(nestingField(book, byId.get(id)?.type ?? "") ?? { key: "within" });
    return `${name(id)} can't be within ${name(to)}: ${name(to)} is within ${name(id)} (${path.slice(0, at + 1).reverse().map(name).join(" › ")}). Change ${name(to)}'s “${label}” first.`;
  }
  return undefined;
}

type OfferingBook = NestingBook & Pick<Book, "kind">;

/**
 * The field that would let a type's entries be within each other, where the kind has one and the book
 * hasn't yet (D30, #465): a book from before. None where the type has a field of that key, or where its
 * entries hold something under it already: what the writer wrote isn't read as something else.
 */
export function nestingOffer(book: OfferingBook, type: string): EntryFieldDef | undefined {
  const field = book.kind.nesting?.find((n) => n.type === type)?.field;
  const fields = fieldsOfType(book, type);
  if (!field || !book.entityTypes.some((t) => t.key === type) || fields.some((f) => f.nests || f.key === field.key)) return undefined;
  if (book.entities.some((e) => e.type === type && e.fields[field.key] !== undefined)) return undefined;
  // A card that's full stays as it is.
  const { card, ...rest } = field;
  return card && fields.filter((f) => f.card).length >= CARD_FIELDS ? rest : field;
}

const offered = new WeakMap<object, object>();

/** The book as it would be with those fields declared, to say what links it could have. The book itself where there are none. */
export function withNestingOffers<B extends OfferingBook>(book: B): B {
  const known = offered.get(book);
  if (known) return known as B;
  const offers = new Map(book.entityTypes.flatMap((t) => { const f = nestingOffer(book, t.key); return f ? [[t.key, f] as const] : []; }));
  const as = offers.size ? { ...book, entityTypes: book.entityTypes.map((t) => (offers.has(t.key) ? { ...t, fields: [...(t.fields ?? []), offers.get(t.key)!] } : t)) } : book;
  offered.set(book, as);
  return as;
}
