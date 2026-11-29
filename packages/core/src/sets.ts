import { parseDocument } from "yaml";
import { editYaml, type YamlEdit } from "./edit.ts";
import type { EntityTypeDef, EntryFieldDef } from "./ids.ts";
import type { BookKind } from "./kinds.ts";

/*
 * Sets of types (#196): a game's (or any kind's) entry types and fields, ready made, picked when a
 * book is started or added to it later. A set is data shipped with the app beside the kinds, written
 * into a book's book.yaml as D18 declares a type's fields: so a book with one stays readable without
 * the app, and its fields can be changed afterwards like any others. No field is worked out (D22).
 * The app's entry points register the sets they ship (registerSet); the base never imports one.
 */

export interface TypeSet {
  key: string;
  /** What it's called where it's picked: "D&D 5.5e". */
  label: string;
  /** The kind of book it's for, by key. */
  kind: string;
  /** What it gives a book, in a sentence, where it's picked. */
  description: string;
  /** Fields for the kind's own types, by type key, in order: added after what the book's type has (entity_fields). */
  fields: Readonly<Record<string, readonly EntryFieldDef[]>>;
  /** Types of its own, with their fields: the book's own types once added (entity_types). */
  types: readonly Omit<EntityTypeDef, "builtin">[];
  /** What the book's README says of where the set comes from, as Markdown: a licence's attribution. */
  attribution?: string;
}

const registry = new Map<string, TypeSet>();

/** Make a set known: done by the app's entry points, for each set they ship. */
export function registerSet(set: TypeSet): void {
  registry.set(set.key, set);
}

/** The sets for a kind of book, in the order they were registered. */
export const setsFor = (kind: Pick<BookKind, "key">): TypeSet[] => [...registry.values()].filter((s) => s.kind === kind.key);

/** A registered set, by its key. */
export const knownSet = (key: string): TypeSet | undefined => registry.get(key);

/** A field a set has that the book's type has too, written differently: kept as the book has it, unless the writer takes the set's. */
export interface FieldDiffers {
  type: string;
  key: string;
  yours: EntryFieldDef;
  theirs: EntryFieldDef;
}

/** What adding a set does to a book's types, type by type, before it's done: shown, then written. */
export interface SetPlan {
  types: {
    type: string;
    label: string;
    /** Whether it's a type the set adds to the book (a monster), not one the book has. */
    added: boolean;
    /** The set's fields the type gets. */
    adds: EntryFieldDef[];
    /** Every field of the type's the book has, kept as it has them (but those taken as the set's). */
    keeps: EntryFieldDef[];
    /** Of those kept, the ones the set writes differently. */
    differs: FieldDiffers[];
    /** The type's whole list once the set is added: the book's, then the set's new fields after. */
    fields: EntryFieldDef[];
  }[];
}

/** Whether two declarations say the same (their order of keys aside). */
const same = (a: EntryFieldDef, b: EntryFieldDef) => {
  const norm = (f: EntryFieldDef) => JSON.stringify({ ...f, label: f.label ?? undefined, options: f.options ? [...f.options] : undefined, card: f.card || undefined, changes: f.changes || undefined });
  return norm(a) === norm(b);
};

/**
 * What adding `set` to a book whose types are `types` (the book's, with their fields as it reads them)
 * does: for each type the set covers, the fields it adds after the type's own, the fields it keeps and
 * where the set's differ. `use` names fields (`type.key`) to take as the set has them instead; their
 * place in the list stays the book's. A field the book has and the set doesn't is kept as it is.
 */
export function planSet(set: TypeSet, types: readonly Pick<EntityTypeDef, "key" | "label" | "fields">[], use: readonly string[] = []): SetPlan {
  const covered = [
    ...Object.entries(set.fields).map(([key, fields]) => ({ key, fields, own: types.find((t) => t.key === key), label: key })),
    ...set.types.map((t) => ({ key: t.key, fields: t.fields ?? [], own: types.find((x) => x.key === t.key), label: t.label })),
  ];
  return {
    types: covered.map(({ key, fields, own, label }) => {
      const mine = own?.fields ?? [];
      const adds = fields.filter((f) => !mine.some((g) => g.key === f.key));
      const differs = mine.flatMap((g): FieldDiffers[] => {
        const theirs = fields.find((f) => f.key === g.key);
        return theirs && !same(g, theirs) ? [{ type: key, key: g.key, yours: g, theirs }] : [];
      });
      const taken = (g: EntryFieldDef) => (use.includes(`${key}.${g.key}`) ? (differs.find((d) => d.key === g.key)?.theirs ?? g) : g);
      return {
        type: key,
        label: own?.label ?? label,
        added: !own,
        adds: [...adds],
        keeps: [...mine],
        differs,
        fields: [...mine.map(taken), ...adds],
      };
    }),
  };
}

/** A set's attribution as the README's section, for a book that doesn't have it yet; undefined where it has or the set has none. */
export function readmeWithSet(readme: string, set: TypeSet): string | undefined {
  if (!set.attribution || readme.includes(set.attribution)) return undefined;
  const lead = readme === "" || readme.endsWith("\n\n") ? "" : readme.endsWith("\n") ? "\n" : "\n\n";
  return `${readme}${lead}## ${set.label}\n\n${set.attribution}\n`;
}

/** A declaration as book.yaml writes it: only what it says, in D18's order of keys. */
const written = (f: EntryFieldDef): EntryFieldDef => ({
  key: f.key,
  ...(f.label ? { label: f.label } : {}),
  holds: f.holds,
  ...(f.options ? { options: [...f.options] } : {}),
  ...(f.type ? { type: f.type } : {}),
  ...(f.card ? { card: true } : {}),
  ...(f.changes ? { changes: true } : {}),
  ...(f.heading ? { heading: f.heading } : {}),
});

/**
 * book.yaml with a set's plan written in (D18's keys, the author's comments and layout kept): a kind's
 * type's fields under `entity_fields`, the book's own type's under its entry in `entity_types`, and a
 * type the set adds as a new entry there. A type whose list doesn't change is left as written.
 */
export function manifestWithSet(text: string, set: TypeSet, plan: SetPlan, builtin: (type: string) => boolean): string {
  const data = (parseDocument(text).toJS() ?? {}) as { entity_types?: { key?: unknown; fields?: unknown }[] };
  const custom = Array.isArray(data.entity_types) ? data.entity_types : [];
  const edits: YamlEdit[] = [];
  let appended = custom.length;
  for (const t of plan.types) {
    const fields = t.fields.map(written);
    if (t.added) {
      const def = set.types.find((x) => x.key === t.type)!;
      const entry = { key: def.key, prefix: def.prefix, folder: def.folder, label: def.label, ...(def.color ? { color: def.color } : {}), fields };
      edits.push(custom.length || appended > custom.length ? { path: ["entity_types", appended], value: entry } : { path: ["entity_types"], value: [entry] });
      appended++;
      continue;
    }
    if (!t.adds.length && !t.differs.some((d) => t.fields.includes(d.theirs))) continue;
    if (builtin(t.type)) edits.push({ path: ["entity_fields", t.type], value: fields });
    else edits.push({ path: ["entity_types", custom.findIndex((x) => x?.key === t.type), "fields"], value: fields });
  }
  return editYaml(text, edits);
}
