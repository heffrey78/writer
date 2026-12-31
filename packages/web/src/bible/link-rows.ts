import { linksOf, type Book, type Link, type LinksAt } from "@writer/core";

/*
 * The links an entry's page shows in its Links section (#458): each once, read from this entry's end,
 * whichever file it's written in. Not those of its one-entry fields (a person's home), which read among
 * its fields, nor the relationships of a book not yet moved, which are drawn over its pieces.
 */

export interface ShownLink {
  link: Link;
  other: string;
  /** A two-way link written the same in both ends' files is one link here: the other writings of it. */
  twins: Link[];
}

export interface LinkRow {
  /** Its kind of link, and the end it's read from: a one-way kind may link an entry both ways. */
  kind: string;
  side: "own" | "back" | "both";
  label: string;
  links: ShownLink[];
}

const same = (a: Link, b: Link) => a.since === b.since && a.until === b.until && a.note === b.note && a.details === b.details;

/**
 * An entry's links at `at` (over the whole book, without it), in rows by their kind as it's called from
 * here. `every`: its one-entry fields' and its relationships too, as the Relationships page shows them.
 */
export function linkRowsOf(book: Book, id: string, at?: LinksAt, every = false): LinkRow[] {
  const rows = new Map<string, LinkRow>();
  for (const { link, other, label } of linksOf(book, id, at)) {
    if (!link.field && !every) continue;
    const side = link.symmetric ? "both" : link.from === id ? "own" : "back";
    if (!every && side !== "back" && link.from === id && link.field?.def.holds === "entry") continue;
    const key = `${side}:${link.kind}`;
    const row = rows.get(key) ?? { kind: link.kind, side, label, links: [] };
    rows.set(key, row);
    const twin = side === "both" ? row.links.find((x) => x.other === other && same(x.link, link)) : undefined;
    if (twin) twin.twins.push(link);
    else row.links.push({ link, other, twins: [] });
  }
  const name = (x: string) => book.entities.find((e) => e.id === x)?.name ?? x;
  // From the other end there's no order of the author's to keep: by name.
  for (const row of rows.values()) if (row.side === "back") row.links.sort((a, b) => name(a.other).localeCompare(name(b.other)));
  return [...rows.values()];
}
