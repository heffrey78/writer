import { fieldLabel, isListField, LISTABLE, listOf, type Entity, type EntryFieldDef, type ItemProp } from "@writer/core";

/*
 * The Fields dialog's rows (#138, #390): each field's declaration as it's being edited, what's sent to be
 * saved, and which entries a field taken back to one value leaves with several (D28, point 8).
 */

/** What a detail on an entries field's items is, in words. */
export const DETAIL_KINDS: Record<ItemProp["kind"], string> = {
  choice: "One of some words",
  text: "Short text",
  scale: "A scale",
  time: "A time",
};

/** A detail of an entries field's items as it's being edited: its words as typed, its range as numbers. */
export interface DetailRow {
  id: number;
  key: string;
  label: string;
  kind: ItemProp["kind"];
  valuesText: string;
  default?: string;
  min: number;
  max: number;
  /** A scale's labels, kept as the book has them: the dialog doesn't edit them. */
  labels?: Readonly<Record<string, string>>;
  onCard: boolean;
  /** Its key follows its label until it's saved. */
  keyFromLabel: boolean;
}

/** A field in the dialog: its declaration as it's being edited, with the key it had (to rename its values) and its options as typed. */
export interface Row extends EntryFieldDef {
  id: number;
  was?: string;
  optionsText: string;
  /** Its key follows its label until the key is changed by hand. */
  keyFromLabel: boolean;
  details: DetailRow[];
}

let next = 0;

/** A key from a label: "Joined at" is joined_at. */
export const keyOf = (label: string) =>
  label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+|_+$/g, "");

export function detailRow(p?: ItemProp): DetailRow {
  if (!p) return { id: ++next, key: "", label: "", kind: "choice", valuesText: "", min: 1, max: 5, onCard: true, keyFromLabel: true };
  return {
    id: ++next,
    key: p.key,
    label: p.label || fieldLabel({ key: p.key }),
    kind: p.kind,
    valuesText: p.kind === "choice" ? p.values.join(", ") : "",
    ...(p.kind === "choice" && p.default ? { default: p.default } : {}),
    min: p.kind === "scale" ? p.min : 1,
    max: p.kind === "scale" ? p.max : 5,
    ...(p.kind === "scale" ? { labels: p.labels } : {}),
    onCard: p.onCard !== false,
    keyFromLabel: false,
  };
}

export const row = (f: EntryFieldDef, was?: string): Row => ({
  ...f,
  id: ++next,
  ...(was ? { was } : {}),
  label: f.label ?? fieldLabel(f),
  optionsText: (f.options ?? []).join(", "),
  keyFromLabel: !was,
  details: (f.item ?? []).map(detailRow),
});

const words = (text: string) => [...new Set(text.split(",").map((o) => o.trim()).filter(Boolean))];

/** A detail as it's sent to be saved. */
export function detailDeclared(d: DetailRow): ItemProp {
  const base = { key: d.key, label: d.label.trim() || fieldLabel({ key: d.key }), ...(d.onCard ? {} : { onCard: false }) };
  switch (d.kind) {
    case "choice": {
      const values = words(d.valuesText);
      return { ...base, kind: "choice", values, ...(d.default && values.includes(d.default) ? { default: d.default } : {}) };
    }
    case "scale":
      return { ...base, kind: "scale", min: d.min, max: d.max, labels: d.labels ?? {}, options: {} };
    default:
      return { ...base, kind: d.kind };
  }
}

/** A field as it's sent to be saved: only what D18, D22 and D28 let it say for what it holds. */
export function declared(r: Row): EntryFieldDef {
  const { key, label, holds, optionsText, type: of, card, changes, heading, list, reverse, details, symmetric, graph, style, reverseCard, nests } = r;
  const entry = holds === "entry" || holds === "entries";
  return {
    key,
    ...(label && label !== fieldLabel({ key }) ? { label } : {}),
    holds,
    ...(holds === "choice" ? { options: words(optionsText) } : {}),
    ...(entry && of ? { type: of } : {}),
    ...(card ? { card } : {}),
    ...(changes ? { changes } : {}),
    ...(heading?.trim() ? { heading: heading.trim() } : {}),
    ...(list && LISTABLE.includes(holds) ? { list: true } : {}),
    ...(entry && !symmetric && reverse?.trim() ? { reverse: reverse.trim() } : {}),
    // D29's keys, kept as the book has them: the dialog doesn't edit them yet.
    ...(entry && symmetric ? { symmetric } : {}),
    ...(entry && graph === false ? { graph } : {}),
    ...(entry && style ? { style } : {}),
    ...(entry && !symmetric && reverseCard ? { reverseCard } : {}),
    // D30's, kept while the field still can: one entry of its type, the same all through the book.
    ...(holds === "entry" && of && !changes && !symmetric && nests ? { nests } : {}),
    ...(holds === "entries" && details.length ? { item: details.map(detailDeclared) } : {}),
  };
}

/** What's wrong with a field's details, said for the writer; undefined where nothing is. */
export function detailsProblem(r: Row): string | undefined {
  if (r.holds !== "entries") return undefined;
  const name = r.label || r.key;
  const seen = new Set<string>();
  for (const d of r.details) {
    if (!d.key) return `A detail of ${name} needs a name.`;
    if (!/^[a-z][a-z0-9_]*$/.test(d.key) || d.key === "id") return `${d.label || d.key} can't be a detail of ${name}: give it a name that starts with a letter, and isn't “id”.`;
    if (seen.has(d.key)) return `${name} has two details called ${d.label || d.key}.`;
    seen.add(d.key);
    if (d.kind === "choice" && !words(d.valuesText).length) return `${d.label} on ${name} is one of some words: give them, separated by commas.`;
    if (d.kind === "scale" && (!Number.isInteger(d.min) || !Number.isInteger(d.max) || d.min > d.max)) return `${d.label} on ${name} is a scale: give whole numbers, the lowest first.`;
  }
  return undefined;
}

/**
 * The fields saving would take from several values back to one (D28, point 8), each with the entries of
 * the type that hold more than one there, at the start or from a piece on. Their values are kept as written;
 * the writer is asked first.
 */
export function narrowed(before: readonly EntryFieldDef[], rows: readonly Row[], entries: readonly Entity[]): { row: Row; entries: Entity[] }[] {
  return rows.flatMap((r) => {
    const was = r.was === undefined ? undefined : before.find((f) => f.key === r.was);
    if (!was || !isListField(was) || isListField(declared(r))) return [];
    const several = (v: Entity["fields"][string] | undefined) => listOf(v).length > 1;
    const holding = entries.filter((e) => several(e.fields[was.key]) || (e.changes ?? []).some((c) => c.field === was.key && several(c.value ?? undefined)));
    return holding.length ? [{ row: r, entries: holding }] : [];
  });
}
