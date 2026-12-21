import { fieldLabel, fieldsOfType, isEntryItem, itemDetails, itemId, listOf } from "./entry-fields.ts";
import type { EntryFieldDef } from "./ids.ts";
import type { Book, Entity, EntryItem, FieldValue, Relationship } from "./model.ts";
import { relationshipStyle, SERIES, type RelationshipLine, type SeriesSlot } from "./palette.ts";
import { typePlural } from "./vocabulary.ts";

/*
 * One reading of links (#403, #413): how one entry stands to another, whichever way it's written. A
 * relationship in relationships.yaml is one; so is each entry an `entry` or `entries` field names
 * (D18, D28), held in that entry's file. Each link holds over a span of pieces: a relationship's
 * `since` and `until`, a field's from its changes. Every view that shows links (the graph, the page,
 * cards, the table, filters, search) reads them from here, so a link shows the same everywhere.
 * Nothing here is written: it's the files read another way.
 */

export interface Link {
  /** Stable while the book doesn't change: a relationship's own ID; a field's holder, key, entry and span. */
  id: string;
  /** The entry it's written from: a relationship's `from`, or the entry whose field holds it. */
  from: string;
  to: string;
  /** Its kind of link (LinkKind.key): a relationship's type, or `<type>.<field>` for a field. */
  kind: string;
  /** What it's called from `from` ("Sibling of", "Faction") and from `to` ("Sibling of", "Member of", "NPCs · Faction"). */
  label: string;
  reverse: string;
  /** Read the same way from both ends: a symmetric relationship type. */
  symmetric: boolean;
  /** Piece IDs: it holds from `since` (inclusive; none, the start) up to `until` (exclusive; none, the end). */
  since?: string;
  until?: string;
  /** What it carries, as text: a field item's details (" (leader)"). */
  details: string;
  note?: string;
  /** Where it's written: a relationship, or a field of `from` with the item naming `to`. */
  relationship?: Relationship;
  field?: { def: EntryFieldDef; item?: EntryItem };
}

/** A kind of link: a relationship type, or a field that names entries. */
export interface LinkKind {
  key: string;
  /** What a link of it is called from its start, and from its other end. */
  label: string;
  reverse: string;
  /** How it's listed among others: a relationship type by its label, a field by its type's and its own ("NPC · Faction"). */
  title: string;
  symmetric: boolean;
  /** Its relationship type's key, or its field's holding type and key. */
  relationship?: string;
  field?: { type: string; key: string };
}

type LinkedBook = Pick<Book, "kind" | "entityTypes" | "entities" | "relationships" | "relationshipTypes" | "pieces">;

/** The fields whose items are links: `entry` and `entries` fields, but not one whose entry lends its values (#214). */
function linkFields(book: Pick<Book, "kind" | "entityTypes">, type: string): EntryFieldDef[] {
  const lent = new Set((book.kind.borrows ?? []).map((b) => b.field));
  return fieldsOfType(book, type).filter((f) => f.holds === "entries" || (f.holds === "entry" && !lent.has(f.key)));
}

/** Every kind of link the book has: its relationship types, then its types' link fields, in the types' order. */
export function linkKinds(book: Pick<Book, "kind" | "entityTypes" | "relationshipTypes">): LinkKind[] {
  return [
    ...book.relationshipTypes.map((t): LinkKind => {
      const label = t.label ?? t.key;
      const reverse = t.symmetric ? label : (t.inverse_label ?? label);
      return { key: t.key, label, reverse, title: label, symmetric: !!t.symmetric, relationship: t.key };
    }),
    ...book.entityTypes.flatMap((type) =>
      linkFields(book, type.key).map((f): LinkKind => {
        const label = fieldLabel(f);
        return { key: `${type.key}.${f.key}`, label, reverse: f.reverse ?? `${typePlural(type)} · ${label}`, title: `${type.label} · ${label}`, symmetric: false, field: { type: type.key, key: f.key } };
      }),
    ),
  ];
}

/** How the graph draws a kind of link: a relationship type as it says, a field in the palette's next slot after them, solid. */
export function linkStyle(book: Pick<Book, "kind" | "entityTypes" | "relationshipTypes">, kind: string): { slot: SeriesSlot; line: RelationshipLine } {
  if (book.relationshipTypes.some((t) => t.key === kind)) return relationshipStyle(book, kind);
  const fields = linkKinds(book).filter((k) => k.field);
  const at = Math.max(0, fields.findIndex((k) => k.key === kind));
  return { slot: SERIES[(book.relationshipTypes.length + at) % SERIES.length]!.slot, line: "solid" };
}

const cache = new WeakMap<object, Link[]>();

/** Every link of the book, each with the span it holds over: its relationships, then its entries' link fields. */
export function bookLinks(book: LinkedBook): Link[] {
  const known = cache.get(book);
  if (known) return known;
  const kinds = new Map(linkKinds(book).map((k) => [k.key, k]));
  const exists = new Set(book.entities.map((e) => e.id));
  const links: Link[] = book.relationships.map((r) => {
    const k = kinds.get(r.type);
    return {
      id: r.id,
      from: r.from,
      to: r.to,
      kind: r.type,
      label: k?.label ?? r.type,
      reverse: k?.reverse ?? r.type,
      symmetric: k?.symmetric ?? false,
      ...(r.since ? { since: r.since } : {}),
      ...(r.until ? { until: r.until } : {}),
      details: "",
      ...(r.note ? { note: r.note } : {}),
      relationship: r,
    };
  });
  const order = new Map(book.pieces.map((p, i) => [p.id, i]));
  for (const entry of book.entities)
    for (const def of linkFields(book, entry.type)) {
      const kind = kinds.get(`${entry.type}.${def.key}`)!;
      for (const span of fieldSpans(entry, def, order))
        if (exists.has(span.to))
          links.push({
            id: `${entry.id}:${def.key}:${span.to}:${span.since ?? ""}`,
            from: entry.id,
            to: span.to,
            kind: kind.key,
            label: kind.label,
            reverse: kind.reverse,
            symmetric: false,
            ...(span.since ? { since: span.since } : {}),
            ...(span.until ? { until: span.until } : {}),
            details: itemDetails(def.item, span.item ?? span.to),
            field: { def, ...(span.item ? { item: span.item } : {}) },
          });
    }
  cache.set(book, links);
  return links;
}

/**
 * The spans over which a field names each entry: its value from the start, then each change in reading
 * order (D18; one naming a piece not in the order is skipped, as fieldsAt skips it). An entry named with
 * other details from a piece on is a new span from there, so a span carries one item throughout.
 */
function fieldSpans(entry: Entity, def: EntryFieldDef, order: ReadonlyMap<string, number>): { to: string; item?: EntryItem; since?: string; until?: string }[] {
  const segments: { since?: string; value: FieldValue | undefined }[] = [{ value: entry.fields[def.key] }];
  (entry.changes ?? [])
    .map((c, i) => ({ c, i, at: order.get(c.since) }))
    .filter((x) => x.c.field === def.key && x.at !== undefined)
    .sort((a, b) => a.at! - b.at! || a.i - b.i)
    .forEach(({ c }) => {
      // Two changes at one piece: the later in the file holds.
      if (segments.at(-1)!.since === c.since) segments.pop();
      segments.push({ since: c.since, value: c.value ?? undefined });
    });
  const out: { to: string; item?: EntryItem; since?: string; until?: string }[] = [];
  let open = new Map<string, { to: string; item?: EntryItem; since?: string }>();
  for (const { since, value } of segments) {
    const now = new Map<string, { to: string; item?: EntryItem }>();
    for (const x of listOf(value)) {
      const to = itemId(x);
      if (to === undefined) continue;
      const item = isEntryItem(x) && Object.keys(x).length > 1 ? x : undefined;
      const key = `${to} ${item ? JSON.stringify(item) : ""}`;
      // An entry named twice in one list: the first says it.
      if (![...now.values()].some((n) => n.to === to)) now.set(key, { to, ...(item ? { item } : {}) });
    }
    const next = new Map<string, { to: string; item?: EntryItem; since?: string }>();
    for (const [key, o] of open) {
      if (now.has(key)) next.set(key, o);
      else out.push({ ...o, ...(since ? { until: since } : {}) });
    }
    for (const [key, n] of now) if (!open.has(key)) next.set(key, { ...n, ...(since ? { since } : {}) });
    open = next;
  }
  out.push(...open.values());
  return out;
}

/** Where a link reads: at a piece (by ID), at the start of the book, or at its end. */
export type LinksAt = string | { start: true } | { end: true };

/**
 * The links holding at a piece (`since` at or before it, `until` after it), or at the book's start (no
 * `since`) or end (no `until`). A bound naming a piece not in the reading order is ignored, as
 * relationshipsAt ignores it; a piece not in the order has none.
 */
export function linksAt(book: LinkedBook, at: LinksAt): Link[] {
  const order = new Map(book.pieces.map((p, i) => [p.id, i]));
  const pos = (id: string | undefined) => (id === undefined ? undefined : order.get(id));
  if (typeof at !== "string") return bookLinks(book).filter((l) => ("start" in at ? pos(l.since) === undefined : pos(l.until) === undefined));
  const here = order.get(at);
  if (here === undefined) return [];
  return bookLinks(book).filter((l) => {
    const since = pos(l.since);
    const until = pos(l.until);
    return (since === undefined || since <= here) && (until === undefined || here < until);
  });
}

/** An entry's links, at `at` (every span, without it), each from the entry's side: who it's with and what it's called from here. */
export function linksOf(book: LinkedBook, id: string, at?: LinksAt): { link: Link; other: string; label: string }[] {
  const mine = byEntry(book).get(id) ?? [];
  if (at === undefined) return mine;
  const holding = new Set(linksAt(book, at));
  return mine.filter((x) => holding.has(x.link));
}

const entryCache = new WeakMap<object, Map<string, { link: Link; other: string; label: string }[]>>();

/** Each entry's links from its side, in the book's order, worked out once per book: a search reads every entry's. */
function byEntry(book: LinkedBook): Map<string, { link: Link; other: string; label: string }[]> {
  const known = entryCache.get(book);
  if (known) return known;
  const out = new Map<string, { link: Link; other: string; label: string }[]>();
  const add = (id: string, x: { link: Link; other: string; label: string }) => {
    const list = out.get(id);
    if (list) list.push(x);
    else out.set(id, [x]);
  };
  for (const link of bookLinks(book)) {
    add(link.from, { link, other: link.to, label: link.label });
    if (link.to !== link.from) add(link.to, { link, other: link.from, label: link.reverse });
  }
  entryCache.set(book, out);
  return out;
}

/** A link as a sentence from one end: "Voss: Member of the Tide Choir (leader)". */
export function linkText(book: Pick<Book, "entities">, link: Link, from = link.from): string {
  const name = (id: string) => book.entities.find((e) => e.id === id)?.name ?? id;
  const back = from !== link.from;
  return `${name(from)}: ${back ? link.reverse : link.label} ${name(back ? link.from : link.to)}${link.details}`;
}
