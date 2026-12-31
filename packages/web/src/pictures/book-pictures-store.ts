import { create } from "zustand";
import type { PictureRef } from "./actions.ts";

/**
 * What's being asked about the book's pictures: Copy to… and Delete from the book (#372), Describe… and
 * Add pictures (#530). The book's page shows the dialog. Apart from it, so a card's page needn't load
 * the API to have the menu.
 */
export interface Asking {
  picture: PictureRef;
  /** Back to where the menu was opened, once it's done. */
  refocus?: (() => void) | undefined;
  /** The pictures beside it, nearest first: one of them has the focus once it's deleted. */
  beside?: string[] | undefined;
}

export const useBookPictures = create<{ copying?: Asking | undefined; deleting?: Asking | undefined; describing?: Asking | undefined; adding?: { files: File[] } | undefined }>(() => ({}));

export const copyPictureTo = (picture: PictureRef, refocus?: () => void) => useBookPictures.setState({ copying: { picture, refocus } });
export const deletePicture = (picture: PictureRef, refocus?: () => void, beside?: string[]) => useBookPictures.setState({ deleting: { picture, refocus, beside } });
export const describePicture = (picture: PictureRef) => useBookPictures.setState({ describing: { picture } });
export const addPictures = (files: File[] = []) => useBookPictures.setState({ adding: { files } });

/** The pictures after the one at `index`, then those before it: nearest first, for the focus once it's gone. */
export const besidePicture = (pictures: readonly { path: string }[], index: number): string[] => [...pictures.slice(index + 1), ...pictures.slice(0, index).reverse()].slice(0, 2).map((p) => p.path);

/** The first of `paths` that's on the Pictures page, or else its Add pictures button. */
export const pictureTile = (paths: string[]): HTMLElement | null =>
  paths.map((p) => document.querySelector<HTMLElement>(`[data-picture="${CSS.escape(p)}"]`)).find(Boolean) ?? document.querySelector<HTMLElement>("[data-add-pictures]");

/** The focus to `pictureTile`'s, once the dialog has gone: only if nothing else has taken it. */
export const focusPicture = (paths: string[]): void =>
  void setTimeout(() => {
    if (!document.activeElement || document.activeElement === document.body) pictureTile(paths)?.focus();
  }, 50);
