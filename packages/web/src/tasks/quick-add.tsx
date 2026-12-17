import { dayNumber, dayOf, dayWord, isDay, type Day, type Word } from "@writer/core";
import { Plus, X } from "lucide-react";
import { useId, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { dayWords } from "./lists.ts";
import { useTaskSaid } from "./use-tasks.ts";

/** What a quick add writes: a title, and a due day if it has one. The rest is on the task's page. */
export type QuickFields = { title: string; due?: Day };

const CHIP = "inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-sm whitespace-nowrap focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none max-md:h-11 max-md:px-4";
/** A press on a chip or Add leaves the focus in the line, so a phone's keyboard stays up between to-dos. */
const keepFocus = (e: ReactMouseEvent) => e.preventDefault();

const chip = (pressed: boolean) => cn(CHIP, "cursor-pointer", pressed ? "border-accent bg-accent-soft text-accent" : "border-rule bg-raised text-ink hover:bg-panel");

/**
 * The add line (#367, #368): type a title and press Enter, and it's added; the line is emptied and
 * keeps the focus for the next, as the outline adds in place. A due day comes from a chip (Today,
 * Tomorrow, Pick a day…) or from a day word at the end of the title (core's `dayWord`), shown as a
 * chip before it's added. Backspace in an empty line takes a chosen day off; the chip's × keeps a
 * day word in the title. Each add is said in the tasks' live region.
 *
 * The line empties at once, so the next can be typed while the last is written; a title the engine
 * couldn't write comes back, if the line is still empty, so no words are lost.
 */
export function QuickAdd({
  noun,
  today,
  add,
  onAdded,
  onEscape,
  autoFocus,
  label,
  addedTo,
  className,
  children,
}: {
  /** The kind's word for a task ("to-do"). */
  noun: Word;
  today: Day;
  /** Write it: true once written, else false after saying why. */
  add: (fields: QuickFields) => Promise<boolean>;
  /** After each add is written (the palette's field closes). */
  onAdded?: () => void;
  /** Escape leaves the line: where to. Left out, Escape is the dialog's around it. */
  onEscape?: () => void;
  /** The dialog it's in puts the focus in it as it opens. */
  autoFocus?: boolean;
  /** What the line is called: "Add a to-do" unless said ("Add a to-do to A Year at the Estuary"). */
  label?: string;
  /** The book it's added to, said with it where that's not the open one: the shelf's. */
  addedTo?: string;
  className?: string;
  /** Beside the chips: the shelf's choice of book. */
  children?: ReactNode;
}) {
  const say = useTaskSaid((s) => s.say);
  const [text, setText] = useState("");
  // A day chosen from a chip; when there's one, the title is taken as it's typed.
  const [chosen, setChosen] = useState<Day>();
  // The text a day word was kept in the title for (the chip's ×), until it changes.
  const [kept, setKept] = useState<string>();
  const [picking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const ids = { hint: useId(), due: useId() };

  const trimmed = text.trim();
  const read = chosen !== undefined || kept === text ? { title: trimmed } : dayWord(trimmed, today);
  const due = chosen ?? read.due;
  const tomorrow = dayOf(dayNumber(today) + 1);

  const submit = () => {
    const title = read.title.trim();
    if (!title) return;
    const fields: QuickFields = { title, ...(due ? { due } : {}) };
    const typed = text;
    const day = chosen;
    setText("");
    setChosen(undefined);
    setKept(undefined);
    setPicking(false);
    queue.current = queue.current.then(async () => {
      if (await add(fields)) {
        say(`Added “${title}”${addedTo ? ` to ${addedTo}` : ""}${due ? `, due ${dayWords(due, today)}` : ""}.`);
        onAdded?.();
      } else if (input.current?.value === "") {
        setText(typed);
        setChosen(day);
      }
    });
  };

  const choose = (day: Day | undefined) => {
    setChosen(day);
    input.current?.focus();
  };

  return (
    <form
      className={cn("grid gap-2", className)}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-rule bg-raised pr-1.5 pl-3 focus-within:border-accent">
        <Plus className="size-4 shrink-0 text-muted" aria-hidden />
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && onEscape) {
              e.preventDefault();
              onEscape();
            } else if (e.key === "Backspace" && text === "" && chosen !== undefined) {
              e.preventDefault();
              setChosen(undefined);
            }
          }}
          aria-label={label ?? `Add ${noun.a}`}
          aria-describedby={due ? `${ids.due} ${ids.hint}` : ids.hint}
          placeholder={`Add ${noun.a}`}
          enterKeyHint="enter"
          autoComplete="off"
          data-autofocus={autoFocus ? "" : undefined}
          className="h-11 min-w-0 flex-1 bg-transparent text-ink placeholder:text-muted focus:outline-none"
        />
        {due && (
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-accent-soft py-0.5 pr-0.5 pl-2.5 text-sm text-accent">
            <span id={ids.due}>Due {dayWords(due, today)}</span>
            <button
              type="button"
              onMouseDown={keepFocus}
              onClick={() => {
                if (chosen !== undefined) setChosen(undefined);
                else setKept(text);
                input.current?.focus();
              }}
              aria-label={chosen !== undefined || !read.word ? "Take the due day off" : `Keep “${read.word}” in the title`}
              className="grid size-6 cursor-pointer place-items-center rounded-full hover:bg-panel focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none max-md:size-9"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        )}
        <Button type="submit" size="sm" variant="ghost" onMouseDown={keepFocus} disabled={!read.title.trim()} className="max-md:h-11">
          Add
        </Button>
      </div>
      <p id={ids.hint} className="sr-only">
        Enter adds it. A day at the end, such as tomorrow or Friday, is its due day.
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <div role="group" aria-label="Due" className="flex flex-wrap items-center gap-1.5">
          <button type="button" onMouseDown={keepFocus} aria-pressed={chosen === today} onClick={() => choose(chosen === today ? undefined : today)} className={chip(chosen === today)}>
            Today
          </button>
          <button type="button" onMouseDown={keepFocus} aria-pressed={chosen === tomorrow} onClick={() => choose(chosen === tomorrow ? undefined : tomorrow)} className={chip(chosen === tomorrow)}>
            Tomorrow
          </button>
          {picking ? (
            <input
              type="date"
              aria-label="Due day"
              autoFocus
              value={chosen ?? ""}
              onChange={(e) => setChosen(isDay(e.target.value) ? e.target.value : undefined)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setPicking(false);
                  input.current?.focus();
                }
              }}
              onBlur={() => setPicking(false)}
              className={cn(CHIP, "border-accent bg-raised text-ink")}
            />
          ) : (
            <button type="button" aria-pressed={chosen !== undefined && chosen !== today && chosen !== tomorrow} onClick={() => setPicking(true)} className={chip(chosen !== undefined && chosen !== today && chosen !== tomorrow)}>
              Pick a day…
            </button>
          )}
        </div>
        {children}
      </div>
    </form>
  );
}
