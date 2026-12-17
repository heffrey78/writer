import { Dialog } from "radix-ui";
import { useRef, type ReactNode } from "react";
import { cn } from "./cn.ts";
import { returnFocus, type FocusMark } from "./focus.ts";

/**
 * A modal dialog with a title, closed by Escape, the overlay or `onClose`. It opens with the focus on
 * what's marked `data-autofocus`, if anything is; focus returns to where it was, or, when that's gone (the palette that opened it, an entry merged away), to `focusAfter`'s.
 * `returnTo`, marked as it opened, returns the focus there with its caret: a field opened from the
 * palette over the text (Quick add a to-do…) puts the writer back where they were typing.
 */
export function Modal({
  title,
  onClose,
  children,
  className,
  focusAfter,
  returnTo,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  focusAfter?: () => HTMLElement | null | undefined;
  returnTo?: FocusMark;
}) {
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          ref={content}
          aria-describedby={undefined}
          // What's marked to take the focus takes it once the dialog traps it: over another dialog (a note's
          // page in its modal, #200), React's autoFocus comes first and the dialog underneath takes it back.
          onOpenAutoFocus={(e) => {
            const marked = content.current?.querySelector<HTMLElement>("[data-autofocus]");
            if (!marked) return;
            e.preventDefault();
            marked.focus();
          }}
          // Back to what opened it; or, where that's gone (the palette) and the focus is left on the page, to focusAfter's.
          onCloseAutoFocus={(e) => {
            if (returnTo) {
              e.preventDefault();
              setTimeout(() => returnFocus(returnTo, () => focusAfter?.() ?? document.getElementById("main")));
              return;
            }
            setTimeout(() => {
              if (!document.activeElement || document.activeElement === document.body) (focusAfter?.() ?? document.getElementById("main"))?.focus();
            });
          }}
          className={cn(
            "fixed top-1/2 left-1/2 z-50 grid max-h-[85vh] w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border border-rule bg-raised p-5 text-ink shadow-xl",
            className,
          )}
        >
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
