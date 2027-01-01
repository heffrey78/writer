import { imageUrl } from "@writer/client";
import { fileTypesOf, pictureUses, vocabulary, type Book } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, keys } from "../api.ts";
import { useCommands } from "../commands.ts";
import { modulePictureFiles } from "../modules.tsx";
import { useNotice } from "../novel/notice.tsx";
import type { Workspace } from "../novel/workspace.ts";
import { Button } from "../ui/button.tsx";
import { Confirm } from "../ui/confirm.tsx";
import { Modal } from "../ui/dialog.tsx";
import { Picker, type PickerItem } from "../ui/picker.tsx";
import type { PictureRef } from "./actions.ts";
import { AddPicturesDialog } from "./add-pictures.tsx";
import { addPictures, focusPicture, useBookPictures, type Asking } from "./book-pictures-store.ts";
import { DescribePictureDialog } from "./describe-picture.tsx";
import { labelOfUse } from "./uses.ts";

/*
 * What the picture menu does to the whole book (#372): Copy to… another place, and Delete from the
 * book, every use and the file; and what the Pictures page does besides, Add pictures and Describe…
 * (#530). Asked about in a dialog the book's page keeps; each is one change
 * that the notice's Undo takes back.
 */

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A picture's size as it's shown, for a board's card: none if it doesn't load. */
export const sizeOf = (url: string | undefined) =>
  new Promise<{ width?: number; height?: number }>((resolve) => {
    if (!url) return resolve({});
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({});
    image.src = url;
  });

/** The dialogs, on a book's page. */
export function BookPictureDialogs({ novelId, novel, workspace }: { novelId: string; novel: Book; workspace: Workspace | undefined }) {
  const { copying, deleting, describing, adding } = useBookPictures();
  const w = vocabulary(novel.kind);
  useCommands(() => [{ id: "pictures.add", title: `Add pictures to the ${w.book.one}…`, group: "Book", keywords: ["image", "photo", "gallery", "upload"], run: () => addPictures() }], [w.book.one]);
  return (
    <>
      {copying && <CopyToDialog key={copying.picture.path} novelId={novelId} novel={novel} workspace={workspace} asking={copying} />}
      {describing && <DescribePictureDialog key={describing.picture.path} novelId={novelId} asking={describing} />}
      {adding && <AddPicturesDialog novelId={novelId} novel={novel} files={adding.files} />}
      {deleting && <DeleteDialog key={deleting.picture.path} novelId={novelId} novel={novel} workspace={workspace} asking={deleting} />}
    </>
  );
}

function useUndo(novelId: string) {
  const queryClient = useQueryClient();
  const show = useNotice((s) => s.show);
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
  return { refresh, show, undo: (commit: string, files: string[]) => () => void api.bible.undo(novelId, commit, files).then(refresh, () => show({ message: "Something has changed since, so it wasn't undone." })) };
}

const NEW_NOTE = "note:new";

function CopyToDialog({ novelId, novel, workspace, asking }: { novelId: string; novel: Book; workspace: Workspace | undefined; asking: Asking }) {
  const { picture, refocus } = asking;
  const w = vocabulary(novel.kind);
  const { refresh, show, undo } = useUndo(novelId);
  const [to, setTo] = useState<string>();
  const [busy, setBusy] = useState(false);
  const close = () => useBookPictures.setState({ copying: undefined });
  // Not to where it's shown already: a board shows it again only if asked to there.
  const using = new Set(pictureUses(novel, picture.path).map((u) => `${u.kind === "file" ? "file" : u.kind}:${u.id}`));
  const fileTypes = fileTypesOf(novel.kind).filter((t) => t.addPicture);
  const items: PickerItem[] = [
    { value: NEW_NOTE, label: "A new note", group: "Notes", keywords: ["new"] },
    ...novel.notes.map((n) => ({ value: `note:${n.id}`, label: n.title, group: "Notes" })),
    ...novel.allPieces.map((p) => ({ value: `piece:${p.id}`, label: p.title, group: w.piece.Many })),
    ...novel.entities.map((e) => ({ value: `entry:${e.id}`, label: e.name, group: w.entity.Many, keywords: e.aliases })),
    ...modulePictureFiles(novel.kind)
      .filter((t) => fileTypes.some((f) => f.key === t.type))
      .flatMap((t) => novel.moduleFiles.filter((f) => f.type === t.type).map((f) => ({ value: `file:${f.id}`, label: f.title, group: t.label }))),
  ].filter((i) => !using.has(i.value));
  const chosen = items.find((i) => i.value === to);

  const copy = async () => {
    if (!to || !chosen) return;
    setBusy(true);
    try {
      // What's typed but not saved is saved first, so the picture is added after it, not over it.
      await workspace?.autosave.flush();
      let [kind, id] = [to.slice(0, to.indexOf(":")), to.slice(to.indexOf(":") + 1)];
      let title = chosen.label;
      if (to === NEW_NOTE) {
        const made = await api.notes.create(novelId, { title: picture.alt || "A picture" });
        [kind, id, title] = ["note", made.id, picture.alt || "A picture"];
      }
      const size = kind === "file" ? await sizeOf(imageUrl(novelId, picture.path)) : {};
      const done = await api.pictures.copy(novelId, { path: picture.path, alt: picture.alt, ...size }, { kind: kind as "note", id });
      await refresh();
      close();
      show({ message: `Copied the picture to “${title}”.`, ...(done.commit ? { action: { label: "Undo", run: undo(done.commit, done.files) } } : {}) });
    } catch (e) {
      show({ message: `Couldn't copy the picture. ${message(e)}` });
      setBusy(false);
    }
  };

  return (
    <Modal title="Copy the picture to…" onClose={close} {...(refocus ? { focusAfter: () => (refocus(), null) } : {})}>
      <p className="text-sm text-muted">The same picture, with its description “{picture.alt || "none"}”: changing it in one place doesn't change the other.</p>
      <Picker label="Where to" items={items} value={to} onChange={setTo} placeholder="Choose a place…" />
      <div className="flex justify-end gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={!to || busy} onClick={() => void copy()}>
          Copy
        </Button>
      </div>
    </Modal>
  );
}

function DeleteDialog({ novelId, novel, workspace, asking }: { novelId: string; novel: Book; workspace: Workspace | undefined; asking: Asking }) {
  const { picture, refocus, beside } = asking;
  const w = vocabulary(novel.kind);
  const { refresh, show, undo } = useUndo(novelId);
  const [busy, setBusy] = useState(false);
  const uses = pictureUses(novel, picture.path);
  const close = () => {
    useBookPictures.setState({ deleting: undefined });
    if (refocus) setTimeout(refocus);
  };
  const remove = async () => {
    setBusy(true);
    try {
      await workspace?.autosave.flush();
      const done = await api.pictures.delete(novelId, picture.path);
      await refresh();
      const where = done.uses.length;
      show({
        message: `Deleted the picture from the ${w.book.one}${where ? `: it was in ${where === 1 ? "1 place" : `${where} places`}` : ""}.`,
        ...(done.commit ? { action: { label: "Undo", run: undo(done.commit, done.files) } } : {}),
      });
    } catch (e) {
      show({ message: `Couldn't delete the picture. ${message(e)}` });
    } finally {
      setBusy(false);
      useBookPictures.setState({ deleting: undefined });
      if (beside) focusPicture(beside);
    }
  };
  return (
    <Confirm
      open
      onOpenChange={(open) => !open && !busy && close()}
      title={`Delete “${picture.alt || "this picture"}” from the ${w.book.one}?`}
      description={
        uses.length ? (
          <>
            <span className="block">It's taken out of {uses.length === 1 ? "the one place" : `all ${uses.length} places`} it's used, and its file is deleted:</span>
            <span role="list" aria-label="Where it's used" className="mt-2 block list-disc pl-5">
              {uses.map((u) => (
                <span role="listitem" key={`${u.kind}:${u.id}:${u.portrait ? "p" : ""}`} className="list-item">
                  {labelOfUse(novel.kind, u)}
                </span>
              ))}
            </span>
          </>
        ) : (
          "It's not used anywhere. Its file is deleted."
        )
      }
      action="Delete"
      danger
      busy={busy}
      onConfirm={() => void remove()}
    />
  );
}
