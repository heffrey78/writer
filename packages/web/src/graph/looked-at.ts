import { bookLinks, graphTypes, linkKinds, type Book } from "@writer/core";

/*
 * The entry the Relationships page was last looking at, kept on this device per book, so it opens
 * where it was left (#542).
 */

const key = (novelId: string) => `ghw:relationships-at:${novelId}`;

export function lookedAt(novelId: string): string | undefined {
  try {
    return localStorage.getItem(key(novelId)) ?? undefined;
  } catch {
    return undefined;
  }
}

export function lookAt(novelId: string, id: string): void {
  try {
    localStorage.setItem(key(novelId), id);
  } catch {
    // Not kept for next time.
  }
}

/** The entry with the most links the picture draws, of the types it shows: where to begin in a book not looked at yet. */
export function mostLinked(book: Book): string | undefined {
  const drawn = new Set(linkKinds(book).filter((k) => k.graph).map((k) => k.key));
  const counts = new Map<string, number>();
  for (const l of bookLinks(book)) if (drawn.has(l.kind) && l.from !== l.to) for (const end of [l.from, l.to]) counts.set(end, (counts.get(end) ?? 0) + 1);
  const types = new Set(graphTypes(book));
  const [first] = book.entities
    .filter((e) => types.has(e.type))
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  return first?.id ?? book.entities[0]?.id;
}
