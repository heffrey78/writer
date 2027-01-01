import { imageUrl } from "@writer/client";
import { picturePath } from "@writer/core";
import { insertPicture, pictureAt, removePicture, selectPicture, setPicture, type PictureCallbacks } from "@writer/editor";
import type { Editor } from "@tiptap/core";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { usePictureActions } from "../pictures/actions.ts";
import { openPictureMenu } from "../pictures/picture-menu.tsx";
import { PictureInTextDialog, type PictureRequest } from "./picture-in-text.tsx";

export interface Pictures {
  /** Where a picture in the text loads from: the server's images route. */
  pictureUrl: (path: string) => string | undefined;
  /** The editor's callbacks for pictures dropped, pasted, changed or replaced, in the editor `get` gives. */
  picturesFor: (get: () => Editor | undefined) => PictureCallbacks;
  /** Ask for a new picture to put in `editor` at its caret: Add a picture, Insert a picture… in the palette. */
  ask: (editor: Editor | undefined, from?: File | "book") => void;
  /** The dialog, while one is asked about. */
  dialog: ReactNode;
}

/**
 * The picture flow of the writing view and a note's page (heffrey78/gh-writer#203, #200): a picture
 * to add (dropped, pasted, from a button or the palette) or change (Enter, a double-click, the
 * picture's toolbar) is asked about in a dialog, saved in images/ and put in, or changed, in the
 * editor it came from. Its menu (#371) has those and what every place can do with a picture.
 */
export function usePictures(novelId: string): Pictures {
  const pictureUrl = useCallback((path: string) => imageUrl(novelId, path), [novelId]);
  const [request, setRequest] = useState<PictureRequest>();
  // The editor the picture goes in: in a run, the one it was dropped on or asked for in.
  const pictureIn = useRef<Editor>(undefined);
  const common = usePictureActions(novelId);
  const picturesFor = (get: () => Editor | undefined): PictureCallbacks => {
    const edit = (at: number, change: boolean) => {
      const editor = get();
      const picture = editor && !editor.isDestroyed ? pictureAt(editor, at) : undefined;
      pictureIn.current = editor;
      if (picture) setRequest({ kind: "edit", at, picture, ...(change ? { change } : {}) });
    };
    return {
      add: (files, at) => {
        pictureIn.current = get();
        setRequest({ kind: "add", at, ...(files[0] ? { file: files[0] } : {}) });
      },
      edit: (at) => edit(at, false),
      change: (at) => edit(at, true),
      menu: (at, how) => {
        const editor = get();
        const picture = editor && !editor.isDestroyed ? pictureAt(editor, at) : undefined;
        if (!editor || !picture) return;
        const path = picturePath(picture.url);
        // Still the same picture there when the item runs (the menu was open a while).
        const here = () => {
          const now = get();
          return now && !now.isDestroyed && pictureAt(now, at)?.url === picture.url ? now : undefined;
        };
        // Back in the text with the picture selected, as it was: from the menu, and from the viewer.
        const refocus = () => {
          const now = here();
          if (now) selectPicture(now, at);
          else get()?.view.focus();
        };
        openPictureMenu(
          {
            place: "text",
            alt: picture.alt,
            actions: {
              ...(path ? common({ path, alt: picture.alt, caption: picture.caption ?? undefined }, { refocus }) : {}),
              describe: () => here() && edit(at, false),
              replace: () => here() && edit(at, true),
              remove: () => {
                const now = here();
                if (now) removePicture(now, at);
              },
            },
          },
          { at: { x: how.x, y: how.y }, from: editor.view.dom, ...(how.event ? { event: how.event } : {}), ...(how.touch ? { touch: true } : {}), ...(how.keyboard ? { keyboard: true } : {}), refocus },
        );
      },
    };
  };
  /** `from`: a file to put in, or the book's own pictures to choose from; asked in the dialog without it. */
  const ask = (editor: Editor | undefined, from?: File | "book") => {
    if (!editor || editor.isDestroyed) return;
    pictureIn.current = editor;
    setRequest({ kind: "add", at: editor.state.selection.from, ...(from === "book" ? { book: true } : from ? { file: from } : {}) });
  };
  const dialog = request && (
    <PictureInTextDialog
      novelId={novelId}
      request={request}
      pictureUrl={pictureUrl}
      onDone={(picture) => {
        setRequest(undefined);
        // Once the dialog has closed and given the text its focus back.
        requestAnimationFrame(() => {
          const editor = pictureIn.current;
          if (!editor || editor.isDestroyed) return;
          if (request.kind === "add") insertPicture(editor, picture, request.at);
          else setPicture(editor, request.at, picture);
        });
      }}
      onClose={() => setRequest(undefined)}
    />
  );
  return { pictureUrl, picturesFor, ask, dialog };
}
