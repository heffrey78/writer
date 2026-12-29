import { pieceSections, storyOrder, typePlural, typesThatAre, vocabulary, type Book, type Entity } from "@writer/core";
import { chapterTitle } from "../novel/navigation.tsx";
import type { PickerItem } from "../ui/picker.tsx";

/** Every scene in reading order, under its chapter, findable by title or chapter. */
export function sceneItems(novel: Book): PickerItem[] {
  return novel.pieces.map((s) => {
    const chapter = pieceSections(novel).find((c) => c.id === s.sectionId);
    const group = chapter ? chapterTitle(novel, chapter) : "";
    return { value: s.id, label: s.title, group, keywords: [group] };
  });
}

/** The events a span may start or end at (D32), in the order they happen: those with a time. */
export function boundEvents(novel: Book): Entity[] {
  const order = storyOrder(novel);
  const types = new Set(typesThatAre(novel, "happening"));
  return novel.entities.filter((e) => types.has(e.type) && order.has(e.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

/** What a span may start or end at: the scenes, then the events under their type; and what it does already (`at`), so its picker names it though it has lost its time. */
export function boundItems(novel: Book, at?: string): PickerItem[] {
  const events = boundEvents(novel);
  const now = events.some((e) => e.id === at) ? undefined : novel.entities.find((e) => e.id === at);
  const item = (e: Entity): PickerItem => {
    const type = novel.entityTypes.find((t) => t.key === e.type);
    return { value: e.id, label: e.name, group: type ? typePlural(type) : e.type, ...(e.aliases ? { keywords: e.aliases } : {}) };
  };
  return [...sceneItems(novel), ...(now ? [now] : []).concat(events).map(item)];
}

/** What a span's end is asked for as: "a scene", or "a scene or an event" in a book with events to choose. */
export function boundNoun(novel: Book): string {
  const piece = vocabulary(novel.kind).piece.a;
  return boundEvents(novel).length ? `${piece} or an event` : piece;
}

/** Every entry, under its type, findable by name or alias. */
export function entityItems(novel: Book, except?: string): PickerItem[] {
  return novel.entityTypes.flatMap((t) =>
    novel.entities
      .filter((e) => e.type === t.key && e.id !== except)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ value: e.id, label: e.name, group: t.label, keywords: e.aliases })),
  );
}
