import { imageUrl } from "@writer/client";
import type { BookKind, PictureUse } from "@writer/core";
import { showPicture } from "@writer/editor";
import { ChevronLeft, ChevronRight, Ellipsis, Trash2, X } from "lucide-react";
import { Dialog, DropdownMenu } from "radix-ui";
import { useEffect, useRef, type PointerEvent } from "react";
import { useNavigate } from "react-router";
import { create } from "zustand";
import { fileName, usePictureActions, type PictureRef } from "./actions.ts";
import { besidePicture, deletePicture, describePicture, focusPicture } from "./book-pictures-store.ts";
import { describedHere } from "./gallery.ts";
import { openPictureMenu, usePictureMenuTrigger, type PictureMenuRequest } from "./picture-menu.tsx";
import { labelOfUse, pathOfUse } from "./uses.ts";

/*
 * A picture opened large, over the page (#369, #375): the picture menu's Open, and the gallery's, which
 * steps through the gallery's pictures as filtered: by the arrow keys, a swipe, or Previous and Next.
 * Go to where it's used opens the note, piece or entry at the picture. Escape, or Close, goes back,
 * the focus where it was.
 */

/** A picture to look at: with its uses (the gallery's), it can go to them. */
export type ViewerPicture = PictureRef & { uses?: PictureUse[] };

interface Viewing {
  novelId: string;
  pictures: ViewerPicture[];
  index: number;
  /** The book's kind, to say its uses in its words and find their pages. */
  kind?: BookKind;
  /** What had the focus when it opened, and has it back when it closes. */
  restore?: HTMLElement | null;
  /** In place of focusing `restore`: the text's picture selected again. */
  refocus?: () => void;
}

export const usePictureViewer = create<{ viewing: Viewing | undefined; open: (v: Viewing) => void; step: (by: number) => void; close: () => void }>((set, get) => ({
  viewing: undefined,
  open: (viewing) => set({ viewing: { restore: document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null, ...viewing } }),
  step: (by) => {
    const v = get().viewing;
    if (!v) return;
    const index = Math.min(v.pictures.length - 1, Math.max(0, v.index + by));
    if (index !== v.index) set({ viewing: { ...v, index } });
  },
  close: () => set({ viewing: undefined }),
}));

/** A swipe this far across (px), more across than down, steps to the next picture or back. */
const SWIPE = 48;

const BUTTON = "grid size-12 place-items-center rounded-full hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none disabled:opacity-30 disabled:hover:bg-transparent";

export function PictureViewer() {
  const { viewing, step, close } = usePictureViewer();
  const navigate = useNavigate();
  const common = usePictureActions(viewing?.novelId ?? "");
  const swipe = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
  const more = useRef<HTMLButtonElement>(null);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const picture = viewing?.pictures[viewing.index];
  const kind = viewing?.kind;
  // Where it's used that has a page: the cover has none.
  const places = picture && kind && viewing ? (picture.uses ?? []).flatMap((u) => {
    const path = pathOfUse(viewing.novelId, kind, u);
    return path ? [{ use: u, path, label: labelOfUse(kind, u) }] : [];
  }) : [];
  const goTo = (path: string) => {
    if (!picture) return;
    close();
    navigate(path, { state: { fromGallery: true } });
    showPicture(picture.path);
  };
  // Opened from the Pictures page, it can be deleted and described; from a text or a card, that's for the page (D36).
  const gallery = Boolean(kind);
  const remove = () => picture && viewing && deletePicture({ ...picture, alt: picture.alt || fileName(picture.path) }, () => focusPicture([picture.path]), besidePicture(viewing.pictures, viewing.index));
  const request = (): PictureMenuRequest | undefined => {
    if (!picture || !viewing) return undefined;
    const { copy, save, "copy-to": copyTo } = common(picture);
    // Asked about over the page, with the viewer gone: what's deleted isn't left on show.
    const closing = (run?: () => void) => run && (() => (close(), run()));
    return {
      place: "viewer",
      alt: picture.alt || "Picture",
      actions: { ...(places[0] ? { "go-to": () => goTo(places[0]!.path) } : {}), copy, save, "copy-to": closing(copyTo), ...(gallery ? { ...(describedHere(picture.uses) ? { describe: closing(() => describePicture(picture)) } : {}), delete: closing(remove) } : {}) },
    };
  };
  const menu = usePictureMenuTrigger(request);
  // The arrows step wherever the focus is while it's open (Next, once it's the last, has let it go), but in a menu of its.
  const open = Boolean(viewing);
  const asked = useRef<() => void>(undefined);
  asked.current = gallery ? () => (close(), remove()) : undefined;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Delete" && !e.defaultPrevented && asked.current && !(e.target as Element | null)?.closest?.("[role=menu], input, textarea")) {
        e.preventDefault();
        asked.current();
        return;
      }
      if ((e.key !== "ArrowRight" && e.key !== "ArrowLeft") || e.defaultPrevented || (e.target as Element | null)?.closest?.("[role=menu], input, textarea")) return;
      e.preventDefault();
      usePictureViewer.getState().step(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!viewing || !picture) return null;
  const count = viewing.pictures.length;
  const name = picture.alt || "Picture";

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    const s = swipe.current;
    swipe.current = undefined;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(e.clientY - s.y)) step(dx < 0 ? 1 : -1);
  };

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
          className="fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)_auto] text-white outline-none"
        >
          <div className="flex items-center gap-1 p-2">
            {count > 1 && (
              <p aria-live="polite" className="px-2 text-sm text-white/80">
                {viewing.index + 1} of {count}
              </p>
            )}
            <span className="flex-1" />
            {places.length === 1 && (
              <button type="button" onClick={() => goTo(places[0]!.path)} className="h-12 rounded-full px-4 text-sm hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none">
                Go to where it's used
              </button>
            )}
            {places.length > 1 && (
              <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger className="h-12 rounded-full px-4 text-sm hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none">Go to where it's used</DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content align="end" sideOffset={4} className="z-[60] min-w-56 rounded-md border border-rule bg-raised p-1 text-ink shadow-lg">
                    {places.map((p) => (
                      <DropdownMenu.Item key={`${p.use.kind}:${p.use.id}:${p.use.portrait ? "p" : ""}`} onSelect={() => goTo(p.path)} className="flex cursor-pointer items-center rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent-soft">
                        {p.label.charAt(0).toUpperCase() + p.label.slice(1)}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}
            {gallery && (
              <button type="button" aria-label="Delete from the book…" title="Delete from the book…" aria-keyshortcuts="Delete" className={BUTTON} onClick={() => (close(), remove())}>
                <Trash2 className="size-6" aria-hidden />
              </button>
            )}
            <button
              ref={more}
              type="button"
              aria-label="More…"
              title="More…"
              aria-haspopup="menu"
              className={BUTTON}
              onClick={() => {
                const r = request();
                const box = more.current!.getBoundingClientRect();
                if (r) openPictureMenu(r, { at: { x: box.left, y: box.bottom }, from: more.current, keyboard: true });
              }}
            >
              <Ellipsis className="size-6" aria-hidden />
            </button>
            <Dialog.Close className={BUTTON} aria-label="Close">
              <X className="size-6" aria-hidden />
            </Dialog.Close>
          </div>
          <div className="grid min-h-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 px-2">
            {count > 1 ? (
              <button
                ref={previous}
                type="button"
                aria-label="Previous picture"
                disabled={viewing.index === 0}
                // At the first, the button goes dim: the focus goes to Next rather than nowhere.
                onClick={() => (step(-1), viewing.index === 1 && next.current?.focus())}
                className={BUTTON}
              >
                <ChevronLeft className="size-7" aria-hidden />
              </button>
            ) : (
              <span />
            )}
            <div className="grid h-full min-h-0 touch-pan-y place-items-center" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => (swipe.current = undefined)}>
              <img
                ref={menu.ref}
                key={picture.path}
                src={imageUrl(viewing.novelId, picture.path)}
                alt={name}
                draggable={false}
                onContextMenu={menu.onContextMenu}
                className="max-h-full max-w-full object-contain [-webkit-touch-callout:none]"
              />
            </div>
            {count > 1 ? (
              <button
                ref={next}
                type="button"
                aria-label="Next picture"
                disabled={viewing.index === count - 1}
                onClick={() => (step(1), viewing.index === count - 2 && previous.current?.focus())}
                className={BUTTON}
              >
                <ChevronRight className="size-7" aria-hidden />
              </button>
            ) : (
              <span />
            )}
          </div>
          <div className="px-4 pt-2 pb-4 text-center">
            <Dialog.Title className="text-base font-medium">{name}</Dialog.Title>
            {picture.caption && <p className="text-sm text-white/75">{picture.caption}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
