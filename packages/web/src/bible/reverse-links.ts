import { isEntryItem, itemId, listOf, type EntryFieldDef, type FieldValue, type ListItem } from "@writer/core";
import { withDetail } from "./list-items.ts";

/*
 * A link edited from its other end (D28, #392): on a person's page, the factions whose `members` name
 * them. Only what was changed there is applied to each faction's own list as it is now, so an item
 * added, moved or given a detail meanwhile stays.
 */

const details = (item: ListItem | undefined): Readonly<Record<string, string | number>> => {
  if (!isEntryItem(item)) return {};
  const { id: _, ...rest } = item as Record<string, string | number>;
  return rest;
};

/** `item` with the details that differ between `was` and `now` set, or taken off; its others as they are. */
function withChanges(item: ListItem, was: ListItem | undefined, now: ListItem): ListItem {
  const before = details(was), after = details(now);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]).reduce((x, k) => withDetail(x, k, after[k]), item);
}

/**
 * The holding field's value with its link to `id` as changed from the other end: from `was` to `now`,
 * either undefined for no link. A new link goes last; a field left with nothing is no field.
 */
export function relinked(value: FieldValue | undefined, field: Pick<EntryFieldDef, "holds">, id: string, was: ListItem | undefined, now: ListItem | undefined): FieldValue | undefined {
  if (field.holds === "entry") return now !== undefined ? id : value === id ? undefined : value;
  const items = listOf(value);
  if (now === undefined) {
    const left = items.filter((x) => itemId(x) !== id);
    return left.length ? left : undefined;
  }
  const at = items.findIndex((x) => itemId(x) === id);
  if (at < 0) return [...items, withChanges(id, undefined, now)];
  return items.map((x, i) => (i === at ? withChanges(x, was, now) : x));
}

/**
 * The links as they are now (`theirs`) with what was changed since `was` in `mine` made to them: what
 * the editor shows once a file it would have written turned out to have changed.
 */
export function rebased(was: readonly ListItem[], mine: readonly ListItem[], theirs: readonly ListItem[]): ListItem[] {
  const by = (items: readonly ListItem[]) => new Map(items.map((x) => [itemId(x)!, x]));
  const before = by(was), after = by(mine), out = by(theirs);
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(id), a = after.get(id);
    if (JSON.stringify(b) === JSON.stringify(a)) continue;
    if (a === undefined) out.delete(id);
    else out.set(id, withChanges(out.get(id) ?? id, b, a));
  }
  return [...out.values()];
}
