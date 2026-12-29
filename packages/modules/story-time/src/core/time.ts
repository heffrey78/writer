import { dateKnown, entriesNamedBy, entriesOf, idsWithin, nestingPath, pieceValues, plural, recordEntries, recordType, recordTypesOf, storyTimeValue, typePlural, typesThatAre, vocabulary, word, type Book, type BookKind, type Entity, type FieldDef, type ModuleRecord, type Piece, type RecordTypeDef, type StoryTime, type Word } from "@writer/core";

/*
 * Story time (D14, #30): when each piece happens, a day of the story or a date, and how long it lasts,
 * and when the book's events do: its entries that are events (D31), and the records other modules keep
 * (an off-page event); the book's items in that order; and
 * who would have to be in two places at once. A piece's time is the module's `when` field, with its
 * duration; a record's is its type's story-time field.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/**
 * Where something sits in story time, in milliseconds. `dated` instants are real dates (an `at`, or a
 * relative day placed through calendar.start); relative days without a calendar are on their own
 * scale (day 1 at 0), which can't be compared with dates.
 */
export interface StoryInstant {
  start: number;
  /** start + duration, or start when there's no duration. */
  end: number;
  dated: boolean;
  /** Only its year, or its year and month, is known (D31): `start` is where that begins, not a moment. */
  known?: "year" | "month";
}

/** An ISO 8601 duration in milliseconds (a year as 365 days, a month as 30), or undefined if it isn't one. */
export function durationMs(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const m = /^P(?!$)(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(iso);
  if (!m) return undefined;
  const [y, mo, w, d, h, mi, s] = m.slice(1).map((v) => Number(v ?? 0)) as number[];
  return ((((y! * 365 + mo! * 30 + w! * 7 + d!) * 24 + h!) * 60 + mi!) * 60 + s!) * 1000;
}

/** Midnight UTC of an ISO date ("2024-03-01"), or undefined. */
function dateMs(date: string): number | undefined {
  const t = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(t) ? undefined : t;
}

/** A story time as an instant: dates as given (a year, or a year and a month, at its start); day N through `calendarStart` (day 1 is that date), or on the relative scale. */
export function storyInstant(when: StoryTime | undefined, duration: string | undefined, calendarStart?: string): StoryInstant | undefined {
  if (!when) return undefined;
  let start: number | undefined;
  let dated: boolean;
  let known: StoryInstant["known"];
  if ("at" in when) {
    // A date-time without a zone is story time, not anyone's local time: read as UTC.
    const at = /T\d{2}:\d{2}(:\d{2})?$/.test(when.at) ? `${when.at}Z` : when.at.length === 10 ? `${when.at}T00:00:00Z` : when.at;
    const t = Date.parse(at);
    if (Number.isNaN(t)) return undefined;
    start = t;
    dated = true;
    known = dateKnown(when.at);
  } else {
    const [hh, mm] = (when.time ?? "00:00").split(":").map(Number) as [number, number];
    const base = calendarStart ? dateMs(calendarStart) : undefined;
    start = (base ?? 0) + (when.day - 1) * DAY + (hh * 60 + mm) * MINUTE;
    dated = base !== undefined;
  }
  return { start, end: start + (durationMs(duration) ?? 0), dated, ...(known ? { known } : {}) };
}

/**
 * How far apart two moments are where one is dated only by its year or its month (D31), as far as
 * that says: "619 years", "2 months", or "" within the same one. Undefined where both are days.
 */
export function roughlyApart(a: StoryInstant, b: StoryInstant): string | undefined {
  const known = a.known === "year" || b.known === "year" ? "year" : (a.known ?? b.known);
  if (!known) return undefined;
  const [from, to] = a.start <= b.start ? [new Date(a.start), new Date(b.start)] : [new Date(b.start), new Date(a.start)];
  const years = to.getUTCFullYear() - from.getUTCFullYear();
  const months = years * 12 + to.getUTCMonth() - from.getUTCMonth();
  const [n, unit] = known === "month" && months < 24 ? [months, "month"] : [years, "year"];
  return n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "";
}

/**
 * The date Day 1 is when `date` is day `day` (heffrey78/gh-writer#239): Day 3 on 2026-10-12 makes Day 1 2026-10-10. Day 0
 * is the day before Day 1, as everywhere in story time.
 */
export function dayOneFor(date: string, day: number): string {
  return new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) - (day - 1) * DAY).toISOString().slice(0, 10);
}

/**
 * The items on days of the story that can't be placed among the dated ones: Day 1 has no date, and
 * the book has both. None when it's all one or the other.
 */
export function apartInTime(timeline: StoryTimeline): TimelineItem[] {
  const days = timeline.items.filter((i) => !i.at.dated);
  return days.length && days.length < timeline.items.length ? days : [];
}

/** The module's field: when a piece happens, with how long under `duration`. */
export const WHEN = { key: "when", durationKey: "duration", apartKey: "not_in_flashback" } as const;

/**
 * When a piece happens, and for how long: its `when` field, read as story time. With its book, read
 * through to its section where the kind keeps `when` on a level (D23: a scene's is its session's).
 */
export function timeOf(piece: Piece, book?: Book): { when?: StoryTime; duration?: string } {
  const values = book ? pieceValues(book, piece) : piece.fields;
  const when = storyTimeValue(values[WHEN.key]);
  const duration = values[WHEN.durationKey];
  return { ...(when ? { when } : {}), ...(typeof duration === "string" && duration ? { duration } : {}) };
}

/** Where a piece is in story time, through the book's calendar: undefined for one without a time. */
export function pieceInstant(book: Book, piece: Piece): StoryInstant | undefined {
  const { when, duration } = timeOf(piece, book);
  return storyInstant(when, duration, book.config?.calendar?.start);
}

/** The entry types whose entries are events (D31): the kind's, and those a book says are. */
export const eventTypes = (book: Book): string[] => typesThatAre(book, "happening");

/** Where an event is in story time, by its entry's own `when` and `duration` (D31): undefined for one without a time, or an entry that isn't an event. */
export function entryInstant(book: Book, entry: Entity, types: ReadonlySet<string> = new Set(eventTypes(book))): StoryInstant | undefined {
  return types.has(entry.type) ? storyInstant(entry.when, entry.duration, book.config?.calendar?.start) : undefined;
}

type StoryTimeFieldDef = FieldDef & { type: { kind: "story-time"; durationKey: string } };
const timeField = (kind: BookKind, type: RecordTypeDef) => type.fields(kind).find((f): f is StoryTimeFieldDef => f.type.kind === "story-time");

/** The record types of the kind's modules that happen in story time, those with a story-time field: an off-page event. */
export const timedTypes = (kind: BookKind): RecordTypeDef[] => recordTypesOf(kind).filter((t) => timeField(kind, t));

/** When a module's record happens, and for how long: its type's story-time field. */
export function recordTime(book: Book, record: ModuleRecord): { when?: StoryTime; duration?: string } {
  const type = recordType(book.kind, record.type);
  const f = type && timeField(book.kind, type);
  if (!f) return {};
  const when = storyTimeValue(record.fields[f.key]);
  const duration = record.fields[f.type.durationKey];
  return { ...(when ? { when } : {}), ...(typeof duration === "string" && duration ? { duration } : {}) };
}

/** What a module's record is called, in the forms sentences need, and after its title among pieces ("off page"). */
export function recordWords(book: Book, record: ModuleRecord): Word & { aside: string } {
  const type = recordType(book.kind, record.type);
  return { ...word(type?.noun ?? { label: record.type, plural: record.type }), aside: type?.aside ?? record.type };
}

/** What an entry is called by its type's name ("Event"), in the forms sentences need. */
export const entryWords = (book: Book, type: string): Word => {
  const t = book.entityTypes.find((x) => x.key === type);
  return word({ label: t?.label ?? type, plural: t ? typePlural(t) : type });
};

/** What an event on the timeline is called, and what's said of it among pieces: "off page" for a record, its type's name for an entry. */
export function itemWords(book: Book, i: TimelineItem): Word & { aside: string } {
  if (i.kind === "scene") return { ...vocabulary(book.kind).piece, aside: "" };
  if (i.kind === "record") return recordWords(book, i.record);
  const w = entryWords(book, i.entry.type);
  return { ...w, aside: w.one };
}

/** What else than pieces the book can place in story time, each name once: its modules' records ("event" for an off-page one), and its events by their types' names. */
export function eventNouns(book: Book): Word[] {
  const records = timedTypes(book.kind).map((t) => (t.noun.short ? word({ label: t.noun.short, plural: plural(t.noun.short) }) : word(t.noun)));
  const all = [...records, ...eventTypes(book).map((t) => entryWords(book, t))];
  return all.filter((w, k) => all.findIndex((x) => x.one === w.one) === k);
}

/** A scene, or an event with its time as written (`when`): an entry, or a module's record. */
export type TimelineItem =
  | { kind: "scene"; scene: Piece; at: StoryInstant }
  | { kind: "entry"; entry: Entity; when: StoryTime; at: StoryInstant }
  | { kind: "record"; record: ModuleRecord; when: StoryTime; at: StoryInstant };

export interface StoryTimeline {
  /** Scenes, entries that are events and the modules' records (off-page events) with a time, in story-time order: dated first, then relative days; reading order breaks ties. */
  items: TimelineItem[];
  /** Scenes in reading order that have no time. */
  undatedScenes: Piece[];
  undatedRecords: ModuleRecord[];
  /** Entries of an event type that have no time. */
  undatedEntries: Entity[];
}

export const itemId = (i: TimelineItem) => (i.kind === "scene" ? i.scene.id : i.kind === "entry" ? i.entry.id : i.record.id);

/** How much of a moment is known, least first: at the same start, 1390 comes before Jan 1390, and that before its first day. */
const precision = (at: StoryInstant) => (at.known === "year" ? 0 : at.known === "month" ? 1 : 2);

/** The book's scenes, its entries that are events, and the records its modules keep in story time (off-page events), in story-time order. */
export function storyTimeline(novel: Book): StoryTimeline {
  const start = novel.config?.calendar?.start;
  const items: TimelineItem[] = [];
  const undatedScenes: Piece[] = [];
  const undatedRecords: ModuleRecord[] = [];
  for (const scene of novel.pieces) {
    const at = pieceInstant(novel, scene);
    if (at) items.push({ kind: "scene", scene, at });
    else undatedScenes.push(scene);
  }
  const timed = new Set(timedTypes(novel.kind).map((t) => t.key));
  for (const record of novel.moduleRecords) {
    if (!timed.has(record.type)) continue;
    const { when, duration } = recordTime(novel, record);
    const at = storyInstant(when, duration, start);
    if (at && when) items.push({ kind: "record", record, when, at });
    else undatedRecords.push(record);
  }
  const undatedEntries: Entity[] = [];
  const events = new Set(eventTypes(novel));
  for (const entry of novel.entities) {
    if (!events.has(entry.type)) continue;
    const at = storyInstant(entry.when, entry.duration, start);
    if (at && entry.when) items.push({ kind: "entry", entry, when: entry.when, at });
    else undatedEntries.push(entry);
  }
  const reading = (i: TimelineItem) => (i.kind === "scene" ? i.scene.position : Infinity);
  items.sort((a, b) => Number(b.at.dated) - Number(a.at.dated) || a.at.start - b.at.start || precision(a.at) - precision(b.at) || reading(a) - reading(b) || itemId(a).localeCompare(itemId(b)));
  return { items, undatedScenes, undatedRecords, undatedEntries };
}

/** The entries an event's own fields name, each once, by their types. */
export function entriesNamed(book: Book, entry: Entity): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const id of new Set(entriesNamedBy(book, entry).flatMap((n) => n.ids))) {
    const type = book.entities.find((e) => e.id === id)?.type;
    if (type) out.set(type, [...(out.get(type) ?? []), id]);
  }
  return out;
}

/**
 * Who is where in an item: the people a piece's fields name (its point of view too) and the places,
 * by their types; an event's, from its type's fields the same way.
 */
export function cast(book: Book, i: TimelineItem): { characters: Set<string>; locations: Set<string> } {
  if (i.kind === "entry") {
    const named = entriesNamed(book, i.entry);
    const ofType = (is: "person" | "place") => new Set(typesThatAre(book, is).flatMap((t) => named.get(t) ?? []));
    return { characters: ofType("person"), locations: ofType("place") };
  }
  const of = (is: "person" | "place") => new Set(typesThatAre(book, is).flatMap((t) => (i.kind === "scene" ? entriesOf(book, i.scene, t) : recordEntries(book, i.record, t))));
  return { characters: of("person"), locations: of("place") };
}

export interface Overlap {
  character: string;
  a: TimelineItem;
  b: TimelineItem;
}

/**
 * Someone in two places at once: a character in two items whose times overlap (on the same scale),
 * whose locations are given, share none, and have none within another's (D30: the Belfry is in Saltmere). Items without a duration are moments: they overlap only
 * an item running across them, or a moment at the same time. One dated only by its year or its month
 * (D31) is never in the way: where in it isn't known.
 */
export function overlaps(book: Book, timeline: StoryTimeline): Overlap[] {
  const out: Overlap[] = [];
  const { items } = timeline;
  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    if (a.at.known) continue;
    const ca = cast(book, a);
    if (!ca.locations.size) continue;
    const nearby = new Set([...ca.locations].flatMap((l) => [...nestingPath(book, l).map((e) => e.id), ...idsWithin(book, l)]));
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]!;
      if (b.at.dated !== a.at.dated || b.at.known) continue;
      // Sorted by start: once b starts after a has ended (or after a's moment), nothing later overlaps a.
      if (b.at.start > a.at.end || (b.at.start === a.at.end && a.at.end > a.at.start)) break;
      const together = b.at.start < a.at.end || b.at.start === a.at.start;
      if (!together) continue;
      const cb = cast(book, b);
      if (!cb.locations.size || [...cb.locations].some((l) => ca.locations.has(l) || nearby.has(l))) continue;
      for (const character of ca.characters) if (cb.characters.has(character)) out.push({ character, a, b });
    }
  }
  return out;
}

/**
 * The scenes either side of a scene or an event in story time: the last one before it and the first after
 * it, on its own scale (dates, or relative days without a calendar). None for something undated.
 */
export function sceneNeighbours(timeline: StoryTimeline, id: string): { before?: Piece; after?: Piece } {
  const at = timeline.items.findIndex((i) => itemId(i) === id);
  if (at < 0) return {};
  const item = timeline.items[at]!;
  const scene = (i: TimelineItem | undefined) => (i?.kind === "scene" && i.at.dated === item.at.dated ? i.scene : undefined);
  let before: Piece | undefined;
  for (let i = at - 1; i >= 0 && !before; i--) before = scene(timeline.items[i]);
  let after: Piece | undefined;
  for (let i = at + 1; i < timeline.items.length && !after; i++) after = scene(timeline.items[i]);
  return { ...(before ? { before } : {}), ...(after ? { after } : {}) };
}
