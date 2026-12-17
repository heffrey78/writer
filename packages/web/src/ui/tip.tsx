import type { ReactElement } from "react";

/**
 * A button's name shown under it, on hover and on keyboard focus (#359): an icon alone says what it
 * does to a screen reader through its own name, and to a sighted writer through this. The tip is
 * only drawn (hidden from the reader, so the name isn't read twice), and it's no layer of its own:
 * Escape still reaches the dialog or popover it's in. On a phone there's no hover, and the child is
 * given back as it is.
 */
export function Tip({ label, children, off = false }: { label: string; children: ReactElement; off?: boolean }) {
  if (off) return children;
  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span
        aria-hidden
        className="pointer-events-none invisible absolute top-full left-1/2 z-[70] mt-1 -translate-x-1/2 rounded-md bg-ink px-2 py-1 text-xs whitespace-nowrap text-paper opacity-0 shadow-md transition-opacity delay-300 group-hover/tip:visible group-hover/tip:opacity-100 group-has-[:focus-visible]/tip:visible group-has-[:focus-visible]/tip:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
