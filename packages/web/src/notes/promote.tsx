import { pieceLevel, pieceSections, proseAsSummary, vocabulary, word, type Book, type Note } from "@writer/core";
import { chapterTitle } from "@writer/core/diagrams";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { api, keys } from "../api.ts";
import { plural } from "../bible/types.ts";
import { moduleRecordTypes } from "../modules.tsx";
import type { Workspace } from "../novel/workspace.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";

/**
 * Turn a note into story (heffrey78/gh-writer#205): an event of the book's (D31, its prose the summary, or a
 * longer note kept as what's said about it), what the kind's modules make of one (an off-page event, its
 * prose the event's note) or a scene at the end of a chapter (its prose the synopsis), keeping the note
 * (naming what it became) or removing it. What it became opens.
 */
export function PromoteNoteDialog({ novelId, novel, workspace, note, flush, open, onOpenChange }: { novelId: string; novel: Book; workspace: Workspace; note: Note; flush: () => Promise<void>; open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const id = useId();
  const w = vocabulary(novel.kind);
  const section = w.level(pieceLevel(novel));
  const view = { novelId, novel, workspace };
  // A note of more than a line can't be an event's summary: it stays, as a note about the event.
  const longer = !!note.body.trim() && proseAsSummary(note.body) === undefined;
  // What it can become: each of the book's types of event, and of the modules' records that a note can be made into, then a piece.
  const targets: { type: string; label: string; action: string; at: string; stays?: boolean; hint?: (v: typeof view) => ReactNode; make: (v: typeof view, note: Note, keep: boolean) => Promise<string> }[] = [
    ...eventTypesOf(novel).map(({ key, words }) => ({
      type: key,
      label: longer ? `${words.A}, and the note about it` : note.body.trim() && !note.untitled ? `${words.A}, the note as its summary` : words.A,
      action: `Make the ${words.one}`,
      at: "bible",
      stays: longer,
      make: async (_: typeof view, n: Note, k: boolean) => (await api.notes.toEvent(novelId, n.id, key, { keep: k })).id,
    })),
    ...moduleRecordTypes(novel.kind).flatMap((t) => (t.fromNote ? [{ type: t.type, at: t.type, ...t.fromNote }] : [])),
  ];
  const [to, setTo] = useState<string>(targets[0]?.type ?? "scene");
  const target = targets.find((t) => t.type === to);
  const [chapter, setChapter] = useState(pieceSections(novel).at(-1)?.id ?? "");
  const [keep, setKeep] = useState(true);
  const promote = useMutation({
    mutationFn: async () => {
      await flush();
      return target ? { id: await target.make(view, note, keep || !!target.stays) } : api.notes.promote(novelId, note.id, chapter, { keep });
    },
    onSuccess: async ({ id: made }) => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      onOpenChange(false);
      void navigate(`/novels/${novelId}/${target ? target.at : "scene"}/${made}`);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (target || chapter) promote.mutate();
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 grid w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-rule bg-raised p-5 text-ink shadow-xl"
        >
          <Dialog.Title className="text-lg font-semibold">Make “{note.title}” part of the {w.content.one}</Dialog.Title>
          <form onSubmit={submit} className="grid gap-3 text-sm">
            <fieldset className="grid gap-1.5">
              <legend className="mb-1 font-medium">It becomes</legend>
              {targets.map((t) => (
                <label key={t.type} className="flex items-center gap-2">
                  <input type="radio" name={`${id}-to`} checked={to === t.type} onChange={() => setTo(t.type)} />
                  {t.label}
                </label>
              ))}
              <label className="flex items-center gap-2">
                <input type="radio" name={`${id}-to`} checked={to === "scene"} onChange={() => setTo("scene")} />
                {w.piece.A} at the end of {section.a}, the note as its synopsis
              </label>
            </fieldset>
            {to === "scene" && (
              <label className="grid gap-1.5 font-medium">
                {section.One}
                <select value={chapter} onChange={(e) => setChapter(e.target.value)} className="h-9 rounded-md border border-rule bg-raised px-2 font-normal">
                  {pieceSections(novel).map((c) => (
                    <option key={c.id} value={c.id}>
                      {chapterTitle(novel, c)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <fieldset className="grid gap-1.5">
              <legend className="mb-1 font-medium">The note</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name={`${id}-keep`} checked={keep || !!target?.stays} onChange={() => setKeep(true)} />
                {target?.stays ? "Keep it, as what's said about the event" : "Keep it, noting what it became"}
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name={`${id}-keep`} checked={!keep && !target?.stays} disabled={target?.stays} aria-describedby={target?.stays ? `${id}-stays` : undefined} onChange={() => setKeep(false)} />
                Remove it
              </label>
              {target?.stays && (
                <p id={`${id}-stays`} className="text-xs text-muted">
                  It says more than a summary holds, so it&apos;s kept. It will start with a mention of the event.
                </p>
              )}
            </fieldset>
            {target?.hint?.(view)}
            {promote.isError && <ErrorAlert title={`Couldn't make it part of the ${w.content.one}`}>{promote.error.message}</ErrorAlert>}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button>Cancel</Button>
              </Dialog.Close>
              <Button type="submit" variant="primary" disabled={promote.isPending || (to === "scene" && !chapter)}>
                {target ? target.action : `Write the ${w.piece.one}`}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The book's types of event (D31), as sentences call one: "an event". */
export const eventTypesOf = (novel: Book) => novel.entityTypes.filter((t) => t.is === "happening").map((t) => ({ key: t.key, words: word({ label: t.label, plural: plural(t.label) }) }));
