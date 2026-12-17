import { create } from "zustand";
import type { PictureRef } from "./actions.ts";

/** Which picture Copy to… or Delete from the book (#372) is asking about: the book's page shows the dialog. Apart from it, so a card's page needn't load the API to have the menu. */
export interface Asking {
  picture: PictureRef;
  /** Back to where the menu was opened, once it's done. */
  refocus?: (() => void) | undefined;
}

export const useBookPictures = create<{ copying?: Asking | undefined; deleting?: Asking | undefined }>(() => ({}));

export const copyPictureTo = (picture: PictureRef, refocus?: () => void) => useBookPictures.setState({ copying: { picture, refocus } });
export const deletePicture = (picture: PictureRef, refocus?: () => void) => useBookPictures.setState({ deleting: { picture, refocus } });

