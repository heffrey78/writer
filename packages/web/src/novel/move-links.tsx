import { pieceName, vocabulary, type Book, type Disagreement, type FoldChoice, type LabelFold, type LinkSide, type SameLabel, type SideableKind } from "@writer/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { create } from "zustand";
import { api, keys } from "../api.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { useNotice } from "./notice.tsx";

/*
 * Moving a book's relationships into its entries, once (D29, #443): the writer sees how many move and
 * into which entries, may have a kind of link written at its other end, chooses wherever an entry's
 * field and its relationships disagree (#442), says how a kind called what one of its kind's own links
 * is called folds into it (under the book's own key unless the writer picks the other), and is told that earlier copies of Writer won't open the
 * book after. One commit, which Undo takes back.
 */

/** Asking to move the book's relationships into its entries: from the palette, or the relationships' own section. */
export const useLinksMove = create<{ asking: boolean; ask: () => void; done: () => void }>((set) => ({
  asking: false,
  ask: () => set({ asking: true }),
  done: () => set({ asking: false }),
}));

/** Whether the book has relationships to move: a book in format 3 with relationships or kinds of them. */
export const hasLinksToMove = (novel: Book | undefined) => !!novel && (novel.config?.schema_version ?? 3) < 4 && (novel.relationships.length > 0 || novel.relationshipTypes.length > 0);

export function MoveLinksDialog({ novelId, novel }: { novelId: string; novel: Book }) {
  const { asking, done } = useLinksMove();
  return asking ? <Asking novelId={novelId} novel={novel} onClose={done} /> : null;
}

function Asking({ novelId, novel, onClose }: { novelId: string; novel: Book; onClose: () => void }) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const [sides, setSides] = useState<Record<string, LinkSide>>({});
  const [choices, setChoices] = useState<Record<string, FoldChoice>>({});
  const [labels, setLabels] = useState<Record<string, LabelFold>>({});
  // Kinds with nothing written, kept only if the writer says so (#458).
  const [keep, setKeep] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<string>();
  const [moving, setMoving] = useState(false);
  const plan = useQuery({ queryKey: [...keys.novel(novelId), "links-move", sides, choices, labels], queryFn: () => api.linksMove(novelId, { sides, choices, labels }), placeholderData: (p) => p });
  const w = vocabulary(novel.kind);
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const piece = (id: string | undefined) => {
    const p = id && novel.allPieces.find((x) => x.id === id);
    return p ? pieceName(novel, p) : id;
  };
  const p = plan.data;
  const leaveOut = (p?.unused ?? []).map((k) => k.key).filter((k) => !keep.has(k));
  const open = (p?.disagreements ?? []).filter((d) => !choices[d.choice]);
  const blocked = !p || p.references.length > 0 || open.length > 0;
  const move = async () => {
    setMoving(true);
    try {
      const result = await api.migrate(novelId, { links: true, sides, choices, labels, leaveOut });
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      const files = result.files.filter((f) => !f.startsWith(".github/"));
      const commit = result.commit;
      onClose();
      show({
        message: `Moved: the relationships are links in their ${w.entity.many} now.`,
        ...(commit && files.length
          ? { action: { label: "Undo", run: () => void api.bible.undo(novelId, commit, files).then(() => queryClient.invalidateQueries({ queryKey: keys.novel(novelId) }), () => show({ message: "Something has changed since, so it wasn't undone." })) } }
          : {}),
      });
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setMoving(false);
    }
  };
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border border-rule bg-raised p-5 text-ink shadow-xl">
          <Dialog.Title className="text-lg font-semibold">Move the relationships into their {w.entity.many}?</Dialog.Title>
          <Dialog.Description className="text-sm">
            Each relationship becomes a link written in the {w.entity.one} it says most about, with when it holds and its note. Earlier copies of Writer won't open the{" "}
            {w.book.one} once it's moved: update Writer wherever you write. It's one change, which Undo takes back.
          </Dialog.Description>
          {!p ? (
            <p role="status" className="text-sm text-muted">
              {plan.isError ? `Couldn't see what would move: ${plan.error.message}` : "Looking at what moves…"}
            </p>
          ) : (
            <>
              <section aria-label="What moves" className="grid gap-1 text-sm">
                <p role="status">
                  {p.links === 1 ? "One relationship moves" : `${p.links} relationships move`} into {p.entries.length === 1 ? `one ${w.entity.one}` : `${p.entries.length} ${w.entity.many}`}:
                </p>
                <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted">
                  {p.entries.map((id) => (
                    <li key={id}>{name(id)}</li>
                  ))}
                </ul>
              </section>
              {p.references.length > 0 && (
                <ErrorAlert title="Some files name a relationship by its ID">
                  <p>Once it's a link, that would point nowhere. Take these out, then move the {w.book.one}:</p>
                  <ul className="list-disc pl-5">
                    {p.references.map((r) => (
                      <li key={r.path}>{r.path}</li>
                    ))}
                  </ul>
                </ErrorAlert>
              )}
              {p.sameLabel.map((s) => (
                <SameName key={s.relationship} same={s} value={labels[s.relationship] ?? s.fold} onChange={(fold) => setLabels({ ...labels, [s.relationship]: fold })} />
              ))}
              {p.sideable.map((k) => (
                <Side key={k.key} kind={k} value={sides[k.key] ?? k.side} onChange={(side) => setSides({ ...sides, [k.key]: side })} entity={w.entity.one} />
              ))}
              {p.unused.length > 0 && (
                <fieldset className="grid gap-1 text-sm">
                  <legend className="font-medium">Kinds of relationship you haven't used. Keep any?</legend>
                  <p className="text-muted">Those you don't tick are left out. You can make a kind of link again whenever you want one.</p>
                  <div className="flex flex-wrap gap-x-4">
                    {p.unused.map((k) => (
                      <label key={k.key} className="flex min-h-8 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={keep.has(k.key)}
                          onChange={(e) => {
                            const next = new Set(keep);
                            if (e.target.checked) next.add(k.key);
                            else next.delete(k.key);
                            setKeep(next);
                          }}
                        />
                        {k.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {p.disagreements.length > 0 && (
                <section aria-labelledby="links-disagree" className="grid gap-2">
                  <h3 id="links-disagree" className="text-sm font-semibold">
                    Where they say different things
                  </h3>
                  {p.disagreements.map((d) => (
                    <Choice key={d.choice} d={d} value={choices[d.choice]} onChange={(c) => setChoices({ ...choices, [d.choice]: c })} name={name} piece={piece} />
                  ))}
                </section>
              )}
            </>
          )}
          {failed && <ErrorAlert title="Couldn't move them">{failed}</ErrorAlert>}
          <div className="flex flex-wrap justify-end gap-2">
            <Dialog.Close asChild>
              <Button>Cancel</Button>
            </Dialog.Close>
            <Button variant="primary" disabled={blocked || moving} onClick={() => void move()}>
              {open.length ? `Choose ${open.length === 1 ? "one place" : `${open.length} places`} first` : "Move them"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Where a kind of link no default covers is written: the entries it starts from, or those it ends at. */
function Side({ kind, value, onChange, entity }: { kind: SideableKind; value: LinkSide; onChange: (side: LinkSide) => void; entity: string }) {
  const name = `side-${kind.key}`;
  return (
    <fieldset className="grid gap-1 text-sm">
      <legend className="font-medium">
        “{kind.label}”: written in which {entity}?
      </legend>
      <label className="flex items-center gap-2">
        <input type="radio" name={name} checked={value === "from"} onChange={() => onChange("from")} />
        The one it starts from, as “{kind.label}”
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name={name} checked={value === "to"} onChange={() => onChange("to")} />
        The one it ends at, as “{kind.reverse}”
      </label>
    </fieldset>
  );
}

/** A kind of relationship called what one of the kind's own links is: one link under which key, or two of the same name. */
function SameName({ same, value, onChange }: { same: SameLabel; value: LabelFold; onChange: (fold: LabelFold) => void }) {
  const name = `same-${same.relationship}`;
  const keyed = (key: string) => key.replace(/_/g, " ");
  return (
    <fieldset className="grid gap-1 text-sm">
      <legend className="font-medium">“{same.label}” is one of this kind's own links too. Make them one?</legend>
      <label className="flex items-center gap-2">
        <input type="radio" name={name} checked={value === "own"} onChange={() => onChange("own")} />
        One link, written as your “{keyed(same.own)}”
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name={name} checked={value === "default"} onChange={() => onChange("default")} />
        One link, written as the kind's “{keyed(same.default)}”
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name={name} checked={value === "apart"} onChange={() => onChange("apart")} />
        Keep them apart: two links called “{same.label}”
      </label>
    </fieldset>
  );
}

/** One disagreement: what the entry's field says there, and what its relationships say; the writer picks. */
function Choice({ d, value, onChange, name, piece }: { d: Disagreement; value: FoldChoice | undefined; onChange: (c: FoldChoice) => void; name: (id: string) => string; piece: (id: string | undefined) => string | undefined }) {
  const said = (ids: string[]) => (ids.length ? ids.map(name).join(", ") : "nothing");
  const span = [d.since ? `from ${piece(d.since)}` : "from the start", d.until ? `until ${piece(d.until)}` : ""].filter(Boolean).join(" ");
  return (
    <fieldset className="grid gap-1 rounded-md border border-rule px-3 py-2 text-sm">
      <legend className="px-1 font-medium">
        {name(d.entry)} · {d.field.replace(/_/g, " ")}, {span}
      </legend>
      <label className="flex items-center gap-2">
        <input type="radio" name={d.choice} checked={value === "field"} onChange={() => onChange("field")} />
        Its field: {said(d.fieldSays)}
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name={d.choice} checked={value === "links"} onChange={() => onChange("links")} />
        Its relationships: {said(d.linksSay)}
      </label>
    </fieldset>
  );
}
