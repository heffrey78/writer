import { editFrontMatter, editYaml, type YamlEdit } from "./edit.ts";
import { writtenField } from "./entry-fields.ts";
import type { EntryFieldDef } from "./ids.ts";
import { foldLinks, type Disagreement, type FoldChoice, type LabelFold, type SameLabel } from "./link-folds.ts";
import { loadBook } from "./load.ts";
import { LINKS_FORMAT, MANIFEST } from "./manifest.ts";

export { LINKS_FORMAT };
import type { Book } from "./model.ts";
import { parseYaml } from "./parse.ts";
import { bookLinks, fieldKindKey, linkKinds, linkStyle } from "./links.ts";
import { overlaySource, type FileSource } from "./source.ts";
import { storyOrder } from "./story-order.ts";

/*
 * D29 (#441): a link is a field of the entry it says most about. The move, once: each relationship
 * type becomes a link field on the types that hold it, keeping its name, its reverse, whether it's the
 * same both ways and its look; each relationship becomes an item of that field in its holding entry's
 * file, with its span and note. relationships.yaml and relationship_types go, and the book is raised to
 * format 4, which older copies of Writer refuse rather than misread. A relationship's ID retires with
 * its prefix: nothing in a format 4 book makes one again. Entry files keep every byte but the links
 * moved into them.
 */


/** Which entry of a relationship type's relationships holds the link: its `from` (the default, unless the kind says otherwise), or its `to`. */
export type LinkSide = "from" | "to";

export interface RelationshipsMoveOptions {
  /** A kind of link (a relationship type's key) to write in the other end's entries, under its reverse. */
  sides?: Readonly<Record<string, LinkSide>>;
  /** For each disagreement between an entry's field and its relationships (#442), by its `choice` key, which holds. */
  choices?: Readonly<Record<string, FoldChoice>>;
  /** For each of the book's kinds of relationship called what a default field is, by its key: fold it under its own key (unchosen), the default's, or keep it apart. */
  labels?: Readonly<Record<string, LabelFold>>;
  /** Kinds of relationship, by key, not to keep: only those with no relationships (#458). */
  leaveOut?: readonly string[];
}

/** A file to write, or to remove (content null). */
interface Write {
  path: string;
  content: string | null;
}

/** Where something names a relationship by its ID (an anchor, a task, a note): the move can't keep it pointing anywhere. */
export interface RelationshipReference {
  path: string;
  ids: string[];
}

export type RelationshipsMove =
  | { moved: false; references?: RelationshipReference[]; disagreements?: Disagreement[] }
  | {
      moved: true;
      writes: Write[];
      message: string;
      links: number;
      fields: { type: string; field: EntryFieldDef }[];
      disagreements: Disagreement[];
      sideable: SideableKind[];
      sameLabel: SameLabel[];
      /** Kinds of relationship with no relationships and no types to go on: not kept, and said so in the message. */
      unplaced: string[];
      /** Kinds of relationship with no relationships, which the writer may leave out (#458): those kept as fields, and those left out. */
      unused: { key: string; label: string }[];
    };

/** A kind of link moved as a field of its own, one way: the writer may have it written at its other end. */
export interface SideableKind {
  /** The relationship type's key. */
  key: string;
  label: string;
  reverse: string;
  /** Where it's written: in the entries it starts from, or ends at. */
  side: LinkSide;
}

/** A field key from a relationship type's (`member-of` → `member_of`), unique among the type's fields. */
function fieldKey(type: string, taken: ReadonlySet<string>): string {
  const base = (type.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "") || "link").slice(0, 40);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}

const uniq = <T>(xs: Iterable<T>) => [...new Set(xs)];
const oneOrList = (types: readonly string[]): string | string[] | undefined => (types.length === 0 ? undefined : types.length === 1 ? types[0]! : [...types]);

/** Every text file in the book, but its git and tool folders. */
async function textFiles(source: FileSource, dir = ""): Promise<string[]> {
  const out: string[] = [];
  for (const e of await source.list(dir)) {
    if (e.name.startsWith(".")) continue;
    const path = dir ? `${dir}/${e.name}` : e.name;
    if (e.dir) out.push(...(await textFiles(source, path)));
    else if (/\.(md|ya?ml|txt)$/.test(e.name)) out.push(path);
  }
  return out;
}

/**
 * What moving the book's relationships into its entries writes, as one change: nothing for a book with
 * neither relationship types nor relationships; nothing, and what names a relationship's ID, where
 * something does (it would point nowhere once moved). `source` is the book as it'll be when it's made.
 */
export async function relationshipsMove(source: FileSource, { sides = {}, choices = {}, labels = {}, leaveOut = [] }: RelationshipsMoveOptions = {}): Promise<RelationshipsMove> {
  const book = await loadBook(source);
  if (!book.relationshipTypes.length && !book.relationships.length) return { moved: false };
  const store = `${book.kind.folders.codex}/relationships.yaml`;

  // Anything naming a relationship: reported, and nothing written.
  const ids = new Set(book.relationships.map((r) => r.id));
  const references: RelationshipReference[] = [];
  for (const path of await textFiles(source)) {
    if (path === store) continue;
    const named = uniq(((await source.read(path)) ?? "").match(/\brel_[a-z0-9]{6}\b/g) ?? []).filter((id) => ids.has(id));
    if (named.length) references.push({ path, ids: named });
  }
  if (references.length) return { moved: false, references };

  // What folds into the kind's default fields (#442): it waits for the writer's choice wherever the two disagree.
  const texts = new Map<string, string>();
  for (const e of book.entities) texts.set(e.file, (await source.read(e.file)) ?? "");
  const folded = foldLinks(book, texts, choices, labels);
  if (folded.unresolved.length) return { moved: false, disagreements: folded.unresolved };

  const typeOf = new Map(book.entities.map((e) => [e.id, e.type]));
  const allTypes = book.entityTypes.map((t) => t.key);
  const fields: { type: string; field: EntryFieldDef }[] = [];
  /** Per relationship type: its field's key on each holding type, and which end holds it. */
  const placed = new Map<string, { side: LinkSide; key: Map<string, string>; symmetric?: boolean }>();
  const sideable: SideableKind[] = [];
  const taken = new Map(book.entityTypes.map((t) => [t.key, new Set([...(folded.types.get(t.key) ?? t.fields ?? []).map((f) => f.key), ...folded.keys])]));
  const rest = book.relationships.filter((r) => !folded.relationships.has(r.id));

  // Where a kind that names no types, and has no relationships, is put: the types the graph shows (its people, by default).
  const suggested = (book.kind.graphTypes ?? book.entityTypes.filter((t) => t.is === "person").map((t) => t.key)).filter((k) => allTypes.includes(k));
  const unplaced: string[] = [];
  const unused: { key: string; label: string }[] = [];
  const left: string[] = [];
  for (const t of book.relationshipTypes) {
    const mine = rest.filter((r) => r.type === t.key);
    // A kind that folds into a default field keeps a field of its own only for what didn't fold, between the types written.
    const folds = folded.kinds.has(t.key);
    if (folds && !mine.length) continue;
    if (!mine.length) {
      unused.push({ key: t.key, label: t.label ?? t.key });
      if (leaveOut.includes(t.key)) {
        left.push(t.label ?? t.key);
        continue;
      }
    }
    const written = (end: "from" | "to") => uniq(mine.map((r) => typeOf.get(r[end])).filter((x): x is string => !!x));
    // The types an end may be: those declared, and any written outside them; where none are declared, those written.
    const ends = (end: "from" | "to", declared: string[] | undefined) => uniq([...(folds ? [] : (declared ?? [])), ...written(end)]);
    const label = t.label ?? t.key;
    const style = t.style && Object.keys(t.style).length ? { style: t.style } : {};
    if (t.symmetric) {
      // The types it links, as declared and written; with neither, those the kind suggests.
      const both = uniq([...ends("from", t.from_types), ...ends("to", t.to_types)]);
      const holders = both.length ? both : suggested;
      if (!holders.length) {
        unplaced.push(t.key);
        continue;
      }
      const key = fieldKey(t.key, new Set(holders.flatMap((h) => [...(taken.get(h) ?? [])])));
      const type = oneOrList(holders);
      const field: EntryFieldDef = { key, label, holds: "entries", ...(type ? { type } : {}), symmetric: true, ...style };
      for (const h of holders) {
        fields.push({ type: h, field });
        taken.get(h)?.add(key);
      }
      placed.set(t.key, { side: "from", key: new Map(holders.map((h) => [h, key])), symmetric: true });
      continue;
    }
    const side = sides[t.key] ?? book.kind.linkSides?.[t.key] ?? "from";
    const near = side === "from" ? ends("from", t.from_types) : ends("to", t.to_types);
    // The end it names: as declared (and written outside it); where none is declared, any entry.
    const farDeclared = side === "from" ? t.to_types : t.from_types;
    const far = farDeclared?.length ? (side === "from" ? ends("to", t.to_types) : ends("from", t.from_types)) : [];
    // The types it starts from (or ends at), as declared and written; with neither, those the kind suggests.
    const holders = near.length ? near : suggested;
    if (!holders.length) {
      unplaced.push(t.key);
      continue;
    }
    const there = t.inverse_label ?? label;
    sideable.push({ key: t.key, label, reverse: there, side });
    const keys = new Map<string, string>();
    for (const h of holders) {
      const key = fieldKey(side === "from" ? t.key : there, taken.get(h) ?? new Set());
      taken.get(h)?.add(key);
      keys.set(h, key);
      const type = oneOrList(far);
      fields.push({ type: h, field: { key, label: side === "from" ? label : there, holds: "entries", ...(type ? { type } : {}), reverse: side === "from" ? there : label, ...style } });
    }
    placed.set(t.key, { side, key: keys });
  }

  // Each relationship an item of its holder's field, in the order they're written. The same pair
  // twice over spans that share some of the story, which a field can't hold, is one item over both, its notes joined.
  const order = storyOrder(book);
  const at = (piece: string | undefined, none: number) => (piece === undefined ? none : (order.get(piece) ?? none));
  const sharing = (list: Span[], l: Span) => list.find((x) => x.id === l.id && at(x.since, -Infinity) < at(l.until, Infinity) && at(l.since, -Infinity) < at(x.until, Infinity));
  const items = new Map<string, Map<string, Span[]>>();
  for (const r of rest) {
    const where = placed.get(r.type);
    if (!where) continue;
    let holder = where.side === "from" ? r.from : r.to;
    let other = where.side === "from" ? r.to : r.from;
    let key = where.key.get(typeOf.get(holder) ?? "");
    if (!key) continue;
    // A two-way one written from both ends is one link: it joins the one its other end holds already (#458).
    const back = where.symmetric ? where.key.get(typeOf.get(other) ?? "") : undefined;
    if (back && sharing(items.get(other)?.get(back) ?? [], { id: holder, since: r.since, until: r.until, notes: [] })) [holder, other, key] = [other, holder, back];
    const byKey = items.get(holder) ?? new Map<string, Span[]>();
    const list = byKey.get(key) ?? [];
    let span: Span = { id: other, since: r.since, until: r.until, notes: r.note ? [r.note] : [] };
    // Absorbing one can make it meet another: until it meets none.
    for (let same = sharing(list, span); same; same = sharing(list, span)) {
      list.splice(list.indexOf(same), 1);
      span = {
        id: other,
        since: at(span.since, -Infinity) < at(same.since, -Infinity) ? span.since : same.since,
        until: at(span.until, Infinity) > at(same.until, Infinity) ? span.until : same.until,
        notes: uniq([...same.notes, ...span.notes]),
      };
    }
    list.push(span);
    byKey.set(key, list);
    items.set(holder, byKey);
  }

  const writes: Write[] = [];
  const edits = new Map(folded.edits);
  for (const [id, byKey] of items) {
    const entry = book.entities.find((e) => e.id === id)!;
    edits.set(entry.file, [...(edits.get(entry.file) ?? []), ...[...byKey].map(([key, list]): YamlEdit => ({ path: ["fields", key], value: list.map(itemOf) }))]);
  }
  for (const [file, list] of edits) writes.push({ path: file, content: editFrontMatter(texts.get(file)!, list) });
  writes.push({ path: MANIFEST, content: movedManifest(book, (await source.read(MANIFEST))!, fields, folded.types) });
  if ((await source.read(store)) !== undefined) writes.push({ path: store, content: null });
  const manifest = writes.find((w) => w.path === MANIFEST)!;
  manifest.content = keptColours(book, await loadBook(overlaySource(source, writes)), manifest.content!);
  // Each relationship moved counts, merged or folded.
  const links = rest.filter((r) => placed.has(r.type)).length + folded.relationships.size;
  const entries = edits.size;
  const message = `${links === 1 ? "1 relationship" : `${links} relationships`} moved into ${entries === 1 ? "1 entry" : `${entries} entries`} as links`;
  const lost = unplaced.length ? `; ${unplaced.length === 1 ? "a kind of relationship" : `${unplaced.length} kinds of relationship`} with none written and no types named, not kept: ${unplaced.map((k) => book.relationshipTypes.find((t) => t.key === k)!.label ?? k).join(", ")}` : "";
  const out = left.length ? `; left out, with none written: ${left.join(", ")}` : "";
  return { moved: true, writes, message: message + lost + out, links, fields, disagreements: folded.disagreements, sideable, sameLabel: folded.sameLabel, unplaced, unused };
}

/** A link to be written: the other end, its span, and its notes (more than one where relationships merged). */
interface Span {
  id: string;
  since: string | undefined;
  until: string | undefined;
  notes: string[];
}

/** A link as its holder's item: the other end's ID, alone or with its span and note. */
function itemOf(l: Span): unknown {
  const note = l.notes.join(" ");
  const extra = { ...(l.since ? { since: l.since } : {}), ...(l.until ? { until: l.until } : {}), ...(note ? { note } : {}) };
  return Object.keys(extra).length ? { id: l.id, ...extra } : l.id;
}

/**
 * book.yaml moved: format 4, no relationship_types, and each new field on its type, after the type's
 * own. A kind's type the book doesn't declare fields for gets its kind's fields written out with it, as
 * the book's declaration stands in place of the kind's.
 */
function movedManifest(book: Book, text: string, fields: readonly { type: string; field: EntryFieldDef }[], folded: ReadonlyMap<string, EntryFieldDef[]>): string {
  const data = (parseYaml(text, MANIFEST).data ?? {}) as { entity_types?: { key?: unknown; fields?: unknown }[]; entity_fields?: Record<string, unknown> };
  const custom = Array.isArray(data.entity_types) ? data.entity_types : [];
  const edits: YamlEdit[] = [{ path: ["schema_version"], value: LINKS_FORMAT }];
  if ((data as Record<string, unknown>)["relationship_types"] !== undefined) edits.push({ path: ["relationship_types"], remove: true });
  for (const type of uniq([...folded.keys(), ...fields.map((f) => f.type)])) {
    const added = fields.filter((f) => f.type === type).map((f) => writtenField(f.field));
    const def = book.entityTypes.find((t) => t.key === type)!;
    const at = def.builtin ? ["entity_fields", type] : ["entity_types", custom.findIndex((x) => x?.key === type), "fields"];
    // A type the fold changed is written out whole: its earlier fields gone, the defaults in.
    const whole = folded.get(type);
    if (whole) {
      edits.push({ path: at, value: [...whole.map(writtenField), ...added] });
      continue;
    }
    const declared = def.builtin ? data.entity_fields?.[type] : custom.find((x) => x?.key === type)?.fields;
    if (Array.isArray(declared) && declared.length) added.forEach((f, i) => edits.push({ path: [...at, declared.length + i], value: f }));
    else edits.push({ path: at, value: [...(def.fields ?? []).map(writtenField), ...added] });
  }
  return editYaml(text, edits);
}

/**
 * book.yaml with each kind of link's colour kept: a kind with no colour of its own is drawn in the
 * palette's slot for its place among the book's kinds, and the move changes those places, so wherever
 * a kind would be drawn in another colour than before, its colour is written down. A kind that was a
 * relationship type, or that relationships folded into, takes the colour its links were drawn in.
 */
function keptColours(before: Book, after: Book, text: string): string {
  const was = new Map(linkKinds(before).map((k) => [k.key, linkStyle(before, k.key).slot]));
  const beforeLinks = bookLinks(before);
  const pair = (a: string, b: string) => [a, b].sort().join("\u0000");
  const kindsOf = new Map<string, string[]>();
  for (const l of beforeLinks) kindsOf.set(pair(l.from, l.to), [...(kindsOf.get(pair(l.from, l.to)) ?? []), l.kind]);
  const labelOf = new Map(linkKinds(before).map((k) => [k.key, [k.label, k.reverse]]));
  const afterLinks = bookLinks(after);
  const data = (parseYaml(text, MANIFEST).data ?? {}) as { entity_types?: { key?: unknown; fields?: unknown }[]; entity_fields?: Record<string, unknown> };
  const edits: YamlEdit[] = [];
  for (const k of linkKinds(after)) {
    if (!k.field) continue;
    // Its colour before: as the same field, else that of the links it holds now, by their ends and name.
    let colour = was.get(k.key);
    if (!colour) {
      const mine = afterLinks.filter((l) => l.kind === k.key);
      const kinds = mine.flatMap((l) => kindsOf.get(pair(l.from, l.to)) ?? []);
      const named = kinds.filter((b) => labelOf.get(b)?.some((x) => x === k.label || x === k.reverse));
      const from = named.length ? named : uniq(kinds).length === 1 ? kinds : [];
      colour = from.length ? was.get(from[0]!) : undefined;
    }
    if (!colour || linkStyle(after, k.key).slot === colour) continue;
    // Written on each type that declares it (a two-way kind is declared on each of its types).
    for (const t of after.entityTypes) {
      const declared = (t.builtin ? data.entity_fields?.[t.key] : data.entity_types?.find((x) => x?.key === t.key)?.fields) as { key?: unknown; style?: Record<string, unknown> }[] | undefined;
      if (!Array.isArray(declared)) continue;
      const i = declared.findIndex((f) => f?.key === k.field!.key && fieldKindKey(t.key, { key: k.field!.key, symmetric: k.symmetric }) === k.key);
      if (i < 0) continue;
      const at = t.builtin ? ["entity_fields", t.key, i, "style"] : ["entity_types", data.entity_types!.findIndex((x) => x?.key === t.key), "fields", i, "style"];
      edits.push({ path: at, value: { ...(declared[i]!.style ?? {}), color: colour } });
    }
  }
  return edits.length ? editYaml(text, edits) : text;
}

/** What the move would do, for the writer to see before it's made (#443). */
export interface RelationshipsMovePlan {
  /** Relationships it moves. */
  links: number;
  /** The entries whose files it writes, by ID. */
  entries: string[];
  /** Kinds of link the writer may have written at their other end. */
  sideable: SideableKind[];
  /** What names a relationship's ID: the move waits until it's gone. */
  references: RelationshipReference[];
  /** Every place an entry's field and its relationships disagree, each with its choice key. */
  disagreements: Disagreement[];
  /** The book's own kinds of relationship called what a default field is: the writer says how each folds. */
  sameLabel: SameLabel[];
  /** Kinds of relationship the move can't keep: none written, and no types to go on. */
  unplaced: string[];
  /** Kinds of relationship with none written, which the writer may leave out. */
  unused: { key: string; label: string }[];
}

/**
 * The move as `options` would make it, without writing: what moves where, what the writer may choose,
 * and what stops it. Where a disagreement has no choice yet, it's counted as if the relationships hold.
 */
export async function relationshipsMovePlan(source: FileSource, options: RelationshipsMoveOptions = {}): Promise<RelationshipsMovePlan | undefined> {
  const first = await relationshipsMove(source, options);
  if (!first.moved && first.references) return { links: 0, entries: [], sideable: [], references: first.references, disagreements: [], sameLabel: [], unplaced: [], unused: [] };
  const choices = { ...Object.fromEntries((first.moved ? [] : (first.disagreements ?? [])).map((d) => [d.choice, "links" as const])), ...options.choices };
  const move = first.moved ? first : await relationshipsMove(source, { ...options, choices });
  if (!move.moved) return undefined;
  const book = await loadBook(source);
  const byFile = new Map(book.entities.map((e) => [e.file, e.id]));
  const entries = move.writes.flatMap((w) => (byFile.has(w.path) ? [byFile.get(w.path)!] : []));
  return { links: move.links, entries, sideable: move.sideable, references: [], disagreements: move.disagreements, sameLabel: move.sameLabel, unplaced: move.unplaced, unused: move.unused };
}
