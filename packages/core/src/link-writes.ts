import type { YamlEdit } from "./edit.ts";
import { fieldLabel, fieldsOfType, isEntryItem, itemId, itemSpan, listOf, spansOverlap } from "./entry-fields.ts";
import { namesType, type EntryFieldDef } from "./ids.ts";
import { bookLinks, linkKinds, type Link, type LinkKind } from "./links.ts";
import type { Book, Entity, EntryItem, ListItem } from "./model.ts";
import { nestingProblem } from "./nesting.ts";
import { storyOrder } from "./story-order.ts";

/*
 * Writing a link (D29, #437): the writer says what kind of link and between whom, never where it's
 * kept. A field's link is written in its holding entry's file, as an item of its list (or its one
 * value); a two-way field's in the file of the end it was added from, where that end's type declares
 * it. A relationship type's, in relationships.yaml, until the book is moved (#441). Nothing here
 * touches a file: it says where, and the edits to make there.
 */

type WritingBook = Pick<Book, "kind" | "entityTypes" | "entities" | "relationships" | "relationshipTypes" | "pieces">;

/** A kind of link an entry can have, from its side: its kind, what it's called from here, and which end the entry is. */
export interface LinkChoice {
  kind: LinkKind;
  label: string;
  /** "from": the entry is the end the link is written from (its holder, or a relationship's from); "to": the other. */
  side: "from" | "to";
}

/**
 * The kinds of link that fit an entry, from either end (#438's Add a link…): a relationship type its
 * type may start or end, a field its type declares, a field naming its type from another type
 * (under the field's reverse), and a two-way field once, under its label.
 */
export function linkChoices(book: WritingBook, entryId: string): LinkChoice[] {
  const entry = book.entities.find((e) => e.id === entryId);
  if (!entry) return [];
  return linkKinds(book).flatMap((kind): LinkChoice[] => {
    if (kind.relationship) {
      const t = book.relationshipTypes.find((r) => r.key === kind.relationship)!;
      const fits = (types: readonly string[] | undefined) => !types?.length || types.includes(entry.type);
      if (kind.symmetric) return fits(t.from_types) || fits(t.to_types) ? [{ kind, label: kind.label, side: "from" }] : [];
      return [...(fits(t.from_types) ? [{ kind, label: kind.label, side: "from" as const }] : []), ...(fits(t.to_types) ? [{ kind, label: kind.reverse, side: "to" as const }] : [])];
    }
    const { field } = linkPlace(book, kind.key, entry.id) ?? {};
    if (kind.symmetric) return field || symmetricTypes(book, kind).some((f) => namesType(f, entry.type)) ? [{ kind, label: kind.label, side: "from" }] : [];
    const def = fieldOf(book, kind)!;
    return [...(kind.field!.type === entry.type ? [{ kind, label: kind.label, side: "from" as const }] : []), ...(namesType(def, entry.type) ? [{ kind, label: kind.reverse, side: "to" as const }] : [])];
  });
}

/** A field kind's declaration (a two-way field's, on the first type that declares it). */
function fieldOf(book: Pick<Book, "entityTypes">, kind: LinkKind): EntryFieldDef | undefined {
  return kind.field ? fieldsOfType(book, kind.field.type).find((f) => f.key === kind.field!.key) : undefined;
}

/** A two-way kind's declarations, on each type that declares it. */
function symmetricTypes(book: Pick<Book, "entityTypes">, kind: LinkKind): EntryFieldDef[] {
  return book.entityTypes.flatMap((t) => (t.fields ?? []).filter((f) => f.symmetric && f.key === kind.field?.key));
}

/** The field of a kind an entry holds, where its type declares it: the link is written in its file. */
function linkPlace(book: Pick<Book, "entityTypes" | "entities">, kind: string, holder: string): { entry: Entity; field: EntryFieldDef } | undefined {
  const entry = book.entities.find((e) => e.id === holder);
  if (!entry) return undefined;
  const key = kind.slice(kind.indexOf(".") + 1);
  const field = fieldsOfType(book, entry.type).find((f) => f.key === key && (f.holds === "entry" || f.holds === "entries"));
  if (!field) return undefined;
  if (kind.startsWith("*.") ? !field.symmetric : kind !== `${entry.type}.${key}` || field.symmetric) return undefined;
  return { entry, field };
}

/** What a link to add says: its kind, its ends in the kind's own direction, and what its item carries. */
export interface LinkRequest {
  kind: string;
  from: string;
  to: string;
  since?: string;
  until?: string;
  note?: string;
  /** Its item's details, by key (a member's role). */
  details?: Record<string, string | number>;
}

/** Where a link is written: a relationship of a type, or an item of an entry's field. */
export type LinkWhere = { relationship: string; from: string; to: string } | { entry: Entity; field: EntryFieldDef; other: string };

/**
 * Where a link of a kind between two entries is written, or why it can't be. A two-way field's goes
 * in `from`'s file where its type declares the field, else in `to`'s.
 */
export function linkWhere(book: WritingBook, req: Pick<LinkRequest, "kind" | "from" | "to">): LinkWhere | { problem: string } {
  const kind = linkKinds(book).find((k) => k.key === req.kind);
  if (!kind) return { problem: `There's no kind of link “${req.kind}”.` };
  const [from, to] = [req.from, req.to].map((id) => book.entities.find((e) => e.id === id));
  if (!from || !to) return { problem: "A link is between two entries of the book." };
  if (from.id === to.id) return { problem: `${from.name} can't be linked to itself.` };
  if (kind.relationship) return { relationship: kind.relationship, from: from.id, to: to.id };
  const here = linkPlace(book, kind.key, from.id);
  const there = kind.symmetric && !here ? linkPlace(book, kind.key, to.id) : undefined;
  const at = here ? { ...here, other: to } : there ? { ...there, other: from } : undefined;
  if (!at) return { problem: `${from.name} can't have “${kind.label}”: ${kind.symmetric ? "neither end's type has it" : "its type hasn't that field"}.` };
  if (!namesType(at.field, at.other.type)) return { problem: `“${fieldLabel(at.field)}” doesn't name ${at.other.name}: it isn't of a type the field holds.` };
  const nested = at.field.nests ? nestingProblem(book, new Map([[at.entry.id, at.other.id]])) : undefined;
  if (nested) return { problem: nested };
  return { entry: at.entry, field: at.field, other: at.other.id };
}

/**
 * The link of a kind between two entries already there over a span sharing any of the story with `span`, if
 * any: read from either end for a two-way kind, whichever file it's written in.
 */
export function linkThere(book: WritingBook, req: Pick<LinkRequest, "kind" | "from" | "to" | "since" | "until">): Link | undefined {
  const kind = linkKinds(book).find((k) => k.key === req.kind);
  const order = storyOrder(book);
  return bookLinks(book).find(
    (l) =>
      l.kind === req.kind &&
      ((l.from === req.from && l.to === req.to) || (!!kind?.symmetric && l.from === req.to && l.to === req.from)) &&
      spansOverlap({ ...(l.since ? { since: l.since } : {}), ...(l.until ? { until: l.until } : {}) }, { ...(req.since ? { since: req.since } : {}), ...(req.until ? { until: req.until } : {}) }, order),
  );
}

/** A link's item as an entries field writes it: a plain ID where it carries nothing, else `{ id, …details, since, until, note }`. */
export function linkItem(req: Pick<LinkRequest, "since" | "until" | "note" | "details">, to: string): ListItem {
  const details = Object.fromEntries(Object.entries(req.details ?? {}).filter(([, v]) => v !== "" && v !== undefined));
  const item = { id: to, ...details, ...(req.since ? { since: req.since } : {}), ...(req.until ? { until: req.until } : {}), ...(req.note?.trim() ? { note: req.note.trim() } : {}) };
  return Object.keys(item).length === 1 ? to : (item as EntryItem);
}

/**
 * The front-matter edits that add a link to its holder's field: an item at the end of an entries
 * list; a one-entry field's value, from the start (none there yet) or, for a field that changes, from
 * `since` up to `until` as its changes.
 */
export function addLinkEdits(entry: Entity, field: EntryFieldDef, req: LinkRequest, other: string): YamlEdit[] | { problem: string } {
  if (field.holds === "entries") {
    const list = entry.fields[field.key];
    const items = Array.isArray(list) ? list : list === undefined ? [] : listOf(list);
    const item = linkItem(req, other);
    return Array.isArray(list) && list.length ? [{ path: ["fields", field.key, list.length], value: item }] : [{ path: ["fields", field.key], value: [...items, item] }];
  }
  if (!req.since && !req.until) {
    if (entry.fields[field.key] !== undefined) return { problem: `${entry.name} has a ${fieldLabel(field).toLowerCase()} already: change it or end it there.` };
    return [{ path: ["fields", field.key], value: other }];
  }
  if (!field.changes) return { problem: `${fieldLabel(field)} doesn't change over the book, so it can't begin or end partway.` };
  const changes = [...(entry.changes ?? []), ...(req.since ? [{ field: field.key, value: other, since: req.since }] : []), ...(req.until ? [{ field: field.key, value: null, since: req.until }] : [])];
  return [{ path: ["changes"], value: changes }];
}

/** The entry as it is once `addLinkEdits` has been written: for the next link added with it, before the book's read again. */
export function withLink(entry: Entity, field: EntryFieldDef, req: LinkRequest, other: string): Entity {
  if (field.holds === "entries") return { ...entry, fields: { ...entry.fields, [field.key]: [...listOf(entry.fields[field.key]), linkItem(req, other)] } };
  if (!req.since && !req.until) return { ...entry, fields: { ...entry.fields, [field.key]: other } };
  return { ...entry, changes: [...(entry.changes ?? []), ...(req.since ? [{ field: field.key, value: other, since: req.since }] : []), ...(req.until ? [{ field: field.key, value: null, since: req.until }] : [])] };
}

/**
 * Where a field link's item is in its holder's `fields:` list: the item it was read from, matched as
 * written. None for a link read from a change, or a one-entry field's value (index -1 there).
 */
export function linkItemIndex(entry: Entity, link: Link): number | undefined {
  if (!link.field) return undefined;
  const value = entry.fields[link.field.def.key];
  if (!Array.isArray(value)) return typeof value === "string" && value === link.to && !link.since ? -1 : undefined;
  const props = link.field.def.item;
  const at = value.findIndex((x: unknown) => {
    if (itemId(x) !== link.to) return false;
    if (link.field!.item) return JSON.stringify(x) === JSON.stringify(link.field!.item);
    // A plain ID, or an item whose only own key past its ID is its span.
    const own = itemSpan(x, props);
    return !isEntryItem(x) || Object.keys(x).every((k) => k === "id" || k in own);
  });
  return at < 0 ? undefined : at;
}

/** What changes of a link (#437): its span, its note, its details; null takes one off. */
export interface LinkChanges {
  since?: string | null;
  until?: string | null;
  note?: string | null;
  details?: Record<string, string | number | null>;
}

/** The edits that change a field link's item in place, or take it out (`remove`). A one-entry field's value is set or removed whole. */
export function changeLinkEdits(entry: Entity, link: Link, changes: LinkChanges | "remove"): YamlEdit[] | { problem: string } {
  const at = linkItemIndex(entry, link);
  if (at === undefined || !link.field) return { problem: "That link changes at a piece: change it in the entry's fields, at the piece." };
  const key = link.field.def.key;
  if (at === -1) {
    if (changes === "remove") return [{ path: ["fields", key], remove: true }];
    return { problem: `${fieldLabel(link.field.def)} holds one entry: make it a list to give its link a span, a note or details.` };
  }
  if (changes === "remove") return [{ path: ["fields", key, at], remove: true }];
  const before = (entry.fields[key] as readonly ListItem[])[at]!;
  const after: Record<string, string | number> = isEntryItem(before) ? { ...(before as Record<string, string | number>) } : { id: link.to };
  const set = (k: string, v: string | number | null | undefined) => {
    if (v === undefined) return;
    if (v === null || v === "") delete after[k];
    else after[k] = typeof v === "string" ? v.trim() : v;
  };
  set("since", changes.since);
  set("until", changes.until);
  set("note", changes.note);
  for (const [k, v] of Object.entries(changes.details ?? {})) set(k, v);
  const item = Object.keys(after).length === 1 ? link.to : after;
  if (JSON.stringify(item) === JSON.stringify(before)) return [];
  // An item that was a plain ID, or is one again, is written whole; else key by key, keeping its layout.
  if (typeof item === "string" || !isEntryItem(before)) return [{ path: ["fields", key, at], value: item }];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys.filter((k) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify(after[k])).map((k): YamlEdit => (after[k] === undefined ? { path: ["fields", key, at, k], remove: true } : { path: ["fields", key, at, k], value: after[k] }));
}
