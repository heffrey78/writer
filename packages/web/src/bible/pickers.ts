import { pieceSections, type Book } from "@writer/core";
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

/** The scenes, and the event a link starts or ends at already (D32), so its picker names it. */
export function boundItems(novel: Book, at: string | undefined): PickerItem[] {
  const event = novel.entities.find((e) => e.id === at);
  return event ? [{ value: event.id, label: event.name, group: novel.entityTypes.find((t) => t.key === event.type)?.label ?? "", keywords: event.aliases }, ...sceneItems(novel)] : sceneItems(novel);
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
