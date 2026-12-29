import type { BookKind, ItemProp } from "./kinds.ts";
import { fileTypesOf, recordTypesOf } from "./modules.ts";
import type { RelationshipStyle } from "./types.ts";

/** Lowercase Crockford base32: digits and letters without i, l, o, u. */
export const ID_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
export const ID_LENGTH = 6;
export const ID_PATTERN = /^([a-z]{2,8})_([0-9a-hjkmnp-tv-z]{6})$/;

/** Prefixes of the records every kind of book has; the book's own, its sections' and pieces' are its kind's, and its modules' records' theirs. */
export const RECORD_PREFIXES = {
  relationship: "rel",
  note: "note",
  task: "task",
} as const;

/**
 * What an entry's field holds (D18): its value in `fields:` is text, a number, yes/no, one of its options, an entry's ID, a list of IDs or a time.
 * Text, a number, a choice and a time may be a list of them (`list`, D28).
 */
export type FieldHolds = "text" | "long-text" | "number" | "yes-no" | "choice" | "entry" | "entries" | "time" | "piece";

/**
 * A field a type declares for its entries (D18, #138): the key in an entry's `fields:`, what it holds,
 * whether it shows on cards and whether its value can change at a piece.
 */
export interface EntryFieldDef {
  key: string;
  /** Default: the key in words ("kind_of_place" → "Kind of place"). */
  label?: string;
  holds: FieldHolds;
  /** A choice's options, in order. */
  options?: readonly string[];
  /** The entry type an entry or entries field names, or the types (D29: an ally is a person or a faction); none, any entry of the book's. */
  type?: string | readonly string[];
  card?: boolean;
  changes?: boolean;
  /** The heading it's shown under (D22): fields with the same heading are a group, for showing only. */
  heading?: string;
  /** Holds a list of its values (D28): text, a number, a choice (several of its options) or a time. */
  list?: boolean;
  /** What each entry of an entries field may carry (D28): an item is then an ID or `{ id, <key>: … }`, as a piece's are. */
  item?: readonly ItemProp[];
  /** What an entry or entries field's link is called from the entry it names (D28): "Member of". Read there, never written. */
  reverse?: string;
  /**
   * A two-way link (D29): it reads the same, under its label, from both ends ("Allied with"), and is
   * written in one end's file only. It has no `reverse`.
   */
  symmetric?: boolean;
  /** Whether the graph draws its links (D29). Default: yes, between the types the graph shows. */
  graph?: boolean;
  /** How the graph draws its links (D29), as a relationship type's style: a palette colour and a line. */
  style?: RelationshipStyle;
  /**
   * The entry is within the one it names (D30): the Belfry's `within` is Saltmere. Only on a field that
   * holds one entry of its own type and doesn't change at a piece, one to a type.
   */
  nests?: boolean;
  /** Its reverse is shown on the named entry's card (D29): the NPC's card says "Member of: the Tide Choir". */
  reverseCard?: boolean;
}

/** The types an entry or entries field names (D29: one, or several), or none for any type. */
export function fieldTypes(f: Pick<EntryFieldDef, "type">): readonly string[] | undefined {
  return f.type === undefined ? undefined : typeof f.type === "string" ? [f.type] : f.type;
}

/** Whether an entry or entries field may name an entry of `type`: one of its types, or any where it names none. */
export function namesType(f: Pick<EntryFieldDef, "type">, type: string): boolean {
  const types = fieldTypes(f);
  return !types || types.includes(type);
}

/** The holds a list may be of (D28): `entries` is a list already, and a list of entries is `entries`. */
export const LISTABLE: readonly FieldHolds[] = ["text", "number", "choice", "time"];

export interface EntityTypeDef {
  key: string;
  prefix: string;
  folder: string;
  label: string;
  /** Its label for a list of its entries, where adding an s won't do: "People". Default: plural(label). */
  plural?: string;
  color?: string;
  builtin: boolean;
  /**
   * What its entries are, where a feature needs to know: people (who can't be in two places at once),
   * places, or happenings (D31: events, placed in story time by a `when` and `duration` of their own;
   * writers read "event"). A book says the last of its own types; the first two are a kind's.
   */
  is?: "person" | "place" | "happening";
  /** Prefixes its entries' IDs may still have from before the book was of its kind: a journal's people, once a novel's characters (char). */
  formerPrefixes?: readonly string[];
  /**
   * A built-in type its kind gained after books of the kind were written (D31: the Novel's and the
   * Campaign's events). It steps aside in a book with a type of its own of the same key, prefix or
   * folder. The first entry of it writes its fields to the book's `entity_fields`, and nothing before does.
   */
  later?: true;
  /** Its entries' fields, in order (D18): the kind's defaults for a built-in type, unless the book declares its own. */
  fields?: readonly EntryFieldDef[];
}

/** Prefixes a book's own entry types may not use: its kind's (former ones too, but not those of a type that steps aside), its modules' records' and every kind's records'. */
export function reservedPrefixes(kind: BookKind): ReadonlySet<string> {
  return new Set([
    kind.prefix,
    ...(kind.formerPrefixes ?? []),
    ...kind.levels.flatMap((l) => [l.prefix, ...(l.formerPrefixes ?? [])]),
    kind.piece.prefix,
    ...(kind.piece.formerPrefixes ?? []),
    ...Object.values(RECORD_PREFIXES),
    ...recordTypesOf(kind).map((t) => t.prefix),
    ...fileTypesOf(kind).map((t) => t.prefix),
    ...kind.entityTypes.flatMap((t) => (t.later ? [] : [t.prefix, ...(t.formerPrefixes ?? [])])),
  ]);
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/** The prefix of an ID, or undefined if it is not a well-formed ID. */
export function idPrefix(id: string): string | undefined {
  return ID_PATTERN.exec(id)?.[1];
}

/** Generate a new random ID with the given prefix. */
export function newId(prefix: string, randomBytes: (n: number) => Uint8Array = cryptoRandom): string {
  if (!/^[a-z]{2,8}$/.test(prefix)) throw new Error(`Invalid ID prefix: ${prefix}`);
  const bytes = randomBytes(ID_LENGTH);
  let suffix = "";
  for (const b of bytes) suffix += ID_ALPHABET[b & 31];
  return `${prefix}_${suffix}`;
}

function cryptoRandom(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}
