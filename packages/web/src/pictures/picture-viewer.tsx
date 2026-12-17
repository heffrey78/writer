import { imageUrl } from "@writer/client";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { create } from "zustand";
import type { PictureRef } from "./actions.ts";

/*
 * A picture opened large, over the page (#369, #375): the picture menu's Open, and the gallery's.
 * Escape, or Close, goes back, the focus where it was.
 */

interface Viewing {
  novelId: string;
  pictures: PictureRef[];
  index: number;
  /** What had the focus when it opened, and has it back when it closes. */
  restore?: HTMLElement | null;
  /** In place of focusing `restore`: the text's picture selected again. */
  refocus?: () => void;
}

export const usePictureViewer = create<{ viewing: Viewing | undefined; open: (v: Viewing) => void; close: () => void }>((set) => ({
  viewing: undefined,
  open: (viewing) => set({ viewing: { restore: document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null, ...viewing } }),
  close: () => set({ viewing: undefined }),
}));

export function PictureViewer() {
  const { viewing, close } = usePictureViewer();
  const picture = viewing?.pictures[viewing.index];
  if (!viewing || !picture) return null;
  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/85" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (viewing.refocus) viewing.refocus();
            else if (viewing.restore?.isConnected) viewing.restore.focus({ preventScroll: true });
          }}
          className="fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)_auto] text-white outline-none">
          <div className="flex items-center justify-end p-2">
            <Dialog.Close className="grid size-12 place-items-center rounded-full hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none" aria-label="Close">
              <X className="size-6" aria-hidden />
            </Dialog.Close>
          </div>
          <div className="grid min-h-0 place-items-center px-4">
            <img src={imageUrl(viewing.novelId, picture.path)} alt={picture.alt} className="max-h-full max-w-full object-contain" />
          </div>
          <div className="px-4 pt-2 pb-4 text-center">
            <Dialog.Title className="text-base font-medium">{picture.alt || "Picture"}</Dialog.Title>
            {picture.caption && <p className="text-sm text-white/75">{picture.caption}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
