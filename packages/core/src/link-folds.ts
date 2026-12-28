import { readFrontMatter, type YamlEdit } from "./edit.ts";
import { fieldLabel, fieldsAt } from "./entry-fields.ts";
import type { EntryFieldDef } from "./ids.ts";
import type { LinkFold, LinkFolds } from "./kinds.ts";
import type { Book, Entity, Relationship } from "./model.ts";
import { storyOrder } from "./story-order.ts";

/*
 * #442: in the move to links, what says the same thing twice becomes one field, the kind's default. A
 * relationship type and an earlier field fold into it (member-of and an NPC's faction into factions); a
 * faction's leader becomes a member, whose role is leader, in the leader's own file. Each is read at the
 * start and at every piece; where an entry's field and its relationships say different things somewhere,
 * the writer chooses which holds there: the move never picks one. A relationship folds only where the
 * default field can hold it (its types, and for a one-entry field, one at a time and without a note);
 * the rest move as their own fields, as #441 moves them.
 */

/** Where an entry's field and its relationships say different things: from `since` (the start when none) up to `until`. */
export interface Disagreement {
  entry: string;
  /** The default field they fold into. */
  field: string;
  since?: string;
  until?: string;
  /** The entries the field names there, and those the relationships name. */
  fieldSays: string[];
  linksSay: string[];
  /** The key a choice is given under: `entry.field@since` (`@start` at the book's start). */
  choice: string;
}

/** Which says what holds over a disagreement: the entry's field, or its relationships. */
export type FoldChoice = "field" | "links";

/**
 * How a book's own kind of relationship that says what a default field says (the same label, the same
 * way round) is moved: folded into one field under the book's own key (the default), under the
 * default's key, or kept apart, as two kinds of the same name.
 */
export type LabelFold = "own" | "default" | "apart";

/** A book's kind of relationship called what a default field is called: offered to the writer to fold. */
export interface SameLabel {
  /** The relationship type's key. */
  relationship: string;
  label: string;
  /** The key the book's own would have, and the default's. */
  own: string;
  default: string;
  /** What the move does with it, as chosen or (unchosen) "own". */
  fold: LabelFold;
}

export interface Folded {
  /** The relationships folded, by ID: the move writes no field of their own for them. */
  relationships: Set<string>;
  /** The kinds of relationship that fold, by key: the kind's, and the book's own called what a default is. */
  kinds: Set<string>;
  /** Each entry file's edits. */
  edits: Map<string, YamlEdit[]>;
  /** Each type's fields once folded: what the book declared, less the folded earlier fields, with the defaults. */
  types: Map<string, EntryFieldDef[]>;
  /** Every default field's key, which no field of the move's own may take. */
  keys: Set<string>;
  disagreements: Disagreement[];
  /** Those no choice was given for: the move waits for them. */
  unresolved: Disagreement[];
  /** The book's own kinds of relationship called what a default is, and what's done with each. */
  sameLabel: SameLabel[];
}

type Source = "field" | "links" | "extra";
interface Held {
  role?: string;
  notes: Set<string>;
  from: Set<Source>;
}
/** One entry's default field over the book: index 0 the start, i + 1 piece i. */
interface Timeline {
  holder: string;
  into: string;
  def: EntryFieldDef;
  segments: Map<string, Held>[];
  /** An earlier field of the holder's own it takes the place of. */
  replaces: Set<string>;
}

const fits = (def: EntryFieldDef, type: string | undefined) => def.type === undefined || (type !== undefined && (Array.isArray(def.type) ? def.type.includes(type) : def.type === type));
const idOf = (v: unknown): string | undefined => (typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" ? (v as { id: string }).id : undefined);
const idsOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(idOf).filter((x): x is string => !!x) : [idOf(v)].filter((x): x is string => !!x));

export function foldLinks(book: Book, texts: ReadonlyMap<string, string>, choices: Readonly<Record<string, FoldChoice>> = {}, labels: Readonly<Record<string, LabelFold>> = {}): Folded {
  const none: Folded = { relationships: new Set(), kinds: new Set(), edits: new Map(), types: new Map(), keys: new Set(), disagreements: [], unresolved: [], sameLabel: [] };
  if (!book.kind.linkFolds) return none;
  const { table, sameLabel } = withSameLabels(book, book.kind.linkFolds, labels);
  // The places where something may start or end, in story order (D32): the pieces and the events.
  const order = storyOrder(book);
  const places = [...order.keys()];
  const n = places.length;
  const byId = new Map(book.entities.map((e) => [e.id, e]));
  const typeOf = (id: string) => byId.get(id)?.type;
  const declared = (type: string) => book.entityTypes.find((t) => t.key === type)?.fields ?? [];
  const defOf = (type: string | undefined, key: string) => (type && book.entityTypes.some((t) => t.key === type) ? table.fields[type]?.find((f) => f.key === key) : undefined);
  /** A span's segments: since (the start when none) up to until (the end when none). */
  const segs = (since: string | undefined, until: string | undefined): [number, number] => [since === undefined ? 0 : (order.get(since) ?? -1) + 1, until === undefined ? n + 1 : (order.get(until) ?? n) + 1];
  /** An entry's field over the book, by segment. */
  const over = (e: Entity, key: string): unknown[] => [e.fields[key], ...places.map((id) => fieldsAt(book, e, id).fields[key])];

  const timelines = new Map<string, Timeline>();
  const timeline = (holder: string, into: string, def: EntryFieldDef) => {
    const k = `${holder}\u0000${into}`;
    let t = timelines.get(k);
    if (!t) timelines.set(k, (t = { holder, into, def, segments: Array.from({ length: n + 1 }, () => new Map()), replaces: new Set() }));
    return t;
  };
  const hold = (t: Timeline, s: number, target: string, from: Source, role?: string, note?: string) => {
    const h = t.segments[s]!.get(target) ?? { notes: new Set<string>(), from: new Set<Source>() };
    h.from.add(from);
    if (role) h.role = role;
    if (note) h.notes.add(note);
    t.segments[s]!.set(target, h);
  };

  // Earlier fields that fold: each in full, or (where a value can't be held) not at all.
  const fieldFolds = table.folds.filter((f): f is LinkFold & { field: { type: string; key: string } } => !!f.field && declared(f.field.type).some((d) => d.key === f.field!.key));
  /** Entries holding a value of a default field that's no earlier field's: left as they are, and nothing folded into them. */
  const own = new Set<string>();
  for (const [type, defs] of Object.entries(table.fields))
    for (const d of defs) {
      if (fieldFolds.some((f) => f.field.type === type && f.field.key === d.key && f.into === d.key)) continue;
      for (const e of book.entities) if (e.type === type && over(e, d.key).some((v) => idsOf(v).length)) own.add(`${e.id}\u0000${d.key}`);
    }
  const folding: { fold: (typeof fieldFolds)[number]; values: { e: Entity; at: unknown[] }[] }[] = [];
  for (const fold of fieldFolds) {
    const values = book.entities.filter((e) => e.type === fold.field.type).map((e) => ({ e, at: over(e, fold.field.key) }));
    const fitted = values.every(({ e, at }) =>
      at.every((v) =>
        idsOf(v).every((id) => {
          const [holder, other] = fold.side === "to" ? [id, e.id] : [e.id, id];
          const def = defOf(typeOf(holder), fold.into);
          return !!def && fits(def, typeOf(other)) && !own.has(`${holder}\u0000${fold.into}`) && (def.holds === "entries" || idsOf(v).length <= 1);
        }),
      ),
    );
    if (fitted) folding.push({ fold, values });
  }
  for (const { fold, values } of folding)
    for (const { e, at } of values)
      at.forEach((v, s) => {
        for (const id of idsOf(v)) {
          const [holder, other] = fold.side === "to" ? [id, e.id] : [e.id, id];
          const t = timeline(holder, fold.into, defOf(typeOf(holder), fold.into)!);
          if (fold.side !== "to") t.replaces.add(fold.field.key);
          hold(t, s, other, fold.side === "to" ? "extra" : "field", fold.role?.value);
        }
      });

  // Relationships that fold, by the entry and field they fold into.
  const candidates = new Map<string, { r: Relationship; holder: string; other: string; def: EntryFieldDef; fold: LinkFold }[]>();
  for (const r of book.relationships) {
    const fold = table.folds.find((f) => f.relationship === r.type);
    const type = book.relationshipTypes.find((t) => t.key === r.type);
    if (!fold || !type) continue;
    let ends: [string, string] | undefined;
    if (type.symmetric) {
      for (const [a, b] of [[r.from, r.to], [r.to, r.from]] as const) {
        const def = defOf(typeOf(a), fold.into);
        if (!ends && def?.symmetric && fits(def, typeOf(b))) ends = [a, b];
      }
    } else {
      const [a, b] = fold.side === "to" ? [r.to, r.from] : [r.from, r.to];
      const def = defOf(typeOf(a), fold.into);
      if (def && !def.symmetric && fits(def, typeOf(b))) ends = [a, b];
    }
    if (!ends || own.has(`${ends[0]}\u0000${fold.into}`)) continue;
    const k = `${ends[0]}\u0000${fold.into}`;
    candidates.set(k, [...(candidates.get(k) ?? []), { r, holder: ends[0], other: ends[1], def: defOf(typeOf(ends[0]), fold.into)!, fold }]);
  }
  const relationships = new Set<string>();
  for (const list of candidates.values()) {
    const def = list[0]!.def;
    // A one-entry field holds one at a time, and no note: where these need more, they keep a field of their own.
    if (def.holds === "entry") {
      const spans = list.map(({ r }) => segs(r.since, r.until));
      if (list.some(({ r }) => r.note) || spans.some(([a, b], i) => spans.some(([c, d], j) => i < j && a < d && c < b))) continue;
    }
    for (const { r, holder, other, fold } of list) {
      const t = timeline(holder, fold.into, def);
      const [a, b] = segs(r.since, r.until);
      for (let s = Math.max(0, a); s < Math.min(b, n + 1); s++) hold(t, s, other, "links", undefined, r.note);
      relationships.add(r.id);
    }
  }

  // Where the field and the relationships disagree: runs of segments, each the writer's to choose.
  const disagreements: Disagreement[] = [];
  const unresolved: Disagreement[] = [];
  const pieceAt = (s: number) => (s === 0 ? undefined : places[s - 1]!);
  for (const t of timelines.values()) {
    const says = (s: number, from: Source) => [...t.segments[s]!].filter(([, h]) => h.from.has(from)).map(([id]) => id).sort();
    let run: { start: number; field: string[]; links: string[] } | undefined;
    const close = (end: number) => {
      if (!run) return;
      const since = pieceAt(run.start);
      const d: Disagreement = { entry: t.holder, field: t.into, ...(since ? { since } : {}), ...(end <= n ? { until: pieceAt(end)! } : {}), fieldSays: run.field, linksSay: run.links, choice: `${t.holder}.${t.into}@${since ?? "start"}` };
      disagreements.push(d);
      const chosen = choices[d.choice];
      if (!chosen) unresolved.push(d);
      else
        for (let s = run.start; s < end; s++)
          for (const [id, h] of [...t.segments[s]!]) {
            h.from.delete(chosen === "field" ? "links" : "field");
            if (!h.from.size) t.segments[s]!.delete(id);
          }
      run = undefined;
    };
    for (let s = 0; s <= n; s++) {
      const field = says(s, "field");
      const links = says(s, "links");
      const differ = t.replaces.size > 0 && [...t.segments].some((m) => [...m.values()].some((h) => h.from.has("links"))) && field.join() !== links.join();
      if (run && (!differ || run.field.join() !== field.join() || run.links.join() !== links.join())) close(s);
      if (differ && !run) run = { start: s, field, links };
    }
    close(n + 1);
  }

  // What each entry's file becomes.
  const edits = new Map<string, YamlEdit[]>();
  const removals = new Map<string, string[]>();
  const changes = new Map<string, { field: string; value: string | null; since: string }[]>();
  const sets = new Map<string, YamlEdit[]>();
  const add = <T>(m: Map<string, T[]>, k: string, ...v: T[]) => m.set(k, [...(m.get(k) ?? []), ...v]);
  for (const { fold, values } of folding) {
    if (fold.side !== "to" && fold.field.key === fold.into) continue;
    for (const { e } of values) add(removals, e.id, fold.field.key);
  }
  for (const t of timelines.values()) {
    const kept = t.replaces.has(t.into) && ![...t.segments].some((m) => [...m.values()].some((h) => !h.from.has("field")));
    // The field as it was, and nothing folded in: its file's left alone.
    if (kept) continue;
    const e = byId.get(t.holder)!;
    if (t.def.holds === "entry") {
      const at = t.segments.map((m) => [...m.keys()][0] ?? null);
      add(removals, e.id, t.into);
      add(sets, e.id, ...(at[0] ? [{ path: ["fields", t.into], value: at[0] }] : []));
      for (let s = 1; s <= n; s++) if (at[s] !== at[s - 1]) add(changes, e.id, { field: t.into, value: at[s]!, since: pieceAt(s)! });
      continue;
    }
    add(sets, e.id, { path: ["fields", t.into], value: itemsOf(t, n, pieceAt) });
  }
  for (const e of book.entities) {
    const remove = removals.get(e.id) ?? [];
    const set = sets.get(e.id) ?? [];
    const added = changes.get(e.id) ?? [];
    if (!remove.length && !set.length && !added.length) continue;
    const front = readFrontMatter(texts.get(e.file) ?? "") ?? {};
    const fields = (front["fields"] && typeof front["fields"] === "object" ? front["fields"] : {}) as Record<string, unknown>;
    const list: YamlEdit[] = [];
    // What's set first, so a map emptied of what folded keeps its layout; one left with nothing goes.
    list.push(...set);
    const gone = [...new Set(remove)].filter((key) => key in fields && !set.some((s) => s.path[1] === key));
    if (gone.length && !set.length && Object.keys(fields).every((k) => gone.includes(k))) list.push({ path: ["fields"], remove: true });
    else for (const key of gone) list.push({ path: ["fields", key], remove: true });
    const written = Array.isArray(front["changes"]) ? (front["changes"] as { field?: unknown }[]) : [];
    const dropped = written.flatMap((c, i) => (remove.includes(String(c?.field)) ? [i] : []));
    const left = written.length - dropped.length;
    if (!left && !added.length && dropped.length) list.push({ path: ["changes"], remove: true });
    else {
      for (const i of dropped.reverse()) list.push({ path: ["changes", i], remove: true });
      if (written.length) added.forEach((c, k) => list.push({ path: ["changes", left + k], value: c }));
      else if (added.length) list.push({ path: ["changes"], value: added });
    }
    if (list.length) edits.set(e.file, list);
  }

  // Each type's fields: the book's, less the earlier fields folded away, with each default something
  // folds into in its place or after. A default nothing folds into isn't added: the book didn't have it.
  const used = new Set([...[...timelines.values()].map((t) => t.into), ...folding.map(({ fold }) => fold.into)]);
  const types = new Map<string, EntryFieldDef[]>();
  for (const [type, all] of Object.entries(table.fields)) {
    if (!book.entityTypes.some((t) => t.key === type)) continue;
    const defs = all.filter((d) => used.has(d.key));
    if (!defs.length) continue;
    // An earlier field folded away gives its place to the field it folds into.
    const gone = new Map(folding.filter(({ fold }) => fold.field.type === type && fold.field.key !== fold.into).map(({ fold }) => [fold.field.key, fold.into]));
    const list: EntryFieldDef[] = declared(type).flatMap((f) => (defs.some((d) => d.key === f.key) ? [f] : gone.has(f.key) ? defs.filter((d) => d.key === gone.get(f.key)) : [f]));
    // Each default in the first place its key has (once), or after the rest.
    const placed = list.filter((f, i) => list.findIndex((g) => g.key === f.key) === i).map((f) => defs.find((d) => d.key === f.key) ?? f);
    types.set(type, [...placed, ...defs.filter((d) => !placed.includes(d))]);
  }
  const keys = new Set(Object.values(table.fields).flatMap((defs) => defs.map((d) => d.key)));
  const kinds = new Set(table.folds.map((f) => f.relationship).filter((k): k is string => !!k));
  return { relationships, kinds, edits, types, keys, disagreements, unresolved, sameLabel };
}

/**
 * The fold table with the book's own kinds of relationship that say what a default says: each folded
 * into it as the writer chose, under its own key (with the default's declaration, and its own look) by
 * default, or the default's; or left apart.
 */
function withSameLabels(book: Book, table: LinkFolds, labels: Readonly<Record<string, LabelFold>>): { table: LinkFolds; sameLabel: SameLabel[] } {
  const sameLabel: SameLabel[] = [];
  const folds: LinkFold[] = [...table.folds];
  const fields: Record<string, EntryFieldDef[]> = Object.fromEntries(Object.entries(table.fields).map(([t, defs]) => [t, [...defs]]));
  for (const r of book.relationshipTypes) {
    if (table.folds.some((f) => f.relationship === r.key)) continue;
    const label = r.label ?? r.key;
    const matches = Object.entries(table.fields).flatMap(([type, defs]) => defs.filter((d) => fieldLabel(d) === label && !!d.symmetric === !!r.symmetric).map((d) => ({ type, d })));
    if (!matches.length) continue;
    const into = matches[0]!.d.key;
    const own = r.key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "") || into;
    const fold = labels[r.key] ?? "own";
    sameLabel.push({ relationship: r.key, label, own, default: into, fold });
    if (fold === "apart") continue;
    const key = fold === "default" ? into : own;
    const style = r.style && Object.keys(r.style).length ? { style: r.style } : {};
    folds.push({ relationship: r.key, into: key });
    for (const { type, d } of matches.filter((m) => m.d.key === into)) {
      const list = fields[type]!;
      const def: EntryFieldDef = { ...d, key, ...style };
      const i = list.findIndex((x) => x.key === into);
      if (key === into) list[i] = def;
      else list.splice(i + 1, 0, def);
    }
  }
  return { table: { fields, folds }, sameLabel };
}

/** An entries field's items over the book: each entry's runs, by what they say (role, notes), each an item with its span. */
function itemsOf(t: Timeline, n: number, pieceAt: (s: number) => string | undefined): unknown[] {
  const items: { start: number; item: unknown }[] = [];
  const say = (h: Held | undefined) => (h ? `${h.role ?? ""}\u0000${[...h.notes].join(" ")}` : undefined);
  const targets = [...new Set(t.segments.flatMap((m) => [...m.keys()]))];
  for (const id of targets) {
    let start = -1;
    for (let s = 0; s <= n + 1; s++) {
      const h = s <= n ? t.segments[s]!.get(id) : undefined;
      const prev = start >= 0 ? t.segments[start]!.get(id) : undefined;
      if (start >= 0 && say(h) !== say(prev)) {
        const since = pieceAt(start);
        const until = s <= n ? pieceAt(s) : undefined;
        const note = [...prev!.notes].join(" ");
        const extra = { ...(since ? { since } : {}), ...(until ? { until } : {}), ...(prev!.role ? { role: prev!.role } : {}), ...(note ? { note } : {}) };
        items.push({ start, item: Object.keys(extra).length ? { id, ...extra } : id });
        start = -1;
      }
      if (start < 0 && h) start = s;
    }
  }
  return items.sort((a, b) => a.start - b.start).map((x) => x.item);
}
