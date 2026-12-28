import { fieldTypes, isId, LISTABLE, namesType, type EntityTypeDef, type EntryFieldDef, type FieldHolds } from "./ids.ts";
import type { ItemProp } from "./kinds.ts";
import type { Book, Entity, EntryItem, FieldChange, FieldValue, ListItem } from "./model.ts";
import { storyOrder, type OrderedBook } from "./story-order.ts";

/*
 * An entry's fields as its type declares them (D18, #138): what each holds, the entries a value names,
 * and how a value reads. Fields an entry has that its type doesn't declare are read as before: a
 * string, a number or yes/no (or, in a format 3 book, a list: of IDs, of entries with what each carries,
 * or of text, numbers, choices or times, D28).
 */

export type { FieldValue };

/** What a field may hold, in the order a type's Fields dialog offers them. */
export const HOLDS: readonly FieldHolds[] = ["text", "long-text", "number", "yes-no", "choice", "entry", "entries", "time", "piece"];

/** A field's label: its own, else its key in words ("kind_of_place" → "Kind of place"). */
export function fieldLabel(f: Pick<EntryFieldDef, "key" | "label">): string {
  if (f.label) return f.label;
  const words = f.key.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The fields a type declares, in order: the book's, else its kind's; none for a type that has none. */
export function fieldsOfType(book: Pick<Book, "entityTypes">, type: string): readonly EntryFieldDef[] {
  return book.entityTypes.find((t) => t.key === type)?.fields ?? [];
}

/** The entries a value names, as a field holding entries reads it: one ID, or a list of IDs and `{ id, … }` items. */
export function idsIn(value: FieldValue | undefined): string[] {
  if (typeof value === "string") return isId(value) ? [value] : [];
  return Array.isArray(value) ? value.flatMap((x: unknown) => { const id = itemId(x); return id !== undefined && isId(id) ? [id] : []; }) : [];
}

/** The entry an item of an entries list names: a plain ID, or an item's `id` (D28). */
export function itemId(item: unknown): string | undefined {
  if (typeof item === "string") return item;
  return isEntryItem(item) ? item.id : undefined;
}

/** Whether an item is `{ id, … }`: an entry with what it carries (D28). */
export function isEntryItem(item: unknown): item is EntryItem {
  return typeof item === "object" && item !== null && !Array.isArray(item) && typeof (item as { id?: unknown }).id === "string";
}

/** Whether a field's value is a list (D28): an entries field, or one declared as a list. */
export const isListField = (f: Pick<EntryFieldDef, "holds" | "list">) => f.holds === "entries" || (!!f.list && LISTABLE.includes(f.holds));

/**
 * A value as its field's list reads it (D28): a list as it is, a lone value as a list of one (a field
 * made a list since it was written), nothing as none.
 */
export function listOf(value: FieldValue | undefined): readonly ListItem[] {
  if (value === undefined || typeof value === "boolean") return [];
  return Array.isArray(value) ? value : [value as string | number];
}

/**
 * An item's detail as book.yaml writes it (D28): `key`, its label where it isn't the key's, `kind`, a
 * choice's words and default, a scale's range and any labels, and `card: false` last. A scale's options
 * are worked out on reading, so never written.
 */
export function writtenItemProp(p: ItemProp): Record<string, unknown> {
  const label = p.label && p.label !== fieldLabel({ key: p.key }) ? { label: p.label } : {};
  const card = p.onCard === false ? { card: false } : {};
  switch (p.kind) {
    case "choice":
      return { key: p.key, ...label, kind: p.kind, values: [...p.values], ...(p.default ? { default: p.default } : {}), ...card };
    case "scale":
      return { key: p.key, ...label, kind: p.kind, min: p.min, max: p.max, ...(Object.keys(p.labels ?? {}).length ? { labels: { ...p.labels } } : {}), ...card };
    default:
      return { key: p.key, ...label, kind: p.kind, ...card };
  }
}

/**
 * A field's declaration as book.yaml writes it: D18's keys, D22's heading, D28's list, reverse and
 * details, D29's two-way, graph, style and reverse on cards, and D30's nesting, each only where it says something.
 */
export function writtenField(f: EntryFieldDef): Record<string, unknown> {
  return {
    key: f.key,
    ...(f.label ? { label: f.label } : {}),
    holds: f.holds,
    ...(f.options ? { options: [...f.options] } : {}),
    ...(f.type ? { type: typeof f.type === "string" ? f.type : [...f.type] } : {}),
    ...(f.card ? { card: true } : {}),
    ...(f.changes ? { changes: true } : {}),
    ...(f.heading ? { heading: f.heading } : {}),
    ...(f.list ? { list: true } : {}),
    ...(f.reverse ? { reverse: f.reverse } : {}),
    ...(f.symmetric ? { symmetric: true } : {}),
    ...(f.nests ? { nests: true } : {}),
    ...(f.reverseCard ? { reverse_card: true } : {}),
    ...(f.graph === false ? { graph: false } : {}),
    ...(f.style && (f.style.color || f.style.line) ? { style: { ...f.style } } : {}),
    ...(f.item?.length ? { item: f.item.map(writtenItemProp) } : {}),
  };
}

/**
 * What an item of a list link says besides its details (D29): the pieces or events (D32) it holds from and up to. A field
 * that declares a detail of one of these names (D28 allowed a `since` time) reads that key as its detail.
 */
export const SPAN_KEYS = ["since", "until"] as const;

/** An item's own span (D29): the pieces or events it holds from (inclusive) and up to (exclusive), where it says them and its field's details don't take the keys. */
export function itemSpan(item: unknown, props?: readonly ItemProp[]): { since?: string; until?: string } {
  if (!isEntryItem(item)) return {};
  const own = (k: string) => {
    const v = item[k];
    return typeof v === "string" && isId(v) && !props?.some((p) => p.key === k) ? v : undefined;
  };
  const since = own("since"), until = own("until");
  return { ...(since ? { since } : {}), ...(until ? { until } : {}) };
}

/** An item's note (D29), where its field doesn't declare a detail of that name. */
export function itemNote(props: readonly ItemProp[] | undefined, item: unknown): string | undefined {
  if (!isEntryItem(item) || props?.some((p) => p.key === "note")) return undefined;
  const note = item["note"];
  return typeof note === "string" && note ? note : undefined;
}

/**
 * Whether two spans share any of the story, by their bounds' places in story order (D32): none is the start
 * (since) or the end (until), and a bound not in the order is read as none, as linksAt reads it.
 */
export function spansOverlap(a: { since?: string; until?: string }, b: { since?: string; until?: string }, order: ReadonlyMap<string, number>): boolean {
  const lo = (s?: string) => (s === undefined ? -Infinity : (order.get(s) ?? -Infinity));
  const hi = (u?: string) => (u === undefined ? Infinity : (order.get(u) ?? Infinity));
  return Math.max(lo(a.since), lo(b.since)) < Math.min(hi(a.until), hi(b.until));
}

/** Whether an item holds at piece `at` by its own span (D29); at the end of the book with no `at`. A piece not in the order holds none. */
export function itemHoldsAt(item: unknown, at: string | undefined, order: ReadonlyMap<string, number>, props?: readonly ItemProp[]): boolean {
  const { since, until } = itemSpan(item, props);
  if (since === undefined && until === undefined) return true;
  const u = until === undefined ? undefined : order.get(until);
  if (at === undefined) return u === undefined;
  const here = order.get(at);
  if (here === undefined) return false;
  const s = since === undefined ? undefined : order.get(since);
  return (s === undefined || s <= here) && (u === undefined || here < u);
}

/**
 * A value as it shows at piece `at` (at the end, without one): a list's items whose own span (D29)
 * doesn't hold there left out. For showing only: a value written back keeps every item.
 */
export function heldValue(book: OrderedBook, value: FieldValue | undefined, at?: string, props?: readonly ItemProp[]): FieldValue | undefined {
  if (!Array.isArray(value) || !value.some((x) => Object.keys(itemSpan(x, props)).length)) return value;
  const order = storyOrder(book);
  return value.filter((x) => itemHoldsAt(x, at, order, props));
}

/**
 * What an item carries, as it reads after its name (D28): " (leader)", " (faint)", " “since the fire”". A
 * choice shows its default where the item has none; a plain ID carries nothing else.
 */
export function itemDetails(props: readonly ItemProp[] | undefined, item: unknown): string {
  if (!props?.length) return "";
  const fields = isEntryItem(item) ? (item as Record<string, unknown>) : {};
  return props
    .filter((p) => p.onCard !== false)
    .map((p) => {
      const v = fields[p.key];
      if (p.kind === "choice") {
        const value = typeof v === "string" ? v : p.default;
        return value ? ` (${value})` : "";
      }
      if (p.kind === "scale") return v === undefined ? "" : ` (${p.labels[String(v)] ?? String(v)})`;
      if (p.kind === "time") return typeof v === "string" && v ? ` (${v})` : "";
      return typeof v === "string" && v ? ` “${v}”` : "";
    })
    .join("");
}

/**
 * The entries an entry's declared fields name, field by field: its faction, its home, a source's author;
 * at the start or from a piece on (its changes).
 */
export function entriesNamedBy(book: Pick<Book, "entityTypes">, entry: Entity): { field: EntryFieldDef; ids: string[] }[] {
  return fieldsOfType(book, entry.type).flatMap((f) => {
    if (f.holds !== "entry" && f.holds !== "entries") return [];
    const values = [entry.fields[f.key], ...(entry.changes ?? []).filter((c) => c.field === f.key).map((c) => c.value ?? undefined)];
    const ids = [...new Set(values.flatMap(idsIn))];
    return ids.length ? [{ field: f, ids }] : [];
  });
}

/**
 * The entries whose declared fields name `id`, with which field: who lives at a place, whose faction it
 * is. With the item that names it, where it carries something (D28: the member's role), as the entry
 * last has it.
 */
export function entriesNaming(book: Pick<Book, "entityTypes" | "entities">, id: string): { entry: Entity; field: EntryFieldDef; item?: EntryItem }[] {
  return book.entities.flatMap((entry) =>
    entriesNamedBy(book, entry).flatMap(({ field, ids }) => {
      if (!ids.includes(id)) return [];
      const item = field.item?.length ? itemNaming(entry, field.key, id) : undefined;
      return [item ? { entry, field, item } : { entry, field }];
    }),
  );
}

/**
 * What an entries item says for one of its details, as text (D28): its own value, or a choice's
 * default, which a plain ID means; none where it says nothing.
 */
export function detailValue(prop: ItemProp, item: unknown): string | undefined {
  const v = isEntryItem(item) ? (item as Record<string, unknown>)[prop.key] : undefined;
  if (v === undefined || v === null || v === "") return prop.kind === "choice" ? prop.default : undefined;
  return String(v);
}

/**
 * The fields that name entries of `type` and say what the link is called from their end (D28): a
 * faction's `members`, "Member of" on a person's page. Not a field whose entry lends its values
 * (#214): the named entry lists those under its kind's own words.
 */
export function reverseFields(book: Pick<Book, "kind" | "entityTypes">, type: string): { type: EntityTypeDef; field: EntryFieldDef; reverse: string }[] {
  const lent = new Set((book.kind.borrows ?? []).map((b) => b.field));
  return book.entityTypes.flatMap((t) =>
    (t.fields ?? []).flatMap((field) =>
      field.reverse && (field.holds === "entries" || (field.holds === "entry" && !lent.has(field.key))) && namesType(field, type) ? [{ type: t, field, reverse: field.reverse }] : [],
    ),
  );
}

/** The last `{ id, … }` item naming `id` in an entry's field, its start's value then its changes in file order. */
function itemNaming(entry: Entity, key: string, id: string): EntryItem | undefined {
  const values = [entry.fields[key], ...(entry.changes ?? []).filter((c) => c.field === key).map((c) => c.value ?? undefined)];
  let found: EntryItem | undefined;
  for (const v of values) for (const x of listOf(v)) if (isEntryItem(x) && x.id === id) found = x;
  return found;
}

/**
 * How a value reads: an entry's ID as its name, a piece's as its title, a list as its items joined, yes/no as Yes or No. Given
 * its field, an entries item reads with what it carries ("Ada (leader)", D28).
 */
export function fieldText(book: Pick<Book, "entities"> & Partial<Pick<Book, "allPieces">>, value: FieldValue, join = ", ", field?: Pick<EntryFieldDef, "item">): string {
  const name = (v: string) => (isId(v) ? (book.entities.find((e) => e.id === v)?.name ?? book.allPieces?.find((p) => p.id === v)?.title ?? v) : v);
  // A plain ID carries nothing, but its details' defaults still read (a member is a "member").
  const item = (x: ListItem) => (typeof x === "number" ? String(x) : typeof x === "string" ? name(x) + (isId(x) ? itemDetails(field?.item, x) : "") : name(x.id) + itemDetails(field?.item, x));
  if (Array.isArray(value)) return value.map(item).join(join);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "string" ? name(value) : String(value);
}

/** How many fields a card shows at most: those its type ticks "Show on card" (D18), in the type's order (#396). */
export const CARD_FIELDS = 4;

/**
 * The fields a card shows of an entry, with their values as it is at `at`: those its type shows on cards,
 * in the type's order, up to CARD_FIELDS; with none ticked, the first `otherwise` it has, as written. Each
 * with its declaration, where it has one, to read its label and its items' details.
 */
export function cardEntries(book: OrderedBook & Pick<Book, "entityTypes">, entity: Entity, at?: string, otherwise = 2): { key: string; label: string; value: FieldValue; field?: EntryFieldDef }[] {
  // A list link's items as they hold there (D29): a member who has left isn't on the card.
  const decls = fieldsOfType(book, entity.type);
  const fields = Object.fromEntries(Object.entries(fieldsAt(book, entity, at).fields).map(([k, v]) => [k, heldValue(book, v, at, decls.find((f) => f.key === k)?.item)!]));
  const shown = (v: FieldValue | undefined) => v !== undefined && typeof v !== "boolean" && v !== "" && !(Array.isArray(v) && !v.length);
  const onCards = decls.filter((f) => f.card);
  if (onCards.length)
    return onCards
      .slice(0, CARD_FIELDS)
      .flatMap((f) => (shown(fields[f.key]) ? [{ key: f.key, label: fieldLabel(f), value: fields[f.key]!, field: f }] : []));
  return Object.entries(fields)
    .slice(0, otherwise)
    .flatMap(([key, value]) => {
      const field = decls.find((f) => f.key === key);
      return shown(value) ? [{ key, label: field ? fieldLabel(field) : fieldLabel({ key }), value, ...(field ? { field } : {}) }] : [];
    });
}

/** What a card says of an entry's fields at a glance: each value as it reads, an entry it names by its name. */
export function cardFields(book: OrderedBook & Pick<Book, "entities" | "entityTypes">, entity: Entity, at?: string): string[] {
  return cardEntries(book, entity, at).map((c) => fieldText(book, c.value, ", ", c.field));
}

/**
 * Whether a value is what its field holds; a choice's, one of its options. A list field's (D28): a list
 * whose every item is, or a lone item, as a list of one reads it. (Whether a named entry exists is a
 * reference's check.)
 */
export function holdsValue(f: EntryFieldDef, value: FieldValue): boolean {
  if (f.holds === "entries") return Array.isArray(value) && badItems(f, value).length === 0;
  if (isListField(f)) return Array.isArray(value) ? badItems(f, value).length === 0 : holdsOne(f, value);
  return holdsOne(f, value);
}

/** The positions of a list's items that aren't what its field holds (D28): an option there isn't, an item's detail of the wrong kind. */
export function badItems(f: EntryFieldDef, value: readonly ListItem[]): number[] {
  return value.flatMap((x, i) => (holdsItem(f, x) ? [] : [i]));
}

function holdsItem(f: EntryFieldDef, x: ListItem): boolean {
  if (f.holds !== "entries") return holdsOne(f, x);
  if (typeof x === "string") return isId(x);
  if (!isEntryItem(x) || !isId(x.id)) return false;
  const props = new Map((f.item ?? []).map((p) => [p.key, p]));
  // Its own span and note (D29): pieces' and events' IDs, and text, where no detail of the name is declared.
  const own = (k: string, v: unknown) => !props.has(k) && (((SPAN_KEYS as readonly string[]).includes(k) && typeof v === "string" && isId(v)) || (k === "note" && typeof v === "string"));
  return Object.entries(x).every(([k, v]) => k === "id" || own(k, v) || holdsDetail(props.get(k), v));
}

/** Whether an item's detail is what its property says: one of a choice's words, a scale's number, text or a time. */
function holdsDetail(p: ItemProp | undefined, v: unknown): boolean {
  if (!p) return false;
  if (p.kind === "choice") return typeof v === "string" && p.values.includes(v);
  if (p.kind === "scale") return typeof v === "number" && Number.isInteger(v) && v >= p.min && v <= p.max;
  return typeof v === "string";
}

/**
 * The IDs an entries list names more than once (D28's W_FIELD_DUPLICATE), each once, in the order first
 * repeated. Given the story order, an entry named again over a span its other items don't share
 * (D29: a member who left and came back) isn't a repeat.
 */
export function duplicateIds(value: FieldValue | undefined, order?: ReadonlyMap<string, number>, props?: readonly ItemProp[]): string[] {
  const seen = new Map<string, unknown[]>(), twice = new Set<string>();
  for (const x of Array.isArray(value) ? value : idsIn(value)) {
    const id = itemId(x);
    if (id === undefined || !isId(id)) continue;
    const before = seen.get(id);
    if (!before) seen.set(id, [x]);
    else {
      if (!order || before.some((y) => spansOverlap(itemSpan(x, props), itemSpan(y, props), order))) twice.add(id);
      before.push(x);
    }
  }
  return [...twice];
}

function holdsOne(f: EntryFieldDef, value: FieldValue | ListItem): boolean {
  switch (f.holds) {
    case "number":
      return typeof value === "number";
    case "yes-no":
      return typeof value === "boolean";
    case "choice":
      return typeof value === "string" && (f.options ?? []).includes(value);
    case "entry":
    case "piece":
      return typeof value === "string" && isId(value);
    case "entries":
      return false;
    default:
      return typeof value === "string";
  }
}

/** What a field holds, in words, for a message: "a number", "one of alive, dead, missing or unknown", "a faction". */
export function holdsText(f: EntryFieldDef, typeLabel: (key: string) => string | undefined, piece = "piece"): string {
  if (f.list && LISTABLE.includes(f.holds)) {
    if (f.holds === "choice") return `a list of ${(f.options ?? []).join(", ")}`;
    return f.holds === "number" ? "a list of numbers" : f.holds === "time" ? "a list of times, as text" : "a list of text";
  }
  const types = (fieldTypes(f) ?? []).map((t) => typeLabel(t)?.toLowerCase() ?? t);
  const of = types.length ? (types.length > 1 ? `${types.slice(0, -1).join(", ")} or ${types.at(-1)}` : types[0]) : undefined;
  switch (f.holds) {
    case "number":
      return "a number";
    case "yes-no":
      return "yes or no (true or false)";
    case "choice": {
      const o = f.options ?? [];
      return o.length > 1 ? `one of ${o.slice(0, -1).join(", ")} or ${o.at(-1)}` : `“${o[0] ?? ""}”`;
    }
    case "entry":
      return of ? `the ID of ${/^[aeiou]/.test(of) ? "an" : "a"} ${of}` : "an entry's ID";
    case "entries": {
      const list = of ? `a list of IDs of ${of} entries` : "a list of entries' IDs";
      return f.item?.length ? `${list}, each an ID or { id, ${f.item.map((p) => p.key).join(", ")} }` : list;
    }
    case "time":
      return "a time, as text";
    case "piece":
      return `the ID of one ${piece}`;
    default:
      return "text";
  }
}

/**
 * The fields at least two of a type's entries share and `except` doesn't list, in the order they're
 * first met, each with what its values seem to hold (#164): where a type's declarations can start from.
 * Keys a declaration can't have ("Eye colour") are left out.
 */
export function sharedFields(book: Pick<Book, "entities" | "entityTypes">, type: string, except: readonly string[] = []): EntryFieldDef[] {
  const values = new Map<string, FieldValue[]>();
  for (const e of book.entities) {
    if (e.type !== type) continue;
    for (const [k, v] of Object.entries(e.fields)) values.set(k, [...(values.get(k) ?? []), v]);
  }
  const typeOf = (id: string) => book.entities.find((e) => e.id === id)?.type;
  /** The one type every ID is of, if they're all of one. */
  const oneType = (ids: string[]) => {
    const types = new Set(ids.map(typeOf));
    const [only] = types;
    return types.size === 1 && only ? { type: only } : {};
  };
  return [...values]
    .filter(([k, vs]) => vs.length >= 2 && !except.includes(k) && /^[a-z][a-z0-9_]*$/.test(k))
    .map(([key, vs]): EntryFieldDef => {
      if (vs.every((v) => typeof v === "number")) return { key, holds: "number" };
      if (vs.every((v) => typeof v === "boolean")) return { key, holds: "yes-no" };
      if (vs.every((v) => Array.isArray(v))) {
        const items = vs.flat() as ListItem[];
        if (items.every((x) => typeof x === "number")) return { key, holds: "number", list: true };
        if (items.every((x) => (typeof x === "string" && isId(x)) || isEntryItem(x))) return { key, holds: "entries", ...oneType(idsIn(items)) };
        return { key, holds: "text", list: true };
      }
      if (vs.every((v) => typeof v === "string" && isId(v))) return { key, holds: "entry", ...oneType(vs as string[]) };
      if (vs.some((v) => typeof v === "string" && (v.includes("\n") || v.length > 80))) return { key, holds: "long-text" };
      return { key, holds: "text" };
    });
}

/** An entry's fields at a piece (#140): each with the piece its value holds from, none for the start's. */
export interface FieldsAt {
  fields: Record<string, FieldValue>;
  /** For each field a change set (or took off), the piece or event it holds from. */
  from: Record<string, string>;
}

/**
 * An entry's fields as they read at piece `at`: its `fields:` (the start's), then each change whose
 * piece or event is at or before `at` in story order, in that order (D18, #140, D32). Without `at`, as
 * they read at the end of the story: every change. A change from what isn't in the order is skipped.
 */
export function fieldsAt(book: OrderedBook, entry: Entity, at?: string): FieldsAt {
  const fields = { ...entry.fields };
  const from: Record<string, string> = {};
  if (!entry.changes?.length) return { fields, from };
  const order = storyOrder(book);
  const limit = at === undefined ? Infinity : (order.get(at) ?? -1);
  const applied = entry.changes
    .map((c, i) => ({ c, i, at: order.get(c.since) }))
    .filter((x): x is { c: FieldChange; i: number; at: number } => x.at !== undefined && x.at <= limit)
    // In story order; two at one piece, as the file lists them.
    .sort((a, b) => a.at - b.at || a.i - b.i);
  for (const { c } of applied) {
    if (c.value === null) delete fields[c.field];
    else fields[c.field] = c.value;
    from[c.field] = c.since;
  }
  return { fields, from };
}


/**
 * The fields whose value at piece `at` isn't their latest (#286): what reading the entry there shows
 * differently from the whole book. Each with its latest value (undefined: none at the end).
 */
export function fieldsDifferingAt(book: OrderedBook, entry: Entity, at: string): { key: string; latest: FieldValue | undefined }[] {
  if (!entry.changes?.length) return [];
  const there = fieldsAt(book, entry, at).fields;
  const latest = fieldsAt(book, entry).fields;
  const keys = [...new Set([...Object.keys(there), ...Object.keys(latest)])];
  return keys.filter((k) => JSON.stringify(there[k]) !== JSON.stringify(latest[k])).map((key) => ({ key, latest: latest[key] }));
}

/** Whether anything of an entry changes over the book (#286): a field's change, a list item with its own span (D29), or a relationship of its that starts or ends at a piece or an event. */
export function changesOverBook(book: Pick<Book, "relationships">, entry: Entity): boolean {
  if (entry.changes?.length) return true;
  if (Object.values(entry.fields).some((v) => Array.isArray(v) && v.some((x) => SPAN_KEYS.some((k) => isEntryItem(x) && isId(x[k]))))) return true;
  return book.relationships.some((r) => (r.from === entry.id || r.to === entry.id) && (r.since !== undefined || r.until !== undefined));
}


/** A type's fields under one heading (D22), or (no heading) those under none. */
export interface FieldGroup<F extends Pick<EntryFieldDef, "heading"> = EntryFieldDef> {
  heading: string | undefined;
  fields: F[];
}

/**
 * A type's fields in groups, as the profile and the Fields dialog show them (D22): those under no
 * heading first, then each heading's, in the order of its first field in the list. Within a group,
 * the list's order. Headings are matched as written: two spellings are two groups.
 */
export function fieldGroups<F extends Pick<EntryFieldDef, "heading">>(fields: readonly F[]): FieldGroup<F>[] {
  const groups = new Map<string | undefined, F[]>([[undefined, []]]);
  for (const f of fields) {
    const heading = f.heading?.trim() || undefined;
    groups.set(heading, [...(groups.get(heading) ?? []), f]);
  }
  return [...groups].flatMap(([heading, fs]) => (fs.length ? [{ heading, fields: fs }] : []));
}

/** What an entry borrows from the entry a field names (#214): its stat block's numbers, as its kind says. */
export interface Borrowed {
  field: EntryFieldDef;
  /** What the kind calls it: "Stat block". */
  label: string;
  from: Entity;
  /** The lent fields the named entry's type declares, in its order, each with its value there (none where it has none). */
  fields: { def: EntryFieldDef; value: FieldValue | undefined }[];
}

/** The values an entry borrows (#214), read at piece `at` as the named entry's own are. None for a kind that lends none. */
export function borrowedBy(book: OrderedBook & Pick<Book, "kind" | "entities" | "entityTypes">, entry: Entity, at?: string): Borrowed[] {
  return (book.kind.borrows ?? []).flatMap((b): Borrowed[] => {
    const field = fieldsOfType(book, entry.type).find((f) => f.key === b.field && f.holds === "entry");
    if (!field) return [];
    const [id] = idsIn(fieldsAt(book, entry, at).fields[field.key]);
    const from = id ? book.entities.find((e) => e.id === id) : undefined;
    if (!from) return [];
    const values = fieldsAt(book, from, at).fields;
    const fields = fieldsOfType(book, from.type).filter((f) => b.keys.includes(f.key)).map((def) => ({ def, value: values[def.key] }));
    return [{ field, label: b.label, from, fields }];
  });
}

/** The entries that borrow from `entry` (#214), by what they borrow: a monster's "The stat block of", with its NPCs. */
export function lendersTo(book: OrderedBook & Pick<Book, "kind" | "entities" | "entityTypes">, entry: Entity): { of: string; field: string; entries: Entity[] }[] {
  return (book.kind.borrows ?? []).flatMap((b) => {
    const entries = entriesNaming(book, entry.id)
      .filter((x) => x.field.key === b.field && x.field.holds === "entry")
      .map((x) => x.entry);
    return entries.length ? [{ of: b.of, field: b.field, entries }] : [];
  });
}
