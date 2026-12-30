import { vocabulary, type Book } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api, keys } from "../api.ts";
import type { moduleRecordTypes } from "../modules.tsx";
import { NotePage } from "../notes/note-page.tsx";
import { NOTE_BG } from "../notes/note-colors.tsx";
import { ErrorAlert } from "../ui/alert.tsx";
import { ItemModal, NewItem, useCloseTo, type OverState } from "../ui/item-modal.tsx";
import type { useSpell } from "./spell.ts";
import type { Workspace } from "./workspace.ts";

/*
 * The modals over the galleries (heffrey78/gh-writer#233): /note/<id> over Notes; /note/new makes a note at once,
 * untitled; /bible/new (?new=) and a module's /event/new make one, starting from its title. An entry or a record, once made, opens
 * beside the index's list (#134).
 */

/** The type a new entry is to be (/bible/new?new=place): not `type`, which is the index's filter by type, kept under the modal. */
export const NEW_TYPE = "new";

type Props = { novelId: string; novel: Book; workspace: Workspace; spell: ReturnType<typeof useSpell> };

/**
 * Once made, the item in the same modal or beside the index's list, the address naming it (in place
 * of …/new) and keeping the list's search and filters.
 */
function useMade(novelId: string, kind: string) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { state, search } = useLocation() as { state: OverState; search: string };
  return async (id: string) => {
    await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
    const kept = new URLSearchParams(search);
    kept.delete(NEW_TYPE);
    void navigate(`/novels/${novelId}/${kind}/${id}${kept.size ? `?${kept.toString()}` : ""}`, { replace: true, state: { ...state, focusProse: true } });
  };
}

function Gone({ what }: { what: string }) {
  return (
    <div className="grid gap-2">
      <h2 className="text-xl font-semibold">No such {what}</h2>
      <p className="text-muted">It may have been deleted.</p>
    </div>
  );
}

/** Where the focus goes when a note closes onto the Notes list and its card is no longer there (its color changed, say, under a filter by color). */
const notesPage = () => (/\/notes$/.test(window.location.pathname) ? document.getElementById("main") : null);

/** A note over the Notes gallery (heffrey78/gh-writer#235), whose search, filters and sort its address keeps. */
export function NoteOver({ novelId, novel, workspace, spell }: Props) {
  const { noteId } = useParams();
  const { search } = useLocation();
  const close = useCloseTo(`/novels/${novelId}/notes${search}`);
  const made = useMade(novelId, "note");
  const headingId = useId();
  const note = novel.notes.find((n) => n.id === noteId);
  return (
    <ItemModal title={noteId === "new" ? "New note" : (note?.title ?? "Note")} onClose={close} fallbackFocus={notesPage} className={note?.color && NOTE_BG[note.color]}>
      {noteId === "new" ? (
        <NewNote novelId={novelId} made={made} />
      ) : note ? (
        <NotePage key={note.id} novelId={novelId} novel={novel} note={note} workspace={workspace} spell={spell} embedded={{ headingId, modal: true }} />
      ) : (
        <Gone what="note" />
      )}
    </ItemModal>
  );
}

/** The notes being made, by the visit to /note/new that asked: one each, though StrictMode mounts it twice. */
const making = new Map<string, { note: Promise<{ id: string }>; showing: number; opened: boolean }>();

/**
 * A new note, as Keep makes one: at once, untitled, the caret in its words. Its title is its first
 * words until it's given one. Closed before it's made, it's left at once, so empty it's removed.
 */
function NewNote({ novelId, made }: { novelId: string; made: (id: string) => Promise<void> }) {
  const { key } = useLocation();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let asked = making.get(key);
    if (!asked) making.set(key, (asked = { note: api.notes.create(novelId, {}), showing: 0, opened: false }));
    const one = asked;
    one.showing++;
    let here = true;
    one.note.then(
      ({ id }) => {
        if (!here) return;
        one.opened = true;
        void made(id);
      },
      (e: unknown) => here && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      here = false;
      one.showing--;
      setTimeout(() => {
        if (one.showing) return;
        making.delete(key);
        // Gone before it opened (its page settles it once it's left): left as it is, empty.
        if (!one.opened) void one.note.then(({ id }) => api.notes.settle(novelId, id, {})).catch(() => undefined);
      });
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return problem ? <ErrorAlert title="Couldn't make the note">{problem}</ErrorAlert> : <p className="text-sm text-muted">New note…</p>;
}

/** A new module's record (an off-page event) over the Story bible, made from its title (heffrey78/gh-writer#236); then it opens beside the list. */
export function RecordOver({ type, novelId, novel, workspace }: Props & { type: ReturnType<typeof moduleRecordTypes>[number] }) {
  const close = useCloseTo(`/novels/${novelId}/bible#${slug(type.def.group)}`);
  const made = useMade(novelId, type.type);
  const view = { novelId, novel, workspace };
  const what = `New ${type.def.noun.label.toLowerCase()}`;
  return (
    <ItemModal title={what} onClose={close}>
      <NewItem heading={what} label="Title" placeholder={type.create.placeholder} make={async (title) => made(await type.create.make(view, title))}>
        {type.create.hint?.(view)}
      </NewItem>
    </ItemModal>
  );
}

/** A group's anchor in the gallery: "off-the-page". */
export const slug = (group: string) => group.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** A new story bible entry over the index, by its type (unless the address names it) and name (heffrey78/gh-writer#237); then it opens beside the list. */
export function EntryOver({ novelId, novel }: Props) {
  const [params] = useSearchParams();
  const kept = new URLSearchParams(params);
  kept.delete(NEW_TYPE);
  const close = useCloseTo(`/novels/${novelId}/bible${kept.size ? `?${kept.toString()}` : ""}`);
  const made = useMade(novelId, "bible");
  const typeId = useId();
  const asked = params.get(NEW_TYPE) ?? undefined;
  // Not named, the type the index is filtered to, when it's one.
  const filtered = params.get("type")?.split(",").filter(Boolean) ?? [];
  const known = (t: string | undefined) => novel.entityTypes.some((x) => x.key === t);
  const [chosen, setChosen] = useState(known(asked) ? asked! : filtered.length === 1 && known(filtered[0]) ? filtered[0]! : (novel.entityTypes[0]?.key ?? "character"));
  const w = vocabulary(novel.kind);
  const label = (novel.entityTypes.find((t) => t.key === chosen)?.label ?? w.entity.one).toLowerCase();
  return (
    <ItemModal title={`New ${label}`} onClose={close}>
      <NewItem heading={`New ${label}`} label="Name" make={async (name) => made((await api.bible.createEntity(novelId, chosen, { name })).id)}>
        {!asked && (
          <label htmlFor={typeId} className="flex items-center gap-2 text-sm text-muted">
            Type
            <select id={typeId} value={chosen} onChange={(e) => setChosen(e.target.value)} className="h-8 rounded-md border border-rule bg-raised px-2 text-ink">
              {novel.entityTypes.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </NewItem>
    </ItemModal>
  );
}
