import type { LibraryEntry } from "@writer/client";
import type { Day } from "@writer/core";
import { DICTATE_KEYS } from "@writer/editor";
import { BookPlus, FolderOpen, GitBranch, ListTodo, Mic, Plus } from "lucide-react";
import { Dialog, DropdownMenu, Popover } from "radix-ui";
import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { keyCaps, useCommands } from "../commands.ts";
import { useNarrow } from "../narrow.ts";
import { onAndroid } from "../platform.ts";
import { AddToBook, taskWord } from "../tasks/shelf-today.tsx";
import { cn } from "../ui/cn.ts";
import { SheetHandle } from "../ui/sheet-handle.tsx";
import type { AddMode } from "./library-page.tsx";

/*
 * The shelf's one Add (#381, #384), as chosen from #383's mock-ups (option B): a button floating at
 * the window's foot that opens to Dictate, a task in the words of the book opened last ("To-do" for a
 * journal), and Book: New book, Open a folder, Clone from GitHub. In a wide window it fans up from the
 * button as a menu, Book's choices together nearest it; in a narrow one, a phone's, a sheet from the
 * bottom.
 * The task is the shelf's add line, with its days and its choice of book, in a popover over the
 * button or a sheet. The focus comes back to Add after each, and what was chosen runs then, so a
 * dialog it opens gives the focus back to Add too.
 */

type Open = "menu" | "task";

/** `button` is Add itself, for the page's dialogs to give the focus back to. */
export function AddOnShelf({ shelf, today, add, dictate, button }: { shelf: LibraryEntry[]; today: Day; add: (mode: AddMode) => void; dictate: (() => void) | undefined; button: RefObject<HTMLButtonElement | null> }) {
  const narrow = useNarrow();
  const [open, setOpen] = useState<Open>();
  // The menu and the popover open inside the page's main landmark, in Add's own box.
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const chosen = useRef<(() => void) | undefined>(undefined);
  // The word of the book the add line starts with, the one opened last.
  const w = shelf[0] && taskWord(shelf[0]);
  useCommands(() => (w ? [{ id: "shelf.add-task", title: `Add ${w.a}…`, group: "Your books", keywords: ["task", "to-do", "to do", "quick add"], run: () => setOpen("task") }] : []), [w?.a]);

  // The focus back on Add, then what was chosen.
  const done = (e: Event) => {
    e.preventDefault();
    button.current?.focus({ preventScroll: true });
    const run = chosen.current;
    chosen.current = undefined;
    run?.();
  };
  const choose = (run: () => void) => {
    chosen.current = run;
    if (narrow) setOpen(undefined);
  };
  const toTask = () => setOpen("task");
  const books: { mode: AddMode; label: string; icon: ReactNode }[] = [
    { mode: "new", label: "New book", icon: <BookPlus className="size-5" aria-hidden /> },
    ...(onAndroid ? [] : [{ mode: "open" as const, label: "Open a folder", icon: <FolderOpen className="size-5" aria-hidden /> }]),
    { mode: "clone", label: "Clone from GitHub", icon: <GitBranch className="size-5" aria-hidden /> },
  ];
  const taskTitle = w ? `Add ${w.a}` : "";

  if (narrow)
    return (
      <>
        <button
          ref={button}
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen("menu")}
          className="fixed right-4 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-30 grid size-15 place-items-center rounded-2xl bg-accent-fill text-on-accent shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Plus className="size-7" aria-hidden />
          <span className="sr-only">Add</span>
        </button>
        <Sheet title="Add" open={open === "menu"} onClose={() => setOpen(undefined)} onCloseAutoFocus={done}>
          <ul className="grid">
            {w && <SheetItem icon={<ListTodo className="size-5" aria-hidden />} label={w.One} onClick={() => choose(toTask)} first />}
            {dictate && <SheetItem icon={<Mic className="size-5" aria-hidden />} label="Dictate" onClick={() => choose(dictate)} first={!w} />}
          </ul>
          {(w || dictate) && <hr className="mx-3 my-1 border-rule" />}
          <p className="px-3 pt-1 text-xs text-muted" aria-hidden>
            Book
          </p>
          <ul className="grid" aria-label="Book">
            {books.map((b) => (
              <SheetItem key={b.mode} icon={b.icon} label={b.label} onClick={() => choose(() => add(b.mode))} first={!w && !dictate && b.mode === "new"} />
            ))}
          </ul>
        </Sheet>
        {w && (
          <Sheet title={taskTitle} open={open === "task"} onClose={() => setOpen(undefined)} onCloseAutoFocus={done} className="px-4">
            <AddToBook shelf={shelf} today={today} autoFocus />
          </Sheet>
        )}
      </>
    );

  return (
    <div ref={setBox} className="fixed right-[max(2rem,env(safe-area-inset-right))] bottom-[max(2rem,env(safe-area-inset-bottom))] z-30">
      <Popover.Root open={open === "task"} onOpenChange={(o) => setOpen(o ? "task" : undefined)}>
        <DropdownMenu.Root modal={false} open={open === "menu"} onOpenChange={(o) => setOpen(o ? "menu" : undefined)}>
          <Popover.Anchor asChild>
            <DropdownMenu.Trigger asChild>
              <button ref={button} type="button" className="inline-flex h-14 items-center gap-2.5 rounded-2xl bg-accent-fill pr-5 pl-4 font-medium text-on-accent shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                <Plus className="size-5" aria-hidden />
                Add
              </button>
            </DropdownMenu.Trigger>
          </Popover.Anchor>
          <DropdownMenu.Portal container={box}>
            <DropdownMenu.Content side="top" align="end" sideOffset={14} collisionPadding={8} aria-label="Add" onCloseAutoFocus={done} className="z-40 grid justify-items-end gap-3 outline-none">
              {dictate && <Dial icon={<Mic className="size-5" aria-hidden />} label="Dictate" keys={{ shown: keyCaps(DICTATE_KEYS).join(" "), aria: ariaKeys(DICTATE_KEYS) }} onSelect={() => choose(dictate)} />}
              {w && <Dial icon={<ListTodo className="size-5" aria-hidden />} label={w.One} onSelect={() => choose(toTask)} />}
              <DropdownMenu.Group aria-label="Book" className="grid min-w-52 rounded-xl border border-rule bg-raised p-1 text-ink shadow-md">
                <DropdownMenu.Label aria-hidden className="px-2 pt-1 pb-0.5 text-xs text-muted">
                  Book
                </DropdownMenu.Label>
                {books.map((b) => (
                  <DropdownMenu.Item key={b.mode} className={ITEM} onSelect={() => choose(() => add(b.mode))}>
                    <span className="text-muted">{b.icon}</span>
                    {b.label}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Group>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {w && (
          <Popover.Portal container={box}>
            <TaskPopover title={taskTitle} onCloseAutoFocus={done}>
              <AddToBook shelf={shelf} today={today} autoFocus />
            </TaskPopover>
          </Popover.Portal>
        )}
      </Popover.Root>
    </div>
  );
}

/** A key binding ("Mod-Shift-d") as aria-keyshortcuts gives it ("Control+Shift+D"). */
const ariaKeys = (keys: string) =>
  keys
    .split("-")
    .map((k) => (k === "Mod" ? (/Mac/.test(navigator.platform) ? "Meta" : "Control") : k.length === 1 ? k.toUpperCase() : k))
    .join("+");

// One of the speed dial's choices: its name in a label, its icon in a rounded square beside it.
const DIAL = "group flex cursor-pointer items-center justify-end gap-3 rounded-2xl outline-none";
const LABEL = "inline-flex items-center gap-2 rounded-lg border border-rule bg-raised px-3 py-1.5 text-sm text-ink shadow-md group-data-[highlighted]:border-accent";
const ICON = "grid size-12 place-items-center rounded-2xl border border-rule bg-raised text-ink shadow-md group-data-[highlighted]:border-accent group-data-[highlighted]:bg-accent-soft";
const ITEM = "flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent-soft";

/** `keys` shown beside its name, and given to a screen reader as the item's shortcut. */
function Dial({ icon, label, keys, onSelect }: { icon: ReactNode; label: string; keys?: { shown: string; aria: string }; onSelect: () => void }) {
  return (
    <DropdownMenu.Item className={DIAL} onSelect={onSelect} aria-keyshortcuts={keys?.aria}>
      <span className={LABEL}>
        {label}
        {keys && (
          <kbd aria-hidden className="rounded border border-rule px-1 text-xs text-muted">
            {keys.shown}
          </kbd>
        )}
      </span>
      <span className={ICON}>{icon}</span>
    </DropdownMenu.Item>
  );
}

/** The add line over the button: the focus in its line as it opens. */
function TaskPopover({ title, onCloseAutoFocus, children }: { title: string; onCloseAutoFocus: (e: Event) => void; children: ReactNode }) {
  const id = useId();
  const content = useRef<HTMLDivElement>(null);
  return (
    <Popover.Content
      ref={content}
      side="top"
      align="end"
      sideOffset={14}
      collisionPadding={8}
      aria-labelledby={id}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        content.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      className="z-40 grid w-[min(30rem,calc(100vw-2rem))] gap-3 rounded-xl border border-rule bg-raised p-4 text-ink shadow-xl"
    >
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </Popover.Content>
  );
}

/** A sheet from the bottom, as a phone has them: closed by its grip, Escape, back or the shade. */
function Sheet({ title, open, onClose, onCloseAutoFocus, className, children }: { title: string; open: boolean; onClose: () => void; onCloseAutoFocus: (e: Event) => void; className?: string; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          ref={content}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            const marked = content.current?.querySelector<HTMLElement>("[data-autofocus]");
            if (!marked) return;
            e.preventDefault();
            marked.focus();
          }}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cn("fixed inset-x-0 bottom-0 z-50 grid max-h-[85dvh] gap-1 overflow-y-auto rounded-t-2xl border-t border-rule bg-raised px-2 pt-0 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-xl", className)}
        >
          <SheetHandle edge="bottom" onClose={onClose} />
          <Dialog.Title className="px-3 pb-1 font-semibold">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** One of the sheet's choices; the `first` takes the focus as it opens, rather than its grip. */
function SheetItem({ icon, label, onClick, first }: { icon: ReactNode; label: string; onClick: () => void; first?: boolean }) {
  return (
    <li>
      <button type="button" onClick={onClick} data-autofocus={first ? "" : undefined} className="flex h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base hover:bg-panel focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
        <span className="text-muted">{icon}</span>
        {label}
      </button>
    </li>
  );
}
