import { isEntryItem, itemId, type FieldValue, type ListItem } from "@writer/core";

/*
 * A list field's values as its editor holds them (D28, #391): each with a key of its own, so two of the
 * same text stay two rows, and moved, given details and written back as the file has them.
 */

export interface ListRow {
  key: number;
  item: ListItem;
}

let next = 0;
export const listRows = (items: readonly ListItem[]): ListRow[] => items.map((item) => ({ key: next++, item }));
export const listRow = (item: ListItem): ListRow => ({ key: next++, item });

/** The rows with row `i` moved `by` places, or none where it can't go. */
export function moved<T>(rows: readonly T[], i: number, by: number): T[] | undefined {
  const to = i + by;
  if (i < 0 || i >= rows.length || to < 0 || to >= rows.length) return undefined;
  const out = [...rows];
  const [row] = out.splice(i, 1);
  out.splice(to, 0, row!);
  return out;
}

/**
 * An entries item with its detail `key` set, or taken off when given nothing: a plain ID becomes
 * `{ id, … }`, and an item left with only its ID is a plain ID again, as a hand would write it.
 */
export function withDetail(item: ListItem, key: string, value: string | number | undefined): ListItem {
  const id = itemId(item);
  if (id === undefined) return item;
  const out: Record<string, string | number> = isEntryItem(item) ? { ...(item as Record<string, string | number>) } : { id };
  if (value === undefined || value === "") delete out[key];
  else out[key] = value;
  return Object.keys(out).length === 1 ? id : (out as ListItem);
}

/** The value to save: the items in their order, or nothing when none are left. */
export const listValue = (rows: readonly ListRow[]): FieldValue | undefined => (rows.length ? rows.map((r) => r.item) : undefined);
