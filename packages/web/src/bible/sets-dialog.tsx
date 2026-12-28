import { fieldLabel, LISTABLE, typePlural, vocabulary, writtenItemProp, type Book, type EntryFieldDef, type FieldDiffers, type SetPlan } from "@writer/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { create } from "zustand";
import { api, keys } from "../api.ts";
import { useNotice } from "../novel/notice.tsx";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";

/*
 * Adding a set of types to a book already started (#213): what it adds to each type, which of the
 * book's fields it keeps, and where the set writes one differently (class as text, the set's a choice),
 * each with Use the set's. Written into book.yaml (and the README's attribution) in one commit, undone
 * as one; no entry's file changes, so every value written stays.
 */

export const useSetsDialog = create<{ open: boolean; show: () => void; close: () => void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  close: () => set({ open: false }),
}));

/** The sets the book's kind has, with what each would do now. */
export const useSets = (novelId: string) => useQuery({ queryKey: [...keys.novel(novelId), "sets"], queryFn: async () => (await api.bible.sets(novelId)).sets, staleTime: 60_000 });

export function SetsDialog({ novelId, novel }: { novelId: string; novel: Book }) {
  const { open, close } = useSetsDialog();
  if (!open) return null;
  return (
    <Modal title={`Import ${vocabulary(novel.kind).codex.one} types`} onClose={close} className="w-[min(44rem,calc(100vw-2rem))]">
      <Adding novelId={novelId} novel={novel} close={close} />
    </Modal>
  );
}

/** What a field holds, in words, to say how two declarations differ: "several texts" where it's a list (D28). */
function holdsWords(f: EntryFieldDef): string {
  if (f.list && LISTABLE.includes(f.holds)) return f.holds === "choice" ? `several of ${f.options?.length ?? 0} choices` : `several ${f.holds === "number" ? "numbers" : f.holds === "time" ? "times" : "texts"}`;
  switch (f.holds) {
    case "choice":
      return `one of ${f.options?.length ?? 0} choices`;
    case "long-text":
      return "long text";
    case "yes-no":
      return "yes or no";
    case "entry":
      return f.type ? `a ${[f.type].flat().join(" or ").replace(/_/g, " ")}` : "an entry";
    case "entries":
      return "entries";
    case "number":
      return "a number";
    case "time":
      return "a time";
    case "piece":
      return "one from the text";
    default:
      return "text";
  }
}

/** How the set writes a field the book has, unlike the book: "yours is text, the set's one of 12 choices". */
function difference(d: FieldDiffers): string {
  const { yours, theirs } = d;
  if (yours.holds !== theirs.holds || !!yours.list !== !!theirs.list || (yours.holds === "choice" && (yours.options ?? []).join() !== (theirs.options ?? []).join())) return `yours is ${holdsWords(yours)}, the set's ${holdsWords(theirs)}`;
  const said: string[] = [];
  if (fieldLabel(yours) !== fieldLabel(theirs)) said.push(`the set calls it ${fieldLabel(theirs)}`);
  if ((yours.heading ?? "") !== (theirs.heading ?? "")) said.push(theirs.heading ? `the set puts it under ${theirs.heading}` : "the set puts it under no heading");
  if (!!yours.card !== !!theirs.card) said.push(theirs.card ? "the set shows it on cards" : "the set leaves it off cards");
  if (!!yours.changes !== !!theirs.changes) said.push(theirs.changes ? "the set lets it change from one to another" : "the set keeps it the same throughout");
  if ((yours.reverse ?? "") !== (theirs.reverse ?? "")) said.push(theirs.reverse ? `the set calls it “${theirs.reverse}” from the other side` : "the set gives it no name from the other side");
  const details = (f: EntryFieldDef) => (f.item ?? []).map((p) => fieldLabel(p)).join(", ");
  if (JSON.stringify((yours.item ?? []).map(writtenItemProp)) !== JSON.stringify((theirs.item ?? []).map(writtenItemProp)))
    said.push(theirs.item?.length ? `the set gives each ${details(theirs).toLowerCase()}` : "the set gives each no details");
  return said.join("; ") || "the set writes it differently";
}

function Adding({ novelId, novel, close }: { novelId: string; novel: Book; close: () => void }) {
  const w = vocabulary(novel.kind);
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const sets = useSets(novelId);
  const [chosen, setChosen] = useState<string>();
  const [use, setUse] = useState<string[]>([]);
  const ids = useId();
  const list = sets.data ?? [];
  const set = list.find((s) => s.key === chosen) ?? list[0];
  const add = useMutation({
    mutationFn: () => api.bible.addSet(novelId, set!.key, use),
    onSuccess: async (done) => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      close();
      // Undone as one: book.yaml and the README. The book's tools, brought up to date, stay so.
      const files = done.files.filter((f) => !f.startsWith(".github/"));
      if (done.commit && files.length) {
        const commit = done.commit;
        show({
          message: `Added the ${set!.label} set.`,
          action: {
            label: "Undo",
            run: () => void api.bible.undo(novelId, commit, files).then(() => queryClient.invalidateQueries({ queryKey: keys.novel(novelId) }), () => show({ message: "Something has changed since, so it wasn't undone." })),
          },
        });
      }
    },
  });

  if (sets.isPending) return <p className="text-sm text-muted">Finding the sets…</p>;
  if (sets.isError) return <ErrorAlert title="Couldn't find the sets">{sets.error.message}</ErrorAlert>;
  if (!set) return <p className="text-sm text-muted">There are no sets of types for a {w.book.one} yet.</p>;
  const typeLabel = (t: SetPlan["types"][number]) => {
    const def = novel.entityTypes.find((x) => x.key === t.type);
    return def ? typePlural(def) : `${t.label}s`;
  };
  const names = (fs: EntryFieldDef[]) => fs.map(fieldLabel).join(", ");
  const nothing = set.plan.types.every((t) => !t.adds.length) && !use.length;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        add.mutate();
      }}
      className="grid gap-4"
    >
      {list.length > 1 && (
        <fieldset className="grid gap-1.5 text-sm">
          <legend className="mb-1 font-medium">Set</legend>
          {list.map((s) => (
            <label key={s.key} className="flex items-center gap-2">
              <input type="radio" name="set" checked={s.key === set.key} onChange={() => (setChosen(s.key), setUse([]))} /> {s.label}
            </label>
          ))}
        </fieldset>
      )}
      <p className="text-sm text-muted">
        <span className="font-medium text-ink">{set.label}.</span> {set.description} It's written into the {w.book.one}'s settings, after the fields you have; every {w.entity.one} keeps what's written in it.
      </p>
      <div className="grid max-h-[50vh] gap-3 overflow-y-auto">
        {set.plan.types.map((t) => (
          <section key={t.type} aria-labelledby={`${ids}-${t.type}`} className="grid gap-1.5 rounded-md border border-rule p-2 text-sm">
            <h3 id={`${ids}-${t.type}`} className="font-medium">
              {typeLabel(t)}
              {t.added && <span className="font-normal text-muted"> · a new type</span>}
            </h3>
            {t.adds.length > 0 && (
              <p>
                <span className="text-muted">Adds </span>
                {names(t.adds)}
              </p>
            )}
            {t.keeps.length > 0 && (
              <p>
                <span className="text-muted">Keeps yours </span>
                {names(t.keeps)}
              </p>
            )}
            {t.differs.map((d) => {
              const key = `${d.type}.${d.key}`;
              return (
                <label key={key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <input type="checkbox" checked={use.includes(key)} onChange={(e) => setUse((u) => (e.target.checked ? [...u, key] : u.filter((x) => x !== key)))} />
                  <span>
                    Use the set's {/^[A-Z]{2}/.test(fieldLabel(d.yours)) ? fieldLabel(d.yours) : fieldLabel(d.yours).toLowerCase()}
                    <span className="text-muted"> ({difference(d)})</span>
                  </span>
                </label>
              );
            })}
          </section>
        ))}
      </div>
      {add.isError && <ErrorAlert title="Couldn't add the set">{add.error.message}</ErrorAlert>}
      <div className="flex justify-end gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={add.isPending || nothing}>
          {add.isPending ? "Adding…" : nothing ? "Nothing to add" : `Add the ${set.label} set`}
        </Button>
      </div>
    </form>
  );
}
