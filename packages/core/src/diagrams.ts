import { bookLinks, linkKinds, linksAt, linkStyle, type Link } from "./links.ts";
import { FEW_LINKS, layout, type Point } from "./graph-layout.ts";
import { spanAside } from "./story-order.ts";
import { type SeriesSlot } from "./palette.ts";
import { carrierOf, countWords, entriesOf, entryIds, itemsOf, mentions, levelLabel, sectionById, sectionsAt, graphTypes, type Section, type Entity, type Book, type ItemProp, type Relationship, type Piece } from "./index.ts";

/*
 * The data behind the base's diagrams: the relationship graph, how each entry is in each piece
 * (which an entry's strip and the presence module's matrix both read), and gaps. The app draws them
 * and the snapshots (Mermaid, SVG) are written from them, so a diagram on github.com always shows
 * what the app does.
 */

/** A section's title, or its level and number for one without ("Chapter 3"). */
export const chapterTitle = (novel: Book, chapter: Section) => chapter.title ?? `${levelLabel(novel, chapter.level)} ${sectionsAt(novel, chapter.level).findIndex((s) => s.id === chapter.id) + 1}`;

/** A relationship as a sentence from `id`'s side: "Rivals with Ben Varn, from “The Betrayal”, but not in “The Flood” (After the bridge betrayal.)"; without `gaps`, just its start and end as they're written. */
export function describeRelationship(novel: Book, id: string, r: Relationship, gaps = true): string {
  const type = novel.relationshipTypes.find((t) => t.key === r.type);
  const forward = r.from === id;
  const label = (forward || type?.symmetric ? type?.label : (type?.inverse_label ?? type?.label)) ?? r.type;
  const other = novel.entities.find((e) => e.id === (forward ? r.to : r.from))?.name ?? (forward ? r.to : r.from);
  const at = (id: string) => novel.allPieces.find((s) => s.id === id)?.title ?? novel.entities.find((e) => e.id === id)?.name ?? id;
  const when = [r.since && `from “${at(r.since)}”`, r.until && `until “${at(r.until)}”`].filter(Boolean).join(", ");
  return `${label} ${other}${when ? `, ${when}${gaps ? spanAside(novel, r) : ""}` : ""}${r.note ? ` (${r.note})` : ""}`;
}

/** A link as a sentence from its start, as the graph's text says it: "Marta Hollin: Faction The Watch, until “Session 2”". */
export function describeLink(novel: Book, link: Link): string {
  if (link.relationship) return `${novel.entities.find((e) => e.id === link.from)?.name ?? link.from}: ${describeRelationship(novel, link.from, link.relationship)}`;
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const at = (id: string) => novel.allPieces.find((s) => s.id === id)?.title ?? novel.entities.find((e) => e.id === id)?.name ?? id;
  const when = [link.since && `from “${at(link.since)}”`, link.until && `until “${at(link.until)}”`].filter(Boolean).join(", ");
  return `${name(link.from)}: ${link.label} ${name(link.to)}${link.details}${when ? `, ${when}${spanAside(novel, link)}` : ""}`;
}

/** An entity on the relationship graph, where it's drawn. */
export interface GraphNode {
  id: string;
  label: string;
  /** The entity type's label. */
  type: string;
  /** Its box's top left corner. */
  x: number;
  y: number;
  /** It has a link to another shown, somewhere in the book. */
  linked: boolean;
}

/** A link on the graph (#403): a relationship, or an entry's field naming another, styled by its kind. */
export interface GraphEdge {
  id: string;
  /** Its kind of link (LinkKind.key). */
  kind: string;
  /** For a field's link, the entry whose field it is: opened to change it, where a relationship opens its own dialog. */
  holder?: string;
  source: string;
  target: string;
  label: string;
  /** Its type's colour: a slot of the chart palette. */
  tone?: SeriesSlot;
  line?: "solid" | "dashed" | "dotted";
  /** Symmetric relationships have no arrow. */
  directed?: boolean;
  /** What a screen reader says for it, e.g. "Ada Varn, Allied with, Ben Varn". */
  ariaLabel?: string;
}

// ——— Columns ———

/** A grid cell's key: its row's ID and its scene's. */
export const gridKey = (row: string, scene: string) => `${row}|${scene}`;

/** Scenes grouped for column headers: by chapter, and by part when the book has them. */
export function sceneColumns(novel: Book, scenes: Piece[]) {
  const chapters: { chapter: Section; title: string; span: number }[] = [];
  const parts: { part: Section; span: number }[] = [];
  // By ID: in the browser the model is JSON, so a listed section and the same one in allSections are two objects.
  const listed = new Set(novel.sections.map((s) => s.id));
  for (const scene of scenes) {
    const chapter = sectionById(novel, scene.sectionId);
    if (!chapter || !listed.has(chapter.id)) continue;
    const last = chapters.at(-1);
    if (last?.chapter.id === chapter.id) last.span++;
    else chapters.push({ chapter, title: chapterTitle(novel, chapter), span: 1 });
    const part = sectionById(novel, chapter.parentId);
    if (!part || !listed.has(part.id)) continue;
    const lastPart = parts.at(-1);
    if (lastPart?.part.id === part.id) lastPart.span++;
    else parts.push({ part, span: 1 });
  }
  return { chapters, parts };
}

// ——— Relationship graph ———

export { FEW_LINKS, graphLines, LABEL_HEIGHT, LABEL_SIZE, labelWidth, layout, NAME_HEIGHT, NAME_SIZE, nameWidth, type GraphLine, type Named, type Point } from "./graph-layout.ts";

/** The layouts.yaml diagram the relationship graph keeps its positions in. */
export const RELATIONSHIP_GRAPH = "relationship-graph";

export interface GraphView {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Few enough links that each line says its kind; else a key does. */
  labelled: boolean;
  /** The same relationships as sentences, for the text alternative. */
  list: { id: string; text: string }[];
}

/** What the graph shows. Every filter that's set must hold. */
export interface GraphFilter {
  /** Entity types shown as nodes (default: characters). */
  types?: string[];
  /** Kinds of link shown as edges (linkKinds' keys: relationship types and link fields; default: all). */
  relationshipTypes?: string[];
  /** Only entities present in a scene that names this entry: a thread, such as a plotline. */
  thread?: string;
  /** Only entities present in a scene from `from` to `to` (inclusive, reading order); either end may be open. */
  from?: string;
  to?: string;
}

/** Everything a scene refers to: the entries its fields name (its point of view, people, places, plotlines, themes…) and its mentions. */
export function presentIn(book: Book, scene: Piece): Set<string> {
  return new Set([...entriesOf(book, scene), ...mentions(scene.body).map((m) => m.id)]);
}

/** The entities the scene filters (thread, range) allow, or undefined when neither is set. */
function presentInFiltered(novel: Book, f: GraphFilter): Set<string> | undefined {
  if (!f.thread && !f.from && !f.to) return undefined;
  const pos = (id: string | undefined, fallback: number) => (id ? Math.max(0, novel.pieces.findIndex((s) => s.id === id)) : fallback);
  const [lo, hi] = [pos(f.from, 0), pos(f.to, novel.pieces.length - 1)].sort((a, b) => a - b);
  const out = new Set<string>();
  novel.pieces.forEach((scene, i) => {
    if (i < lo! || i > hi!) return;
    if (f.thread && !entriesOf(novel, scene).includes(f.thread)) return;
    for (const id of presentIn(novel, scene)) out.add(id);
  });
  return out;
}

/**
 * The relationship graph at a scene: entities of the filter's types (graphTypes, unless it says) (and present where the scene
 * filters say) as nodes, at their saved positions or laid out around them, and the relationships
 * of the filter's types holding at `sceneId` between two shown entities as edges, styled by type.
 */
export function graphAt(novel: Book, sceneId: string | undefined, filter: GraphFilter = {}): GraphView {
  const types = filter.types ?? graphTypes(novel);
  const present = presentInFiltered(novel, filter);
  const entities = novel.entities.filter((e) => types.includes(e.type) && (!present || present.has(e.id))).sort((a, b) => a.name.localeCompare(b.name));
  const shown = new Set(entities.map((e) => e.id));
  const typeLabel = new Map(novel.entityTypes.map((t) => [t.key, t.label]));
  // Kinds of link the book keeps off the graph (D29: a field's `graph: false`).
  const off = new Set(linkKinds(novel).filter((k) => !k.graph).map((k) => k.key));
  const drawn = bookLinks(novel).filter((l) => !off.has(l.kind) && shown.has(l.from) && shown.has(l.to) && l.from !== l.to);
  const linked = new Set(drawn.flatMap((l) => [l.from, l.to]));
  const positions = placesOf(novel, entities, drawn);
  const nodes: GraphNode[] = entities.map((e) => ({ id: e.id, label: e.name, type: typeLabel.get(e.type) ?? e.type, linked: linked.has(e.id), ...positions.get(e.id)! }));

  const holding = linksAt(novel, sceneId ?? { start: true });
  const once = new Set<string>();
  const links = holding.filter((l) => {
    if (off.has(l.kind) || !shown.has(l.from) || !shown.has(l.to) || l.from === l.to || (filter.relationshipTypes && !filter.relationshipTypes.includes(l.kind))) return false;
    // A two-way link written in both ends' files (#458) is one line.
    if (l.symmetric && once.has(said(l))) return false;
    once.add(said(l));
    return true;
  });
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const edges = links.map((l) => {
    const e = edgeOf(novel, l);
    return { ...e, ariaLabel: `${name(l.from)}, ${e.label}, ${name(l.to)}` };
  });
  const list = links.map((l) => ({ id: l.id, text: describeLink(novel, l) })).sort((a, b) => a.text.localeCompare(b.text));
  return { nodes, edges, labelled: drawn.length <= FEW_LINKS, list };
}

/** The kinds of link the graph can filter by: every relationship type, and each link field that links some entry and that the graph draws. */
export function graphKinds(novel: Book): ReturnType<typeof linkKinds> {
  const used = new Set(bookLinks(novel).map((l) => l.kind));
  return linkKinds(novel).filter((k) => k.relationship || (k.graph && used.has(k.key)));
}

function edgeOf(novel: Book, l: Link): GraphEdge {
  const { slot, line } = linkStyle(novel, l.kind);
  return {
    id: l.id,
    kind: l.kind,
    ...(l.field ? { holder: l.from } : {}),
    source: l.from,
    target: l.to,
    label: l.label + l.details,
    tone: slot,
    line,
    directed: !l.symmetric,
  };
}

const places = new WeakMap<object, Map<string, Map<string, Point>>>();

/**
 * Where each entry is drawn: by the links of the whole book, not of one scene, so a name stays put as
 * the scenes go by. Worked out once for a book and the entries shown.
 */
function placesOf(novel: Book, entities: readonly Entity[], links: readonly Link[]): Map<string, Point> {
  const known = places.get(novel) ?? new Map<string, Map<string, Point>>();
  places.set(novel, known);
  const key = entities.map((e) => e.id).join(" ");
  const at = known.get(key) ?? layout(entities.map((e) => ({ id: e.id, label: e.name })), novel.layouts[RELATIONSHIP_GRAPH]?.nodes ?? {}, links.map((l) => [l.from, l.to] as const));
  known.set(key, at);
  return at;
}

/** The links that begin and end at a piece, against the piece read before it (#544). */
export interface LinkChange {
  /** The piece's ID. */
  at: string;
  began: Link[];
  ended: Link[];
}

/** The same thing said: a link of the kind between the two, whichever file and span it's written with. */
const said = (l: Link) => `${l.symmetric ? [l.from, l.to].sort().join(" ") : `${l.from} ${l.to}`} ${l.kind}${l.details}`;

/** The pieces where a link begins or ends, in reading order: of the links `keep` takes. A flashback's own come and go with it. */
export function linkChanges(novel: Book, keep: (link: Link) => boolean = () => true): LinkChange[] {
  const out: LinkChange[] = [];
  // A book most of whose links hold throughout is read quickly: only the rest are looked at.
  const some = new Set(bookLinks(novel).filter((l) => (l.since || l.until) && keep(l)));
  if (!some.size) return out;
  const at = (id: string) => new Map(linksAt(novel, id).filter((l) => keep(l)).map((l) => [said(l), l]));
  let before: Map<string, Link> | undefined;
  for (const piece of novel.pieces) {
    const now = at(piece.id);
    if (before) {
      const was = before;
      const began = [...now].filter(([k]) => !was.has(k)).map(([, l]) => l);
      const ended = [...was].filter(([k]) => !now.has(k)).map(([, l]) => l);
      if (began.length || ended.length) out.push({ at: piece.id, began, ended });
    }
    before = now;
  }
  return out;
}

/**
 * What changes at a piece, a sentence for each two entries: "Ada Varn and Ben Varn: Allied with, now
 * Rivals with". One link in another's place reads as one change: "Marta Hollin: Factions The Watch, now The Tide Choir".
 */
export function linkChangeText(novel: Book, change: LinkChange): string[] {
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const pair = (l: Link) => [l.from, l.to].sort().join(" ");
  const ended = [...change.ended];
  const out: string[] = [];
  for (const l of change.began) {
    const i = ended.findIndex((x) => pair(x) === pair(l));
    if (i < 0) {
      // Left for another of the same kind, and that the only one it began: the change is of whom.
      const same = (x: Link) => x.kind === l.kind && x.from === l.from && !x.symmetric;
      const left = ended.findIndex((x) => same(x) && !change.began.some((b) => pair(b) === pair(x)));
      if (left >= 0 && change.began.filter(same).length === 1 && ended.filter(same).length === 1) {
        const [was] = ended.splice(left, 1) as [Link];
        out.push(`${name(l.from)}: ${l.label} ${name(was.to)}${was.details}, now ${name(l.to)}${l.details}`);
        continue;
      }
      out.push(`${name(l.from)}: now ${l.label} ${name(l.to)}${l.details}`);
      continue;
    }
    const [was] = ended.splice(i, 1) as [Link];
    // Both said from the one end: the new link's.
    const label = was.from === l.from ? was.label : was.reverse;
    out.push(l.symmetric && was.symmetric ? `${name(l.from)} and ${name(l.to)}: ${label}${was.details}, now ${l.label}${l.details}` : `${name(l.from)}: ${label} ${name(l.to)}${was.details}, now ${l.label}${l.details}`);
  }
  for (const l of ended) out.push(`${name(l.from)}: no longer ${l.label} ${name(l.to)}${l.details}`);
  return out;
}

/** How long an entry may go unmentioned (a plotline quiet, a character absent) before it counts as a gap: in scenes, or in words. */
export type GapThreshold = { scenes: number } | { words: number };

export const DEFAULT_GAP: GapThreshold = { scenes: 3 };

export interface Gap {
  lane: string;
  /** The first and last scene of the quiet stretch. */
  from: string;
  to: string;
  scenes: number;
  words: number;
  /** It runs to the end of the book: the thread is never picked up again. */
  open: boolean;
}

/**
 * Where each plotline goes quiet for longer than the threshold: the stretches between two of its
 * beats, and after its last beat to the end of the book. (Before its first beat it hasn't started.)
 */
export function gaps(s: { lanes: { id: string }[]; scenes: Piece[]; marks: Map<string, unknown>; words: number[] }, threshold: GapThreshold): Gap[] {
  const { words } = s;
  const out: Gap[] = [];
  for (const lane of s.lanes) {
    const beats = s.scenes.flatMap((scene, i) => (s.marks.has(gridKey(lane.id, scene.id)) ? [i] : []));
    if (!beats.length) continue;
    const stretches = beats.map((b, k) => [b + 1, (beats[k + 1] ?? s.scenes.length) - 1, beats[k + 1] === undefined] as const);
    for (const [first, last, open] of stretches) {
      if (last < first) continue;
      const n = last - first + 1;
      const w = words.slice(first, last + 1).reduce((a, b) => a + b, 0);
      const over = "scenes" in threshold ? n > threshold.scenes : w > threshold.words;
      if (over) out.push({ lane: lane.id, from: s.scenes[first]!.id, to: s.scenes[last]!.id, scenes: n, words: w, open });
    }
  }
  return out;
}

/** The scenes a zoom shows: those anywhere in a section (a part, a chapter), or (no zoom, or one that's gone) all. */
export function zoomed(novel: Book, scenes: Piece[], zoom: string | undefined): Piece[] {
  if (!zoom || !novel.sections.some((s) => s.id === zoom)) return scenes;
  const within = (id: string | undefined): boolean => {
    const section = sectionById(novel, id);
    return !!section && (section.id === zoom || within(section.parentId));
  };
  return scenes.filter((s) => within(s.sectionId));
}

// ——— Presence ———

export interface Presence {
  /** In the scene's metadata: any field of its that names the entry (a character's: its characters, or its point of view). */
  listed: boolean;
  /** It carries the scene: its point of view. */
  carries: boolean;
  /** Named in the prose (a mention). */
  mentioned: boolean;
  /** What its item carries, by its field's declared item properties: a scale's value (a theme's strength, 1–3), a choice's (a plotline's weight). */
  strength?: number;
  weight?: string;
  /** Whether that's the strongest: a choice's first value (a major beat), a scale's top (strength 3). */
  strongest?: boolean;
  /** Its item's first text property: a plotline's beat, a theme's note. */
  note?: string;
}

export interface PresenceMatrix {
  type: string;
  /** Entries of the type, by name; the view sorts them. */
  rows: Entity[];
  scenes: Piece[];
  /** By gridKey(entry, scene); absent: not there at all. */
  marks: Map<string, Presence>;
  /** Each scene's words, counted once. */
  words: number[];
  chapters: ReturnType<typeof sceneColumns>["chapters"];
  parts: ReturnType<typeof sceneColumns>["parts"];
}

/**
 * Where each entry of a type is in the book: listed in a scene's metadata (characters: point of
 * view or characters; locations, themes and plotlines: their lists), and named in its prose.
 */
/**
 * A piece body's mentioned IDs and word count, by its text: the same for every type's presence, and
 * for a body that hasn't changed since the book was last loaded (a long book's index works out every
 * type's at once).
 */
const bodyFacts = new Map<string, { named: Set<string>; words: number }>();
function factsOf(body: string): { named: Set<string>; words: number } {
  let facts = bodyFacts.get(body);
  if (!facts) {
    if (bodyFacts.size >= 4000) bodyFacts.delete(bodyFacts.keys().next().value!);
    bodyFacts.set(body, (facts = { named: new Set(mentions(body).map((m) => m.id)), words: countWords(body) }));
  }
  return facts;
}

export function presence(novel: Book, type: string, scenes: Piece[] = novel.pieces): PresenceMatrix {
  const rows = novel.entities.filter((e) => e.type === type).sort((a, b) => a.name.localeCompare(b.name));
  const ids = new Set(rows.map((r) => r.id));
  const marks = new Map<string, Presence>();
  for (const scene of scenes) {
    const { named } = factsOf(scene.body);
    const listed = new Map<string, Omit<Presence, "listed" | "carries" | "mentioned">>(entriesOf(novel, scene, type).map((id) => [id, {}]));
    const carrier = carrierOf(novel.kind, scene);
    for (const f of novel.kind.fields) {
      if (f.type.kind !== "entities" || f.type.entityType !== type || !f.type.item?.length) continue;
      for (const item of itemsOf(scene.fields[f.key])) {
        const [id] = entryIds(f, [item]);
        if (id) listed.set(id, carried(f.type.item, item));
      }
    }
    for (const id of new Set([...listed.keys(), ...named])) {
      if (!ids.has(id)) continue;
      marks.set(gridKey(id, scene.id), { ...listed.get(id), listed: listed.has(id), carries: carrier === id, mentioned: named.has(id) });
    }
  }
  return { type, rows, scenes, marks, words: scenes.map((s) => factsOf(s.body).words), ...sceneColumns(novel, scenes) };
}

/** What an item of a list field carries, for presence: its choice (weight), its scale (strength) and its first text (note). */
function carried(props: readonly ItemProp[], item: unknown): Omit<Presence, "listed" | "carries" | "mentioned"> {
  const o = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
  const out: Omit<Presence, "listed" | "carries" | "mentioned"> = {};
  for (const p of props) {
    const v = o[p.key];
    if (p.kind === "choice" && out.weight === undefined) {
      const weight = typeof v === "string" ? v : p.default;
      if (weight !== undefined) Object.assign(out, { weight, strongest: weight === p.values[0] });
    } else if (p.kind === "scale" && out.strength === undefined && typeof v === "number") Object.assign(out, { strength: v, strongest: v === p.max });
    else if (p.kind === "text" && out.note === undefined && typeof v === "string" && v) out.note = v;
  }
  return out;
}
