import { pluralPossessive, vocabulary, type Book } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, keys } from "../api.ts";
import { Confirm } from "../ui/confirm.tsx";
import { hasLinksToMove, MoveLinksDialog, useLinksMove } from "./move-links.tsx";
import { useNotice } from "./notice.tsx";

/** What moving entries' notes into the book's notes means (D20), said where the writer is asked. */
export const entryNotesMove = (book: Book) => {
  const w = vocabulary(book.kind).entity;
  return `Writer keeps what you write about ${w.a} in your notes now. Each ${w.one}'s own notes become a note that mentions it, titled with its name and listed under In your notes on its page. Every word is kept, in one commit; nothing else changes.`;
};

/** Asking to move a book to its kind's newest shape (D23): from the palette, or from adding what only that shape has ("Add a scene…"). */
export const useShapeMove = create<{ asking: false | "move" | "adding"; ask: (why?: "move" | "adding") => void; done: () => void }>((set) => ({
  asking: false,
  ask: (why = "move") => set({ asking: why }),
  done: () => set({ asking: false }),
}));

/** Asking to move entries' notes (D20), from wherever an entry shows notes still in its file. */
export const useEntryNotesMove = create<{ asking: boolean; ask: () => void; done: () => void }>((set) => ({
  asking: false,
  ask: () => set({ asking: true }),
  done: () => set({ asking: false }),
}));

/**
 * Moving a book on, when the writer asks: entries' own notes into the book's notes (D20), for a book
 * with an entry that still has some, and a kind's earlier shape to its newest (D23). Palette commands,
 * and the dialogs that ask first. Show `dialog` somewhere on the page.
 */
export function useNewFormat(novelId: string, novel: Book | undefined) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const notes = useEntryNotesMove();
  const notesLeft = !!novel?.entities.some((e) => e.body.trim());
  const shape = useShapeMove();
  const moveOn = novel?.kind.moveOn;
  const theirs = pluralPossessive(novel ? vocabulary(novel.kind).entity.many : "entries");
  const links = useLinksMove();
  const commands = [
    ...(hasLinksToMove(novel)
      ? [{ id: "novel.linksMove", title: `Move the relationships into their ${vocabulary(novel!.kind).entity.many}…`, group: "Book", keywords: ["links", "format", "relationships"], run: links.ask }]
      : []),
    ...(notesLeft ? [{ id: "novel.entryNotes", title: `Move ${theirs} notes into your notes…`, group: "Book", run: notes.ask }] : []),
    ...(moveOn
      ? [
          moveOn.adding
            ? { id: "novel.shapeAdding", title: moveOn.adding, group: vocabulary(novel!.kind).content.One, run: () => shape.ask("adding") }
            : { id: "novel.shapeMove", title: moveOn.label, group: "Book", keywords: ["format", "event", "backstory"], run: () => shape.ask() },
        ]
      : []),
  ];
  const moveShape = async () => {
    try {
      const done = await api.migrate(novelId, { shape: true });
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      // Undone as one: the book's own files; its tools, brought up to date, stay so.
      const files = done.files.filter((f) => !f.startsWith(".github/"));
      const commit = done.commit;
      show({
        message: moveOn!.done ?? `Moved: ${moveOn!.label.replace(/^Move this [^ ]+ to /, "").replace(/…$/, "")}.`,
        ...(commit && files.length
          ? { action: { label: "Undo", run: () => void api.bible.undo(novelId, commit, files).then(() => queryClient.invalidateQueries({ queryKey: keys.novel(novelId) }), () => show({ message: "Something has changed since, so it wasn't undone." })) } }
          : {}),
      });
    } catch (e) {
      show({ message: `Couldn't move it: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const moveNotes = async () => {
    try {
      await api.migrate(novelId, { entryNotes: true });
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Moved: the ${theirs} notes are in your notes now, each in a note that mentions it.` });
    } catch (e) {
      show({ message: `Couldn't move the ${theirs} notes: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const dialog = (
    <>
      {novel && hasLinksToMove(novel) && <MoveLinksDialog novelId={novelId} novel={novel} />}
      {moveOn && (
        <Confirm
          open={shape.asking !== false}
          onOpenChange={(open) => (open ? shape.ask() : shape.done())}
          title={`${moveOn.label.replace(/…$/, "")}?`}
          description={`${shape.asking === "adding" && moveOn.adding ? `To ${moveOn.adding.replace(/…$/, "").toLowerCase()}, the ${vocabulary(novel!.kind).book.one} moves first. ` : ""}${moveOn.says}`}
          action="Move it"
          onConfirm={() => void moveShape()}
        />
      )}
      {novel && (
        <Confirm
          open={notes.asking}
          onOpenChange={(open) => (open ? notes.ask() : notes.done())}
          title={`Move ${theirs} notes into your notes?`}
          description={entryNotesMove(novel)}
          action="Move them"
          onConfirm={() => void moveNotes()}
        />
      )}
    </>
  );
  return { commands, dialog };
}
