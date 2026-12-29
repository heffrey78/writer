import type { Editor } from "@tiptap/core";
import { applyFormat, formatsAt, type Format, type Formats } from "@writer/editor";
import { ALargeSmall, Bold, Heading, Italic, List, ListChecks, ListOrdered, TextQuote, X, type LucideIcon } from "lucide-react";
import { useRef, useState, type ComponentProps, type KeyboardEvent, type MouseEvent } from "react";
import { create } from "zustand";
import { useCommands } from "../commands.ts";
import { cn } from "../ui/cn.ts";
import { useEditorChanges } from "./writing-bar.tsx";

/*
 * The formatting bar (#274): headings, bold, italic, the three lists and quote, by a press, for
 * writing without shortcuts or Markdown (on a phone, mostly). Hidden until asked for, from the
 * palette, the Aa beside the words on a wide screen, or the Aa on the bar above a phone's keyboard;
 * each device remembers whether it's shown. It's one stop for Tab, its buttons by the arrow keys, as
 * a toolbar is; each says whether what's under the caret is so (aria-pressed), and a press says what
 * it did.
 */

const KEY = "ghw:formattingBar";

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === "shown";
  } catch {
    return false;
  }
}

export const useFormattingBar = create<{ shown: boolean; set: (shown: boolean) => void; toggle: () => void }>((set, get) => ({
  shown: stored(),
  set: (shown) => {
    set({ shown });
    try {
      if (shown) localStorage.setItem(KEY, "shown");
      else localStorage.removeItem(KEY);
    } catch {
      // Not remembered where storage is blocked.
    }
  },
  toggle: () => get().set(!get().shown),
}));

/** Show or hide the bar from the palette, while there's text to format. */
export function useFormattingCommand(): void {
  useCommands(
    () => [
      {
        id: "writing.formattingBar",
        title: "Formatting bar",
        group: "Writing",
        keywords: ["format", "toolbar", "bold", "italic", "heading", "list", "checklist", "quote", "show", "hide"],
        isActive: () => useFormattingBar.getState().shown,
        run: () => useFormattingBar.getState().toggle(),
      },
    ],
    [],
  );
}

interface Button {
  format: Format;
  label: string;
  icon: LucideIcon;
  on: (f: Formats) => boolean;
}

const BUTTONS: Button[] = [
  { format: "heading", label: "Heading", icon: Heading, on: (f) => f.heading > 0 },
  { format: "bold", label: "Bold", icon: Bold, on: (f) => f.bold },
  { format: "italic", label: "Italic", icon: Italic, on: (f) => f.italic },
  { format: "bullet", label: "Bulleted list", icon: List, on: (f) => f.bullet },
  { format: "numbered", label: "Numbered list", icon: ListOrdered, on: (f) => f.numbered },
  { format: "checklist", label: "Checklist", icon: ListChecks, on: (f) => f.checklist },
  { format: "quote", label: "Quote", icon: TextQuote, on: (f) => f.quote },
];

/** What a press did, said: "Bold", "Not bold", "Heading 2", "Text". */
export function saidAfter(format: Format, f: Formats): string {
  if (format === "heading") return f.heading ? `Heading ${f.heading}` : "Text, not a heading";
  const button = BUTTONS.find((b) => b.format === format)!;
  return button.on(f) ? button.label : `Not ${button.label.toLowerCase()}`;
}

// A press with the mouse or a finger leaves the focus, and a phone's keyboard, with the text.
const keepFocus = (e: MouseEvent) => e.preventDefault();

/**
 * The bar, for `editor` (the text last written in). `phone`: on the bar above the keyboard, a
 * finger's size; elsewhere smaller, with a button to hide it. `always`: on a page that always shows it
 * (a to-do's, #477), with nothing to hide it.
 */
export function FormattingBar({ editor, phone = false, always = false, className }: { editor: Editor | undefined; phone?: boolean; always?: boolean; className?: string }) {
  useEditorChanges(editor);
  const live = editor && !editor.isDestroyed && editor.isEditable ? editor : undefined;
  const formats = live ? formatsAt(live.state) : undefined;
  const [said, setSaid] = useState("");
  const [current, setCurrent] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const press = (format: Format) => {
    if (!live) return;
    applyFormat(live, format);
    setSaid(saidAfter(format, formatsAt(live.state)));
  };
  // A toolbar's arrows: Left and Right step, Home and End to the ends; Tab leaves.
  const onKeyDown = (e: KeyboardEvent) => {
    const buttons = [...(bar.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + buttons.length) % buttons.length;
    setCurrent(next);
    buttons[next]?.focus();
  };
  const size = phone ? "h-12 w-12 min-w-11" : "h-8 w-8";
  return (
    <div ref={bar} role="toolbar" aria-label="Formatting" onKeyDown={onKeyDown} className={cn("flex w-full items-center", phone ? "gap-0.5" : "gap-0.5", className)}>
      {BUTTONS.map((b, i) => {
        const on = !!formats && b.on(formats);
        const level = b.format === "heading" && formats?.heading ? formats.heading : undefined;
        return (
          <button
            key={b.format}
            type="button"
            aria-label={b.label}
            aria-pressed={on}
            // The heading's level, and that a press steps to the next.
            aria-description={b.format === "heading" ? (level ? `Heading ${level}; press for ${level === 3 ? "text" : `heading ${level + 1}`}` : "Press for heading 1") : undefined}
            title={b.label}
            tabIndex={i === current ? 0 : -1}
            disabled={!live}
            onMouseDown={keepFocus}
            onFocus={() => setCurrent(i)}
            onClick={() => press(b.format)}
            className={cn("relative inline-flex shrink items-center justify-center rounded-md text-ink hover:bg-panel disabled:opacity-40", size, on && "bg-accent-soft text-accent")}
          >
            <b.icon className={phone ? "size-5" : "size-4"} aria-hidden />
            {level && (
              <span aria-hidden className="absolute right-0.5 bottom-0 text-[10px] leading-none font-semibold">
                {level}
              </span>
            )}
          </button>
        );
      })}
      {!phone && !always && (
        <button
          type="button"
          aria-label="Hide the formatting bar"
          title="Hide the formatting bar"
          tabIndex={current === BUTTONS.length ? 0 : -1}
          onFocus={() => setCurrent(BUTTONS.length)}
          onClick={() => useFormattingBar.getState().set(false)}
          className={cn("ml-auto inline-flex items-center justify-center rounded-md text-muted hover:bg-panel hover:text-ink", size)}
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
      <span className="sr-only" role="status">
        {said}
      </span>
    </div>
  );
}

/**
 * Aa: shows or hides the bar. `bar`: on the bar above a phone's keyboard, a finger's size and
 * keeping the focus with the text; elsewhere, a quiet button among the words' counts.
 */
export function FormattingToggle({ bar = false, icon = false, ...rest }: { bar?: boolean; /** The icon alone, at the desktop's size (a note's bar, #359): its name shows in a tip. */ icon?: boolean } & ComponentProps<"button">) {
  const { shown, toggle } = useFormattingBar();
  return (
    <button
      {...rest}
      type="button"
      aria-label="Formatting bar"
      aria-pressed={shown}
      title={icon ? undefined : shown ? "Hide the formatting bar" : "Show the formatting bar"}
      onMouseDown={bar ? keepFocus : undefined}
      onClick={toggle}
      className={cn(
        "inline-flex items-center justify-center rounded-md hover:bg-panel",
        bar ? "h-12 w-12 min-w-11 shrink text-ink" : icon ? "size-9 text-ink" : "gap-1 px-1.5 py-0.5 hover:text-ink",
        shown && "bg-accent-soft text-accent",
      )}
    >
      <ALargeSmall className={bar ? "size-5" : "size-4"} aria-hidden />
      {!bar && !icon && "Formatting"}
    </button>
  );
}
