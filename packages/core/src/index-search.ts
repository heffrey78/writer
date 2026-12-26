import { idsWithin, nestingField, nestingPath } from "./nesting.ts";
import { linksOf } from "./links.ts";
import type { EntryPresence } from "./entry-presence.ts";
import type { BookKind, ItemProp } from "./kinds.ts";
import type { Book, Entity, Piece } from "./model.ts";
import { proseText } from "./words.ts";
import { detailValue, fieldLabel, fieldsOfType, fieldText, itemId, listOf, reverseFields } from "./entry-fields.ts";
import type { EntryFieldDef } from "./ids.ts";

/*
 * Finding entries in the index (#134): by anything an entry says, saying where each matched, and
 * narrowing them by filters the workspace keeps in its address. Pure functions of the loaded book,
 * so the app finds the same on every platform.
 */

/** The part of an entry a search matched, best first: its name before its notes. */
/** Where in an entry a search found it. Not in notes: an entry has none of its own (D20). */
export type EntryMatchWhere = "name" | "alias" | "summary" | "field" | "tag";

const RANK: Record<EntryMatchWhere, number> = { name: 0, alias: 1, summary: 2, field: 3, tag: 4 };

export interface EntryMatch {
  entity: Entity;
  /** The best part of it the search matched. */
  where: EntryMatchWhere;
  /** What matched there: the other name, the tag, the field as "key: value", or a few words around it in the summary or the notes. */
  text?: string;
  /** Where the match is in `text`, for marking it: [start, end). */
  at?: [number, number];
  /** Lower is better: by `where`. */
  rank: number;
}

const folds = new Map<string, string>();

/**
 * A character as a search compares it: through its capital to its small letter (so "ß" and "ss" are
 * the same, and "ᾀ" and its capital "ἈΙ"), without accents, a final "ς" as "σ".
 */
function fold(ch: string): string {
  let f = folds.get(ch);
  if (f === undefined) folds.set(ch, (f = ch.toUpperCase().toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").replace(/ς/g, "σ")));
  return f;
}

/**
 * Text as a search compares it: without accents and case. "Miréla" and "mirela" are the same.
 * Character by character, so a piece of text folds as it does within the whole (where a match is
 * mapped back to what it matched); plain ASCII, most of a book, just in lower case.
 */
export function searchable(text: string): string {
  return text.replace(/[^\x00-\x7f]/gu, fold).toLowerCase();
}

/** A search's terms: its words, each to be found somewhere in an entry. None for an empty search. */
export function searchTerms(query: string): string[] {
  return searchable(query).split(/\s+/).filter(Boolean);
}

interface Part {
  where: EntryMatchWhere;
  text: string;
  /** Long text, shown as a few words around the match. */
  long?: boolean;
}

/**
 * The book as a search reads it: entries by their names, and, given its types, each link with its
 * details ("Voss (leader)"); given the whole book, the links other entries make to it and its
 * relationships, by what they're called from its end ("Member of: The Tide Choir", #403).
 */
type SearchedBook = Pick<Book, "entities"> & Partial<Pick<Book, "entityTypes" | "kind" | "relationships" | "relationshipTypes" | "pieces">>;

/** An entry's links not written in its own fields, as a search reads them, each once. */
function linkParts(entity: Entity, book: SearchedBook | undefined): Part[] {
  if (!book?.kind || !book.entityTypes || !book.relationships || !book.relationshipTypes || !book.pieces) return [];
  const whole = book as Parameters<typeof linksOf>[0];
  const name = (id: string) => book.entities.find((e) => e.id === id)?.name ?? id;
  const said = linksOf(whole, entity.id).filter(({ link }) => !(link.field && link.from === entity.id)).map(({ link, other, label }) => `${label}: ${name(other)}${link.details}`);
  return [...new Set(said)].map((text): Part => ({ where: "field", text }));
}

function parts(entity: Entity, book: SearchedBook | undefined): Part[] {
  const declared = book?.entityTypes?.find((t) => t.key === entity.type)?.fields;
  return [
    { where: "name", text: entity.name },
    ...entity.aliases.map((a): Part => ({ where: "alias", text: a })),
    ...(entity.summary ? [{ where: "summary", text: entity.summary, long: true } as Part] : []),
    ...Object.entries(entity.fields).map(([k, v]): Part => ({ where: "field", text: `${k.replace(/_/g, " ")}: ${fieldText(book ?? { entities: [] }, v, ", ", declared?.find((f) => f.key === k))}` })),
    ...linkParts(entity, book),
    ...entity.tags.map((t): Part => ({ where: "tag", text: t })),
  ];
}

/**
 * Where `text` has `term`, as offsets into `text` itself. Folding accents can change a string's
 * length, so the folded text is mapped back character by character.
 */
function find(text: string, term: string): [number, number] | undefined {
  // For each UTF-16 unit of the folded text, the original character it came from: [start, end).
  let folded = "";
  const from: number[] = [];
  const to: number[] = [];
  let i = 0;
  for (const ch of text) {
    const f = searchable(ch);
    for (let k = 0; k < f.length; k++) {
      from.push(i);
      to.push(i + ch.length);
    }
    folded += f;
    i += ch.length;
  }
  const at = folded.indexOf(term);
  if (at < 0) return undefined;
  return [from[at]!, to[at + term.length - 1]!];
}

/** About `words` words each side of a match in long text, with … where it was cut. */
function excerpt(text: string, [start, end]: [number, number], words = 8): { text: string; at: [number, number] } {
  const before = text.slice(0, start).split(/(?<=\s)/);
  const after = text.slice(end).split(/(?=\s)/);
  const head = before.slice(-words - 1).join("");
  const tail = after.slice(0, words + 1).join("");
  const cutHead = head.length < start;
  const cutTail = tail.length < text.length - end;
  const lead = (cutHead ? "…" : "") + head.trimStart();
  return { text: `${lead}${text.slice(start, end)}${tail.trimEnd()}${cutTail ? "…" : ""}`, at: [lead.length, lead.length + (end - start)] };
}

/**
 * Whether an entry matches a search, and where: every term must be somewhere in it (its name, other
 * names, summary, fields, tags or notes). The part said is the best one holding the first term, long
 * text as `around` words each side of the match. Undefined when it doesn't match; for an empty
 * search, a match on its name.
 */
/** Each entry's parts and their folded text, worked out once per entry as loaded: a search runs on every keystroke. */
const partsCache = new WeakMap<Entity, { all: Part[]; folded: string[] }>();

/** `book` reads a field naming an entry by that entry's name: an NPC is found by its faction's. */
export function matchEntry(entity: Entity, query: string, { around = 8, book }: { around?: number; book?: SearchedBook } = {}): EntryMatch | undefined {
  const terms = searchTerms(query);
  if (!terms.length) return { entity, where: "name", rank: 0 };
  let cached = partsCache.get(entity);
  if (!cached) {
    const all = parts(entity, book);
    partsCache.set(entity, (cached = { all, folded: all.map((p) => searchable(p.text)) }));
  }
  const { all, folded } = cached;
  if (!terms.every((t) => folded.some((f) => f.includes(t)))) return undefined;
  const best = all.findIndex((_, i) => folded[i]!.includes(terms[0]!));
  const part = all[best]!;
  const at = find(part.text, terms[0]!)!;
  const shown = part.long ? excerpt(part.text, at, around) : { text: part.text, at };
  return { entity, where: part.where, ...(part.where === "name" ? {} : shown), rank: RANK[part.where] };
}

/** The book's entries matching a search, in the book's order, each saying where it matched. */
export function searchEntries(book: Book, query: string): EntryMatch[] {
  return book.entities.flatMap((e) => matchEntry(e, query) ?? []);
}

/**
 * A field and the value an entry's must hold: Relationship: Family, or an NPC's faction (its ID). Of a
 * list, any item holding it will do.
 */
export interface EntryFieldFilter {
  key: string;
  value: string;
  /** The detail of the field's links that must hold it instead (D28): factions with a member whose `role` is leader. */
  detail?: string;
  /** The type whose field it is, read from the entries it names (D28): the people a `faction`'s `members` name. */
  from?: string;
  /**
   * A relationship of type `key` instead of a field (#403), read from this end: `from`, the entries it
   * starts from (Marta, Member of the Watch); `to`, those it goes to (the Watch, Has member Marta). A
   * symmetric type's is read from either end. `value` is the entry at its other end, at any time in the book.
   */
  relationship?: "from" | "to";
}

/** What the index's list is narrowed to: each filter given must hold. */
export interface EntryFilters {
  /** Of one of these types (keys). */
  types?: readonly string[];
  /** With every one of these tags. */
  tags?: readonly string[];
  /** With each of these fields holding its value (compared as a search compares): all must hold. */
  fields?: readonly EntryFieldFilter[];
  /** In a piece of this section (any level: a part holds its chapters' pieces). */
  in?: string;
  /** Named by this field of a piece (a kind's field key: a novel's point of view, `pov`), in `in` if that's given too. */
  role?: string;
  /** Not in any piece yet. */
  absent?: boolean;
}

/** Whether a piece's field value names an entry: an ID, a list of IDs, or a list of `{ id, … }`. */
export function fieldNames(value: unknown, id: string): boolean {
  if (value === id) return true;
  return Array.isArray(value) && value.some((v) => v === id || (typeof v === "object" && v !== null && (v as { id?: unknown }).id === id));
}

/** The pieces in reading order that are in a section, at any depth. */
export function piecesInSection(book: Book, sectionId: string): Piece[] {
  const parent = new Map(book.allSections.map((s) => [s.id, s.parentId]));
  const within = (id: string | undefined): boolean => {
    for (let at = id, seen = 0; at !== undefined && seen < 64; at = parent.get(at), seen++) if (at === sectionId) return true;
    return false;
  };
  return book.pieces.filter((p) => within(p.sectionId));
}

/**
 * The entries that pass the filters, in the order given. `presences` (entryPresences) says where
 * each is, for `in` and `absent`.
 */
export function filterEntries(book: Book, entities: readonly Entity[], filters: EntryFilters, presences: ReadonlyMap<string, EntryPresence>): Entity[] {
  const pieces = filters.in !== undefined ? piecesInSection(book, filters.in) : undefined;
  const inSection = pieces && new Set(pieces.map((p) => p.id));
  const tags = filters.tags?.map(searchable);
  const wanted = filters.fields?.length ? filters.fields.map((f) => ({ said: saidFor(book, f), values: new Set([f.value.trim(), ...countedWithin(book, f)].map(searchable)) })) : undefined;
  return entities.filter((e) => {
    if (filters.types?.length && !filters.types.includes(e.type)) return false;
    if (tags?.length) {
      const has = new Set(e.tags.map(searchable));
      if (!tags.every((t) => has.has(t))) return false;
    }
    if (wanted && !wanted.every(({ said, values }) => said(e).some((x) => values.has(searchable(x))))) return false;
    const p = presences.get(e.id);
    if (filters.absent && (p?.count ?? 0) > 0) return false;
    if (filters.role !== undefined) {
      const key = filters.role;
      if (!(pieces ?? book.pieces).some((piece) => fieldNames(piece.fields[key], e.id))) return false;
    } else if (inSection && !p?.scenes.some((s) => s.mark !== "absent" && inSection.has(s.scene.id))) return false;
    return true;
  });
}

/** Whether a facet's values are entries that count what's within them (D30). Not what a place contains, read back from its places: that's those directly in it. */
const readsWithin = (book: Pick<Book, "entityTypes">, { key, detail, from }: Omit<EntryFieldFilter, "value">): boolean => detail === undefined && !(from !== undefined && nestingField(book, from)?.key === key);

/** The entries a filter's value counts besides itself (D30): in Saltmere is in the Belfry too. */
function countedWithin(book: Pick<Book, "entityTypes" | "entities">, { value, ...facet }: EntryFieldFilter): ReadonlySet<string> {
  return readsWithin(book, facet) ? idsWithin(book, value.trim()) : new Set();
}

/** A facet's values with what each is within (D30), once each: Saltmere can be asked for where only the Belfry is named. */
export function withOuterValues(book: Pick<Book, "entityTypes" | "entities">, facet: Omit<EntryFieldFilter, "value">, values: readonly string[]): string[] {
  if (!readsWithin(book, facet)) return [...values];
  return [...new Set(values.flatMap((v) => [v, ...nestingPath(book, v).map((e) => e.id)]))];
}

/**
 * What entries say for a filter's field: its value, or each item of its list, an entry by its ID; or,
 * of a detail, each link's. Of another type's field, the entries holding this one, or their links' detail.
 */
function saidFor(book: FacetBook, { key, detail, from, relationship }: Omit<EntryFieldFilter, "value">): (e: Entity) => string[] {
  if (relationship !== undefined) {
    const symmetric = !!book.relationshipTypes?.find((t) => t.key === key)?.symmetric;
    const others = new Map<string, string[]>();
    const add = (id: string, other: string) => others.set(id, [...(others.get(id) ?? []), other]);
    for (const r of book.relationships ?? []) {
      if (r.type !== key) continue;
      if (relationship === "from" || symmetric) add(r.from, r.to);
      if (relationship === "to" || symmetric) add(r.to, r.from);
    }
    return (e) => others.get(e.id) ?? [];
  }
  const prop = (type: string): ItemProp | undefined => fieldsOfType(book, type).find((f) => f.key === key)?.item?.find((p) => p.key === detail);
  const say = (p: ItemProp | undefined, item: unknown): string[] => {
    const v = p && detailValue(p, item);
    return v === undefined ? [] : [v];
  };
  if (from === undefined)
    return (e) => {
      const v = e.fields[key];
      if (detail !== undefined) return listOf(v).flatMap((x) => say(prop(e.type), x));
      return typeof v === "boolean" ? [String(v)] : listOf(v).map((x) => itemId(x) ?? String(x));
    };
  // Read once for the whole list, not for each entry in it.
  const by = new Map<string, string[]>();
  const p = prop(from);
  for (const holder of book.entities) {
    if (holder.type !== from) continue;
    for (const x of listOf(holder.fields[key])) {
      const id = itemId(x);
      if (id !== undefined) by.set(id, [...(by.get(id) ?? []), ...(detail === undefined ? [holder.id] : say(p, x))]);
    }
  }
  return (e) => by.get(e.id) ?? [];
}

/** What the map's Filter offers (#363): a type's fields that hold a word or entries, whose values can be picked from those its entries have. */
const FILTERED_HOLDS: ReadonlySet<EntryFieldDef["holds"]> = new Set(["choice", "text", "entry", "entries"]);

/** The fields of a type the map filters by, in the type's order: its choice, text, entry and entries fields. */
export function filterableFields(book: Pick<Book, "entityTypes">, type: string): EntryFieldDef[] {
  return fieldsOfType(book, type).filter((f) => FILTERED_HOLDS.has(f.holds));
}

/**
 * The values a field has among some entries, each once (a list's entries each a value of its own), by
 * how they read: an entry's ID by its name. Empty values aren't offered.
 */
export function fieldValues(book: Pick<Book, "entities">, entities: readonly Entity[], key: string): string[] {
  return distinct(entities.flatMap((e) => (typeof e.fields[key] === "boolean" ? [] : listOf(e.fields[key]).map((x) => itemId(x) ?? String(x)))), (v) => fieldText(book, v));
}

/** Values each once, as a search compares them, by how they read. */
function distinct(values: readonly string[], read: (value: string) => string): string[] {
  const seen = new Map<string, string>();
  for (const v of values) {
    const s = v.trim();
    if (s && !seen.has(searchable(s))) seen.set(searchable(s), s);
  }
  return [...seen.values()].sort((a, b) => read(a).localeCompare(read(b), undefined, { numeric: true }));
}

/** The book as filters read it: relationships are read where it has them (#403). */
type FacetBook = Pick<Book, "entityTypes" | "entities"> & Partial<Pick<Book, "relationships" | "relationshipTypes">>;

/** Something a type's entries can be filtered by: a field, a detail of its links, a link from its other end (D28), or a relationship (#403). */
export interface FieldFacet extends Omit<EntryFieldFilter, "value"> {
  /** "Members", "Members · Role", "Member of", "Member of · Role". */
  label: string;
}

/** A facet in a word, for an address or a list's option: `members`, `members.role`, `faction~members.role`. */
export const facetId = ({ key, detail, from, relationship }: Omit<EntryFieldFilter, "value">): string =>
  relationship !== undefined ? `rel:${key}${relationship === "to" ? ":to" : ""}` : `${from === undefined ? "" : `${from}~`}${key}${detail === undefined ? "" : `.${detail}`}`;

/** A facet from its ID, as facetId writes it: `members`, `members.role`, `faction~members.role`, `rel:member-of:to`. */
export function facetFromId(id: string): Omit<EntryFieldFilter, "value"> {
  const rel = /^rel:(.+?)(:to)?$/.exec(id);
  if (rel) return { key: rel[1]!, relationship: rel[2] ? "to" : "from" };
  const [, from, key, detail] = /^(?:([^~.]+)~)?([^~.]+)(?:\.([^~.]+))?$/.exec(id) ?? [];
  return key ? { key, ...(detail ? { detail } : {}), ...(from ? { from } : {}) } : { key: id };
}

/**
 * What a type's entries can be filtered by, in the type's order: the fields filterableFields gives,
 * each with its links' details after it, then the links other types' fields make to it, by the name
 * they have from this end.
 */
export function filterFacets(book: Pick<Book, "kind" | "entityTypes"> & Partial<Pick<Book, "relationshipTypes">>, type: string): FieldFacet[] {
  const withDetails = (facet: FieldFacet, field: EntryFieldDef): FieldFacet[] => [facet, ...(field.holds === "entries" ? (field.item ?? []) : []).map((p) => ({ ...facet, detail: p.key, label: `${facet.label} · ${p.label}` }))];
  const reverses = reverseFields(book, type);
  const fits = (types: readonly string[] | undefined) => !types?.length || types.includes(type);
  return [
    ...filterableFields(book, type).flatMap((f) => withDetails({ key: f.key, label: fieldLabel(f) }, f)),
    ...reverses.flatMap((r) => withDetails({ key: r.field.key, from: r.type.key, label: reverses.some((x) => x !== r && x.reverse === r.reverse) ? `${r.reverse} (${r.type.label})` : r.reverse }, r.field)),
    // Relationships, by what they're called from this end (#403): "Member of" from an NPC, "Has member" from a faction.
    ...(book.relationshipTypes ?? []).flatMap((t): FieldFacet[] => {
      const label = t.label ?? t.key;
      if (t.symmetric) return fits(t.from_types) || fits(t.to_types) ? [{ key: t.key, relationship: "from", label }] : [];
      return [
        ...(fits(t.from_types) ? [{ key: t.key, relationship: "from" as const, label }] : []),
        ...(fits(t.to_types) ? [{ key: t.key, relationship: "to" as const, label: t.inverse_label ?? `${label} (the other way)` }] : []),
      ];
    }),
  ];
}

/** The values a facet has among some entries, and what those are within (D30), each once, by how they read. Empty values aren't offered. */
export function facetValues(book: FacetBook, entities: readonly Entity[], facet: Omit<EntryFieldFilter, "value">): string[] {
  if (facet.detail === undefined && facet.from === undefined && facet.relationship === undefined) return distinct(withOuterValues(book, facet, fieldValues(book, entities, facet.key)), (value) => filterValueText(book, { ...facet, value }));
  return distinct(withOuterValues(book, facet, entities.flatMap(saidFor(book, facet))), (value) => filterValueText(book, { ...facet, value }));
}

/** A filter's value as it reads: an entry's ID as its name, saying where it counts what's within it ("Saltmere and within", D30); a scale's number as its word. */
export function filterValueText(book: Pick<Book, "entityTypes" | "entities">, filter: EntryFieldFilter): string {
  const { key, value, detail, from } = filter;
  if (detail === undefined) return `${fieldText(book, value)}${countedWithin(book, filter).size ? " and within" : ""}`;
  const types = from === undefined ? book.entityTypes : book.entityTypes.filter((t) => t.key === from);
  const prop = types.flatMap((t) => t.fields ?? []).filter((f) => f.key === key).flatMap((f) => f.item ?? []).find((p) => p.key === detail);
  return prop?.kind === "scale" ? (prop.labels[value] ?? value) : value;
}

/**
 * The field filters that apply to a type's entries: those on fields it filters by. One it doesn't have
 * (an address kept from another type, or a field since taken out) is ignored rather than hiding them all.
 */
export function typeFieldFilters(book: Pick<Book, "kind" | "entityTypes"> & Partial<Pick<Book, "relationshipTypes">>, type: string, fields: readonly EntryFieldFilter[]): EntryFieldFilter[] {
  const ids = new Set(filterFacets(book, type).map(facetId));
  return fields.filter((f) => ids.has(facetId(f)) && f.value.trim() !== "");
}

/** Field filters in words, as a chip or an export's title names them: "Faction: The Watch, Status: alive". */
export function fieldFiltersText(book: Pick<Book, "kind" | "entityTypes" | "entities"> & Partial<Pick<Book, "relationshipTypes">>, type: string, fields: readonly EntryFieldFilter[]): string {
  const facets = filterFacets(book, type);
  const defs = fieldsOfType(book, type);
  return fields.map((f) => `${facets.find((x) => facetId(x) === facetId(f))?.label ?? fieldLabel(defs.find((d) => d.key === f.key) ?? { key: f.key })}: ${filterValueText(book, f)}`).join(", ");
}

/** How the index's list is sorted: by where entries first or last appear, by name, or by how many pieces they're in. */
export type EntrySort = "first" | "last" | "name" | "most";

/** A kind's list's sort until the writer picks one: a journal's people last written about first. */
export const defaultEntrySort = (kind: BookKind): EntrySort => (kind.newestFirst ? "last" : "first");

/** Entries sorted, ties by name. Entries not in the book yet come after those that are, by first or last appearance. */
export function sortEntries(book: Book, entities: readonly Entity[], sort: EntrySort, presences: ReadonlyMap<string, EntryPresence>): Entity[] {
  const position = new Map(book.pieces.map((p, i) => [p.id, i]));
  const at = (e: Entity, end: "first" | "last") => {
    const piece = presences.get(e.id)?.[end];
    return piece ? (position.get(piece.id) ?? Infinity) : Infinity;
  };
  const byName = (a: Entity, b: Entity) => a.name.localeCompare(b.name);
  const order: Record<EntrySort, (a: Entity, b: Entity) => number> = {
    first: (a, b) => at(a, "first") - at(b, "first") || byName(a, b),
    // Last written about first; never written about at the end.
    last: (a, b) => {
      const x = at(a, "last");
      const y = at(b, "last");
      return x === y ? byName(a, b) : x === Infinity ? 1 : y === Infinity ? -1 : y - x;
    },
    name: byName,
    most: (a, b) => (presences.get(b.id)?.count ?? 0) - (presences.get(a.id)?.count ?? 0) || byName(a, b),
  };
  return [...entities].sort(order[sort]);
}

/** Each piece body's words as a search compares them, by its text: worked out once while it's unchanged. */
const foldedCache = new Map<string, string>();

/** The pieces, in reading order, whose words have every word of a search: a way on into the book's own find. */
export function piecesMatching(book: Book, query: string): Piece[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return book.pieces.filter((p) => {
    let folded = foldedCache.get(p.body);
    if (folded === undefined) {
      if (foldedCache.size >= 4000) foldedCache.delete(foldedCache.keys().next().value!);
      foldedCache.set(p.body, (folded = searchable(proseText(p.body))));
    }
    return terms.every((t) => folded.includes(t));
  });
}
