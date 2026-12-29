import { backlinks, mentionsOf, pieceLevel, pieceSections, spansNaming, vocabulary, type Book, type Entity } from "@writer/core";
import { chapterTitle } from "@writer/core/diagrams";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { useId, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { api, keys } from "../api.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";

/**
 * Write an event as a piece (heffrey78/gh-writer#165, D31): which section it ends, and whether the event is
 * kept (naming the piece written from it) or removed. One the book refers to is kept. The new piece opens.
 */
export function WriteAsPieceDialog({
  novelId,
  novel,
  title,
  takes,
  referred,
  write: save,
  onClose,
}: {
  novelId: string;
  novel: Book;
  /** The event's. */
  title: string;
  /** What of it the piece has: "title, time, people, places and plotlines, and its note as the synopsis". */
  takes: string;
  /** Why it can't be removed, where something refers to it: "The story mentions it, so it's kept." */
  referred?: string | undefined;
  /** Writes it, and says the new piece's ID. */
  write: (section: string, keep: boolean) => Promise<string>;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const id = useId();
  const w = vocabulary(novel.kind);
  const level = w.level(pieceLevel(novel));
  const [section, setSection] = useState(pieceSections(novel).at(-1)?.id ?? "");
  const [keep, setKeep] = useState(true);
  const kept = keep || !!referred;
  const write = useMutation({
    mutationFn: () => save(section, kept),
    onSuccess: async (piece) => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      onClose();
      void navigate(`/novels/${novelId}/scene/${piece}`);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (section) write.mutate();
  };
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={`${id}-what`}
          className="fixed top-1/2 left-1/2 z-50 grid w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-rule bg-raised p-5 text-ink shadow-xl"
        >
          <Dialog.Title className="text-lg font-semibold">Write “{title}” as {w.piece.a}</Dialog.Title>
          <p id={`${id}-what`} className="text-sm text-muted">
            A new {w.piece.one} at the end of the {level.one}, with the event's {takes}.
          </p>
          <form onSubmit={submit} className="grid gap-3 text-sm">
            <label className="grid gap-1.5 font-medium">
              {level.One}
              <select value={section} onChange={(e) => setSection(e.target.value)} className="h-9 rounded-md border border-rule bg-raised px-2 font-normal">
                {pieceSections(novel).map((c) => (
                  <option key={c.id} value={c.id}>
                    {chapterTitle(novel, c)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1 font-medium">The event</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name={`${id}-keep`} checked={kept} onChange={() => setKeep(true)} />
                Keep it, noting the {w.piece.one} written from it
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name={`${id}-keep`} checked={!kept} disabled={!!referred} onChange={() => setKeep(false)} aria-describedby={referred ? `${id}-referred` : undefined} />
                Remove it: the {w.piece.one} takes its place
              </label>
              {referred && (
                <p id={`${id}-referred`} className="text-xs text-muted">
                  {referred}
                </p>
              )}
            </fieldset>
            {write.isError && <ErrorAlert title={`Couldn't write it as ${w.piece.a}`}>{write.error.message}</ErrorAlert>}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button>Cancel</Button>
              </Dialog.Close>
              <Button type="submit" variant="primary" disabled={!section || write.isPending}>
                Write the {w.piece.one}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Write an entry that's an event as a piece (D31): its summary the synopsis. One anything refers to is kept. */
export function WriteEventDialog({ novelId, novel, event, before, onClose }: { novelId: string; novel: Book; event: Entity; /** What's still being saved of it, saved first. */ before: () => Promise<unknown>; onClose: () => void }) {
  const links = backlinks(novel, event.id);
  const spans = spansNaming(novel, event.id);
  const referred =
    [links.scenes, links.relationships, links.records, links.entries, spans.relationships, spans.entries.filter((e) => e.id !== event.id), mentionsOf(novel, event.id)].some((x) => x.length) || novel.notes.some((n) => n.became === event.id);
  return (
    <WriteAsPieceDialog
      novelId={novelId}
      novel={novel}
      title={event.name}
      takes="name, its time and those it names, and its summary as the synopsis"
      referred={referred ? "Something in the book refers to it, so it's kept." : undefined}
      write={async (section, keep) => {
        await before();
        return (await api.bible.writeEvent(novelId, event.id, { section, keep })).piece;
      }}
      onClose={onClose}
    />
  );
}
