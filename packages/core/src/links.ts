import { fieldLabel, fieldsOfType, isEntryItem, itemDetails, itemId, itemNote, itemSpan, listOf } from "./entry-fields.ts";
import type { EntryFieldDef } from "./ids.ts";
import type { Book, Entity, EntryItem, FieldValue, Relationship } from "./model.ts";
import { relationshipStyle, SERIES, seriesSlot, type RelationshipLine, type SeriesSlot } from "./palette.ts";
import { storyOrder } from "./story-order.ts";
import { typePlural } from "./vocabulary.ts";

/*
 * One reading of links (#403, #413): how one entry stands to another, whichever way it's written. A
 * relationship in relationships.yaml is one; so is each entry an `entry` or `entries` field names
 * (D18, D28), held in that entry's file. Each link holds over a span of the story, read in story order (D32): a relationship's
 * `since` and `until`, a field's from its changes, and a list item's own `since` and `until` (D29). Every view that shows links (the graph, the page,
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
  /** Read the same way from both ends: a symmetric relationship type, or a two-way field (D29). */
  symmetric: boolean;
  /** The IDs of pieces, or of events (D32): it holds from `since` (inclusive; none, the start) up to `until` (exclusive; none, the end). */
  since?: string;
  until?: string;
  /** What it carries, as text: a field item's details (" (leader)"). */
  details: string;
  /** A relationship's note, or a field item's (D29). */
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
  /** Whether the graph draws it (D29: a field may say not). */
  graph: boolean;
  /** Its relationship type's key, or its field's holding type and key (a two-way field's first type, D29). */
  relationship?: string;
  field?: { type: string; key: string };
}

/**
 * A field's kind of link: `<type>.<key>`, or for a two-way field `*.<key>` (D29), one kind across every
 * type that declares it, as an ally may be a person or a faction.
 */
export const fieldKindKey = (type: string, def: Pick<EntryFieldDef, "key" | "symmetric">) => (def.symmetric ? `*.${def.key}` : `${type}.${def.key}`);

type LinkedBook = Pick<Book, "kind" | "entityTypes" | "entities" | "relationships" | "relationshipTypes" | "pieces">;

/** The fields whose items are links: `entry` and `entries` fields, but not one whose entry lends its values (#214). */
function linkFields(book: Pick<Book, "kind" | "entityTypes">, type: string): EntryFieldDef[] {
  const lent = new Set((book.kind.borrows ?? []).map((b) => b.field));
  return fieldsOfType(book, type).filter((f) => f.holds === "entries" || (f.holds === "entry" && !lent.has(f.key)));
}

/** Every kind of link the book has: its relationship types, then its types' link fields, in the types' order. */
export function linkKinds(book: Pick<Book, "kind" | "entityTypes" | "relationshipTypes">): LinkKind[] {
  const two = new Set<string>();
  return [
    ...book.relationshipTypes.map((t): LinkKind => {
      const label = t.label ?? t.key;
      const reverse = t.symmetric ? label : (t.inverse_label ?? label);
      return { key: t.key, label, reverse, title: label, symmetric: !!t.symmetric, graph: true, relationship: t.key };
    }),
    ...book.entityTypes.flatMap((type) =>
      linkFields(book, type.key).flatMap((f): LinkKind[] => {
        const label = fieldLabel(f);
        const key = fieldKindKey(type.key, f);
        const graph = f.graph !== false;
        // A two-way field is one kind, read the same from both ends, listed once by its label.
        if (f.symmetric) return two.has(key) ? [] : (two.add(key), [{ key, label, reverse: label, title: label, symmetric: true, graph, field: { type: type.key, key: f.key } }]);
        return [{ key, label, reverse: f.reverse ?? `${typePlural(type)} · ${label}`, title: `${type.label} · ${label}`, symmetric: false, graph, field: { type: type.key, key: f.key } }];
      }),
    ),
  ];
}

/**
 * How the graph draws a kind of link: a relationship type as it says; a field as its `style` says (D29),
 * else in the palette's next slot after the relationship types, solid.
 */
export function linkStyle(book: Pick<Book, "kind" | "entityTypes" | "relationshipTypes">, kind: string): { slot: SeriesSlot; line: RelationshipLine } {
  if (book.relationshipTypes.some((t) => t.key === kind)) return relationshipStyle(book, kind);
  const fields = linkKinds(book).filter((k) => k.field);
  const at = Math.max(0, fields.findIndex((k) => k.key === kind));
  const k = fields[at];
  const style = k?.field ? fieldsOfType(book, k.field.type).find((f) => f.key === k.field!.key)?.style : undefined;
  return { slot: seriesSlot(style?.color) ?? SERIES[(book.relationshipTypes.length + at) % SERIES.length]!.slot, line: style?.line ?? "solid" };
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
  const order = storyOrder(book);
  for (const entry of book.entities)
    for (const def of linkFields(book, entry.type)) {
      const kind = kinds.get(fieldKindKey(entry.type, def))!;
      for (const span of fieldSpans(entry, def, order)) {
        if (!exists.has(span.to)) continue;
        const note = itemNote(def.item, span.item);
        links.push({
          id: `${entry.id}:${def.key}:${span.to}:${span.since ?? ""}`,
          from: entry.id,
          to: span.to,
          kind: kind.key,
          label: kind.label,
          reverse: kind.reverse,
          symmetric: kind.symmetric,
          ...(span.since ? { since: span.since } : {}),
          ...(span.until ? { until: span.until } : {}),
          details: itemDetails(def.item, span.item ?? span.to),
          ...(note ? { note } : {}),
          field: { def, ...(span.item ? { item: span.item } : {}) },
        });
      }
    }
  cache.set(book, links);
  return links;
}

/**
 * The spans over which a field names each entry: its value from the start, then each change in story
 * order (D18, D32; one from what isn't in the order is skipped, as fieldsAt skips it). An entry named with
 * other details from a piece on is a new span from there, so a span carries one item throughout. A list
 * item's own `since` and `until` (D29) narrow it further: one entry may be named twice, over two spans.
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
  const spans: { to: string; item?: EntryItem; since?: string; until?: string }[] = [];
  let open = new Map<string, { to: string; item?: EntryItem; since?: string }>();
  for (const { since, value } of segments) {
    const now = new Map<string, { to: string; item?: EntryItem; spanned: boolean }>();
    for (const x of listOf(value)) {
      const to = itemId(x);
      if (to === undefined) continue;
      const item = isEntryItem(x) && Object.keys(x).length > 1 ? x : undefined;
      const key = `${to} ${item ? JSON.stringify(item) : ""}`;
      // An entry named twice in one list: the first says it, unless each has a span of its own (D29).
      const own = itemSpan(x, def.item);
      if (own.since !== undefined || own.until !== undefined || ![...now.values()].some((n) => n.to === to && !n.spanned)) now.set(key, { to, ...(item ? { item } : {}), spanned: own.since !== undefined || own.until !== undefined });
    }
    const next = new Map<string, { to: string; item?: EntryItem; since?: string }>();
    for (const [key, o] of open) {
      if (now.has(key)) next.set(key, o);
      else spans.push({ ...o, ...(since ? { until: since } : {}) });
    }
    for (const [key, { spanned: _, ...n }] of now) if (!open.has(key)) next.set(key, { ...n, ...(since ? { since } : {}) });
    open = next;
  }
  spans.push(...open.values());
  // Each span within its item's own (D29), by the story order; an own bound that isn't in it is ignored, as linksAt ignores it.
  const pos = (id: string | undefined) => (id === undefined ? undefined : order.get(id));
  return spans.flatMap((span) => {
    const own = itemSpan(span.item, def.item);
    const since = later(span.since, pos(own.since) === undefined ? undefined : own.since, pos);
    const until = earlier(span.until, pos(own.until) === undefined ? undefined : own.until, pos);
    const s = pos(since), u = pos(until);
    if (s !== undefined && u !== undefined && u <= s) return [];
    const { since: _s, until: _u, ...rest } = span;
    return [{ ...rest, ...(since ? { since } : {}), ...(until ? { until } : {}) }];
  });
}

/** Of two starts, the later (none is the start of the book); a start not in the order counts as none. */
function later(a: string | undefined, b: string | undefined, pos: (id: string | undefined) => number | undefined): string | undefined {
  if (pos(a) === undefined) return pos(b) === undefined ? a : b;
  if (pos(b) === undefined) return a;
  return pos(b)! > pos(a)! ? b : a;
}

/** Of two ends, the earlier (none is the end of the book); an end not in the order counts as none. */
function earlier(a: string | undefined, b: string | undefined, pos: (id: string | undefined) => number | undefined): string | undefined {
  if (pos(a) === undefined) return pos(b) === undefined ? a : b;
  if (pos(b) === undefined) return a;
  return pos(b)! < pos(a)! ? b : a;
}

/** Where a link reads: at a piece (by ID), at the start of the book, or at its end. */
export type LinksAt = string | { start: true } | { end: true };

/**
 * The links holding at a piece (`since` at or before it, `until` after it), or at the book's start
 * (just before its first piece, so one from an event before the book holds) or end (no `until`). Read
 * in story order (D32): a bound that isn't in it (an event with no time) is ignored, as relationshipsAt
 * ignores it; a piece that isn't has none.
 */
export function linksAt(book: LinkedBook, at: LinksAt): Link[] {
  const order = storyOrder(book);
  const pos = (id: string | undefined) => (id === undefined ? undefined : order.get(id));
  if (typeof at !== "string") {
    if ("end" in at) return bookLinks(book).filter((l) => pos(l.until) === undefined);
    const first = pos(book.pieces[0]?.id) ?? Infinity;
    return bookLinks(book).filter((l) => (pos(l.since) ?? -1) < first && (pos(l.until) ?? Infinity) >= first);
  }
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
