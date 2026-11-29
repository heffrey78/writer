import { MANIFEST, NOVEL_MANIFEST, pluralPossessive, SCHEMA_VERSION, vocabulary, type Book } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { create } from "zustand";
import { api, keys } from "../api.ts";
import { Confirm } from "../ui/confirm.tsx";
import { useNotice } from "./notice.tsx";

/** What moving a book to format v3 means (D15), said where the writer is asked. */
export const NEW_FORMAT = `Writer keeps a book's settings in ${MANIFEST}, which says what kind of book it is. The novel moves there in one commit, with its GitHub tools; nothing else in it changes. gh-writer, and copies of Writer from before this one, won't open it afterwards.`;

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
 * Moving a novel in format v1 or v2 to v3 (D15), when the writer asks: a palette command for a book
 * still in ${NOVEL_MANIFEST}, and the dialog that asks first. And moving entries' own notes into the
 * book's notes (D20), for a book with an entry that still has some. Show `dialog` somewhere on the page.
 */
export function useNewFormat(novelId: string, novel: Book | undefined) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const [asking, setAsking] = useState(false);
  const notes = useEntryNotesMove();
  const notesLeft = !!novel?.entities.some((e) => e.body.trim());
  const shape = useShapeMove();
  const moveOn = novel?.kind.moveOn;
  const theirs = pluralPossessive(novel ? vocabulary(novel.kind).entity.many : "entries");
  const commands = [
    ...(novel?.manifest === NOVEL_MANIFEST ? [{ id: "novel.newFormat", title: "Move this book to the new format…", group: "Book", run: () => setAsking(true) }] : []),
    ...(notesLeft ? [{ id: "novel.entryNotes", title: `Move ${theirs} notes into your notes…`, group: "Book", run: notes.ask }] : []),
    ...(moveOn
      ? [
          { id: "novel.shapeMove", title: moveOn.label, group: "Book", run: () => shape.ask("move") },
          { id: "novel.shapeAdding", title: moveOn.adding, group: vocabulary(novel!.kind).content.One, run: () => shape.ask("adding") },
        ]
      : []),
  ];
  const moveShape = async () => {
    try {
      const done = await api.migrate(novelId, SCHEMA_VERSION, { shape: true });
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      // Undone as one: the book's own files; its tools, brought up to date, stay so.
      const files = done.files.filter((f) => !f.startsWith(".github/"));
      const commit = done.commit;
      show({
        message: `Moved: ${moveOn!.label.replace(/^Move this [^ ]+ to /, "").replace(/…$/, "")}.`,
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
      // In the book's own format: a gh-writer novel stays one.
      await api.migrate(novelId, novel?.manifest === NOVEL_MANIFEST ? (novel.config?.schema_version ?? 1) : SCHEMA_VERSION, { entryNotes: true });
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Moved: the ${theirs} notes are in your notes now, each in a note that mentions it.` });
    } catch (e) {
      show({ message: `Couldn't move the ${theirs} notes: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const move = async () => {
    try {
      await api.migrate(novelId, SCHEMA_VERSION);
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Moved to the new format: the book's settings are in ${MANIFEST} now.` });
    } catch (e) {
      show({ message: `Couldn't move the book to the new format: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const dialog = (
    <>
      <Confirm open={asking} onOpenChange={setAsking} title="Move this book to the new format?" description={NEW_FORMAT} action="Move it" onConfirm={() => void move()} />
      {moveOn && (
        <Confirm
          open={shape.asking !== false}
          onOpenChange={(open) => (open ? shape.ask() : shape.done())}
          title={`${moveOn.label.replace(/…$/, "")}?`}
          description={`${shape.asking === "adding" ? `To ${moveOn.adding.replace(/…$/, "").toLowerCase()}, the ${vocabulary(novel!.kind).book.one} moves first. ` : ""}${moveOn.says}`}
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
