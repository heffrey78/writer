import { appContextMenu, contributeMenuItems, watchLongPress } from "@writer/editor";
import { Dialog, DropdownMenu } from "radix-ui";
import { Fragment, useCallback, useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { create } from "zustand";
import { SheetHandle } from "../ui/sheet-handle.tsx";
import { pictureMenuGroups, type PictureActions, type PictureMenuEntry, type PicturePlace } from "./menu.ts";

/*
 * The picture menu (#370, #371): one menu wherever a picture is shown, opened by a right-click, a
 * long press (a sheet, as a phone has them), or the Menu key or Shift+F10 on a focused picture. In the
 * desktop app a right-click's menu is the app's own (context-menu.tsx): the picture adds its items
 * to it, above Back and Forward. Elsewhere it's this menu, in the app's theme, at the click; on a
 * phone, or by a long press, a sheet from the bottom. The focus goes back where it was, then the item
 * chosen runs.
 */

/** A picture's menu asked for: what it is, where it's shown and what can be done with it there. */
export interface PictureMenuRequest {
  place: PicturePlace;
  /** Its description: the sheet's title, and the menu's name for a screen reader. */
  alt: string;
  actions: PictureActions;
}

interface Shown {
  /** Each opening its own menu. */
  key: number;
  title: string;
  groups: PictureMenuEntry[][];
  at: { x: number; y: number };
  sheet: boolean;
  /** Opened from the keyboard: its first item takes the focus, as a menu opened by a key does. */
  keyboard: boolean;
  open: boolean;
  restore: HTMLElement | null;
  /** In place of focusing `restore`: the text's picture selected again, say. */
  refocus: (() => void) | undefined;
  container: HTMLElement | null;
}

const usePictureMenu = create<{ shown: Shown | undefined; set: (shown: Shown | undefined) => void }>((set) => ({ shown: undefined, set: (shown) => set({ shown }) }));

let opened = 0;
const NARROW = "(max-width: 47.99rem)";

/**
 * Open a picture's menu at `at`. `event` is the right-click that asked for it, if one did: in the
 * desktop app the picture's items go into the app's own menu for it instead. `touch`, or a narrow
 * window, makes it a sheet. `from` is what had the focus, and gets it back.
 */
export function openPictureMenu(request: PictureMenuRequest, how: { at: { x: number; y: number }; from: Element | null; event?: Event; touch?: boolean; keyboard?: boolean; refocus?: () => void }): void {
  const groups = pictureMenuGroups(request.place, request.actions);
  if (!groups.length) return;
  if (how.event && appContextMenu() && !how.touch) {
    for (const group of groups) contributeMenuItems(how.event, { items: group.map(({ label, run }) => ({ label, run })) });
    return;
  }
  how.event?.preventDefault();
  const focused = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  usePictureMenu.getState().set({
    key: ++opened,
    title: request.alt.trim() || "Picture",
    groups,
    at: how.at,
    sheet: !!how.touch || (typeof matchMedia === "function" && matchMedia(NARROW).matches),
    keyboard: !!how.keyboard,
    open: true,
    restore: focused ?? (how.from instanceof HTMLElement ? how.from : null),
    refocus: how.refocus,
    container: (how.from?.closest('[role="dialog"], [role="alertdialog"]') as HTMLElement | null) ?? null,
  });
}

/**
 * What a picture shown in the page (a card, a tile) needs to open its menu: a right-click, a long
 * press, and the Menu key or Shift+F10 on it focused. `get` gives the request when it's asked, or
 * nothing for no menu.
 */
export function usePictureMenuTrigger(get: () => PictureMenuRequest | undefined) {
  const latest = useRef(get);
  latest.current = get;
  const pressing = useRef<ReturnType<typeof watchLongPress> | undefined>(undefined);
  const ref = useCallback((el: HTMLElement | null) => {
    pressing.current?.stop();
    pressing.current = el
      ? watchLongPress(
          el,
          () => latest.current(),
          (request, at) => openPictureMenu(request, { at, from: el, touch: true }),
        )
      : undefined;
  }, []);
  useEffect(() => () => pressing.current?.stop(), []);
  return {
    ref,
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      if (e.defaultPrevented) return;
      // A long press just opened it: the browser's menu after it is the same press.
      if (pressing.current?.justFired()) return e.preventDefault();
      const request = latest.current();
      if (!request) return;
      openPictureMenu(request, { at: { x: e.clientX, y: e.clientY }, from: e.currentTarget, event: e.nativeEvent });
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => pictureMenuKey(e, e.currentTarget, () => latest.current()),
  };
}

/**
 * The Menu key or Shift+F10 on `on`, which has the focus: its picture menu, under it. In the desktop
 * app its own menu takes these keys, as a right-click on what has the focus. Answers whether it opened.
 */
export function pictureMenuKey(e: KeyboardEvent | globalThis.KeyboardEvent, on: HTMLElement, get: () => PictureMenuRequest | undefined): boolean {
  if (!(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) || e.defaultPrevented || appContextMenu()) return false;
  const request = get();
  if (!request) return false;
  e.preventDefault();
  const box = on.getBoundingClientRect();
  openPictureMenu(request, { at: { x: box.left + 16, y: Math.min(box.bottom, innerHeight - 8) }, from: on, keyboard: true });
  return true;
}

const ITEM = "flex cursor-pointer items-center rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent-soft";

/** The picture menu, or sheet, while one is open: mounted once, inside the router. */
export function PictureMenuHost() {
  const { shown, set } = usePictureMenu();
  const chosen = useRef<(() => void) | undefined>(undefined);
  const focusedFor = useRef(0);
  if (!shown) return null;
  const close = () => set({ ...shown, open: false });
  // The focus back where it was, then what was chosen, with the menu gone.
  const done = (e: Event) => {
    e.preventDefault();
    if (shown.refocus) shown.refocus();
    else if (shown.restore?.isConnected) shown.restore.focus({ preventScroll: true });
    const run = chosen.current;
    chosen.current = undefined;
    set(undefined);
    run?.();
  };
  const choose = (run: () => void) => {
    chosen.current = run;
    close();
  };

  if (shown.sheet) {
    return (
      <Dialog.Root key={shown.key} open={shown.open} onOpenChange={(o) => !o && close()}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content aria-describedby={undefined} onCloseAutoFocus={done} className="fixed inset-x-0 bottom-0 z-50 grid max-h-[85dvh] gap-1 overflow-y-auto rounded-t-2xl border-t border-rule bg-raised px-2 pt-0 pb-4 text-ink shadow-xl">
            <SheetHandle edge="bottom" onClose={close} />
            <Dialog.Title className="truncate px-3 pb-1 text-sm text-muted">{shown.title}</Dialog.Title>
            {shown.groups.map((group, i) => (
              <Fragment key={i}>
                {i > 0 && <hr className="mx-3 my-1 border-rule" />}
                <ul className="grid">
                  {group.map((item) => (
                    <li key={item.id}>
                      <button type="button" onClick={() => choose(item.run)} className="flex h-12 w-full items-center rounded-lg px-3 text-left text-base hover:bg-panel focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </Fragment>
            ))}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <DropdownMenu.Root key={shown.key} open={shown.open} onOpenChange={(o) => !o && close()}>
      <DropdownMenu.Trigger asChild>
        {/* Where the menu opens: the click, or under the picture. Only a place, never focused. */}
        <span aria-hidden className="pointer-events-none fixed size-0" style={{ left: shown.at.x, top: shown.at.y }} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={shown.container}>
        <DropdownMenu.Content aria-label={`Picture: ${shown.title}`} aria-labelledby={undefined} align="start"
          collisionPadding={8}
          // Opened by a key, its first item has the focus once the menu has taken it.
          ref={(el) => {
            if (!el || !shown.keyboard || !shown.open || focusedFor.current === shown.key) return;
            focusedFor.current = shown.key;
            requestAnimationFrame(() => el.querySelector<HTMLElement>('[role="menuitem"]')?.focus());
          }}
          onCloseAutoFocus={done} className="z-50 min-w-52 rounded-md border border-rule bg-raised p-1 text-ink shadow-lg">
          {shown.groups.map((group, i) => (
            <Fragment key={i}>
              {i > 0 && <DropdownMenu.Separator className="my-1 h-px bg-rule" />}
              <DropdownMenu.Group>
                {group.map((item) => (
                  <DropdownMenu.Item key={item.id} className={ITEM} onSelect={() => (chosen.current = item.run)}>
                    {item.label}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Group>
            </Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
