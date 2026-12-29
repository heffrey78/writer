import { mentions, type Book } from "@writer/core";
import { WriteAsPieceDialog } from "@writer/web/bible/write-event.tsx";
import type { StoryEvent } from "../core/index.ts";
import { events } from "./client.ts";

/** Write an off-page event as a scene (heffrey78/gh-writer#165): its note the synopsis. One the prose mentions is kept. */
export function WriteAsSceneDialog({ novelId, novel, event, onClose }: { novelId: string; novel: Book; event: StoryEvent; onClose: () => void }) {
  const mentioned = [...novel.allPieces, ...novel.entities, ...novel.moduleRecords].some((r) => mentions(r.body).some((m) => m.id === event.id));
  return (
    <WriteAsPieceDialog
      novelId={novelId}
      novel={novel}
      title={event.title}
      takes="title, time, people, places and plotlines, and its note as the synopsis"
      referred={mentioned ? "The story mentions it, so it's kept." : undefined}
      write={async (chapter, keep) => (await events.writeAsScene(novelId, event.id, { chapter, keep })).scene}
      onClose={onClose}
    />
  );
}
