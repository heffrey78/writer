import { imageUrl } from "@writer/client";
import { useCallback, useEffect } from "react";
import { useNotice } from "../novel/notice.tsx";
import { copyPictureTo, deletePicture } from "./book-pictures-store.ts";
import type { PictureActions } from "./menu.ts";
import { usePictureViewer } from "./picture-viewer.tsx";

/** A picture in the book: its repository path (images/…) and its description. */
export interface PictureRef {
  path: string;
  alt: string;
  caption?: string | undefined;
}

/** A picture's file name, for the clipboard and a saved copy: "images/maps/varn.jpg" → "varn.jpg". */
export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

// The host's ways (the shell's, Android's) loaded when first asked for: a card's page needn't load them.
const host = () => import("./host.ts");

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * What every place can do with a picture of the book (#371): open it large, copy it to the
 * clipboard, save a copy outside the book, copy it to another place in the book and delete it from
 * the book (#372). Each place adds its own (Describe…, Remove).
 */
export function usePictureActions(novelId: string): (picture: PictureRef, options?: { refocus?: () => void }) => PictureActions {
  const show = useNotice((s) => s.show);
  // Loaded before it's asked for: WebKit lets a page write the clipboard only in the click's own turn.
  useEffect(() => void host(), []);
  return useCallback(
    (picture: PictureRef, { refocus }: { refocus?: () => void } = {}): PictureActions => {
      const url = imageUrl(novelId, picture.path);
      if (!url) return {};
      const name = fileName(picture.path);
      return {
        open: () => usePictureViewer.getState().open({ novelId, pictures: [picture], index: 0, ...(refocus ? { refocus } : {}) }),
        copy: () =>
          void host().then((h) => h.copyPicture(url, name)).then(
            () => show({ message: "Picture copied." }),
            (e: unknown) => show({ message: `Couldn't copy the picture. ${message(e)}` }),
          ),
        save: () =>
          void host().then((h) => h.savePictureCopy(url, name)).then(
            (saved) => saved === "saved" && show({ message: "Saved a copy of the picture." }),
            (e: unknown) => show({ message: `Couldn't save a copy of the picture. ${message(e)}` }),
          ),
        "copy-to": () => copyPictureTo(picture, refocus),
        delete: () => deletePicture(picture, refocus),
      };
    },
    [novelId, show],
  );
}
