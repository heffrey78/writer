import { itemId, type EntryFieldDef, type ItemProp, type ListItem } from "@writer/core";
import { ChevronDown, ChevronUp, GripVertical, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "../ui/cn.ts";
import { Picker, type PickerItem } from "../ui/picker.tsx";
import { listRow, moved, withDetail, type ListRow } from "./list-items.ts";

/*
 * A list field's values edited on the entry's page (D28, #391): one row each, in the author's order,
 * moved by its buttons, Alt+Up and Alt+Down, or by dragging; taken off by its Remove. An entries
 * field's rows carry their details (a member's role), set on the row. Values are added below: entries
 * from a picker, a choice's options by ticking them, text, numbers and times typed. Each add, removal
 * and move is said aloud. Nothing is written until the field is saved.
 */

interface Props {
  field: EntryFieldDef;
  label: string;
  rows: ListRow[];
  setRows: (rows: ListRow[]) => void;
  /** An item's name as read: an entry's, or the value itself. */
  nameOf: (item: ListItem) => string;
  /** For entries: those it may name, and New … for one not yet made. */
  entries?: { items: PickerItem[]; create?: { noun: string; create: (name: string) => string | undefined } };
  /** What the Add control is called, where the field's label doesn't say it: "Add a faction". */
  addLabel?: string;
  /** Whether its order is the author's to set. Not for links edited from their other end (#392): each is in its own entry's list. */
  ordered?: boolean;
  /** Said beside an item's name: what adding it would replace. */
  noteOf?: (item: ListItem) => string | undefined;
  /** Enter in an empty Add box: the field is saved. */
  onDone: () => void;
}

const icon = "rounded p-1 text-muted hover:bg-paper hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent";
const input = "h-8 w-full min-w-0 rounded-md border border-rule bg-raised px-2 text-sm font-normal aria-invalid:border-danger";

export function ListEditor({ field: f, label, rows, setRows, nameOf, entries, addLabel, ordered = true, noteOf, onDone }: Props) {
  const id = useId();
  const [said, setSaid] = useState("");
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const [dragging, setDragging] = useState<number>();
  const list = useRef<HTMLUListElement>(null);
  const adder = useRef<HTMLDivElement>(null);
  // Where focus goes once the rows are drawn again: a moved row's button, or after a removal the next
  // row's, or the Add control. A moved or removed element loses focus, and the frame would take that
  // for leaving the field and save it.
  const focusNext = useRef<{ key: number; part: string } | "add" | undefined>(undefined);
  useLayoutEffect(() => {
    const to = focusNext.current;
    if (!to) return;
    focusNext.current = undefined;
    const el = to === "add" ? adder.current?.querySelector<HTMLElement>("input, button") : list.current?.querySelector<HTMLElement>(`[data-row="${to.key}"] [data-part="${to.part}"]`);
    (el ?? adder.current?.querySelector<HTMLElement>("input, button"))?.focus();
  });

  const item = f.holds === "choice" ? "choice" : f.holds === "number" ? "number" : f.holds === "time" ? "time" : "value";
  const add = (v: ListItem) => {
    setRows([...rows, listRow(v)]);
    setSaid(`${nameOf(v)} added.`);
  };
  const remove = (i: number) => {
    const row = rows[i]!;
    const after = rows[i + 1] ?? rows[i - 1];
    focusNext.current = after ? { key: after.key, part: "remove" } : "add";
    setRows(rows.filter((_, j) => j !== i));
    setSaid(`${nameOf(row.item)} taken off.`);
  };
  const move = (i: number, by: number, part = by < 0 ? "up" : "down") => {
    const out = moved(rows, i, by);
    if (!out) return;
    const row = rows[i]!;
    // At the top or the bottom, the button that can't move it further gives focus to its other.
    const to = i + by;
    focusNext.current = { key: row.key, part: (part === "up" && to === 0) || (part === "down" && to === rows.length - 1) ? (part === "up" ? "down" : "up") : part };
    setRows(out);
    setSaid(`${nameOf(row.item)} moved to ${to + 1} of ${rows.length}.`);
  };
  const setDetail = (i: number, p: ItemProp, v: string | number | undefined) => setRows(rows.map((r, j) => (j === i ? { ...r, item: withDetail(r.item, p.key, v) } : r)));
  const values = rows.map((r) => itemId(r.item) ?? String(r.item));

  const typedValue = (): ListItem | Error | undefined => {
    const t = typed.trim();
    if (!t) return undefined;
    if (f.holds !== "number") return t;
    const n = Number(t.replace(",", "."));
    return Number.isFinite(n) ? n : new Error(`${label} holds numbers.`);
  };
  const addTyped = () => {
    const v = typedValue();
    if (v instanceof Error) return setProblem(v.message);
    if (v === undefined) return;
    add(v);
    setTyped("");
    setProblem(undefined);
  };

  let adding: ReactNode;
  if (f.holds === "entries" && entries) {
    adding = (
      <Picker
        label={addLabel ?? `Add to ${label.toLowerCase()}`}
        items={entries.items}
        value={undefined}
        chosen={values}
        onChange={(v) => {
          if (!v) return;
          const at = values.indexOf(v);
          if (at >= 0) remove(at);
          else add(v);
        }}
        placeholder="Choose…"
        {...(entries.create ? { create: entries.create } : {})}
      />
    );
  } else if (f.holds === "choice") {
    // Its options, ticked in the order they're picked; one written by hand that isn't among them stays ticked until unticked.
    const options = [...(f.options ?? []), ...values.filter((v) => !(f.options ?? []).includes(v))];
    adding = (
      <fieldset className="grid gap-1">
        <legend className="text-xs font-medium">Pick several</legend>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {options.map((o) => (
            <label key={o} className="flex min-h-8 items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={values.includes(o)}
                onChange={(e) => {
                  if (e.target.checked) add(o);
                  else {
                    const at = values.indexOf(o);
                    // Unticked, the box stays where it is: focus with it, not on a row.
                    if (at >= 0) {
                      setRows(rows.filter((_, j) => j !== at));
                      setSaid(`${o} taken off.`);
                    }
                  }
                }}
              />
              {o}
            </label>
          ))}
        </div>
      </fieldset>
    );
  } else {
    adding = (
      <div className="grid gap-1">
        <label htmlFor={`${id}-add`} className="text-xs font-medium">
          Add a {item}
        </label>
        <div className="flex gap-1.5">
          <input
            id={`${id}-add`}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setProblem(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (typed.trim()) addTyped();
              else onDone();
            }}
            inputMode={f.holds === "number" ? "decimal" : undefined}
            placeholder={f.holds === "time" ? "As the book's calendar writes it" : undefined}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${id}-problem` : undefined}
            className={input}
          />
          <button type="button" onClick={addTyped} className="h-8 shrink-0 rounded-md border border-rule bg-raised px-2.5 text-sm hover:bg-paper">
            Add
          </button>
        </div>
        {problem && (
          <p id={`${id}-problem`} className="text-xs text-danger">
            {problem}
          </p>
        )}
      </div>
    );
  }

  const props = f.holds === "entries" ? (f.item ?? []) : [];
  const detail = (p: ItemProp, i: number, name: string, it: ListItem) => {
    const v = it !== null && typeof it === "object" ? (it as Record<string, unknown>)[p.key] : undefined;
    const label = `${p.label} of “${name}”`;
    if (p.kind === "choice" || p.kind === "scale") {
      const options: [string, string][] = p.kind === "choice" ? p.values.map((x) => [x, x]) : Object.entries(p.options);
      const none = p.kind === "choice" && p.default ? `— (${p.default})` : "—";
      return (
        <select key={p.key} data-part={`detail:${p.key}`} aria-label={label} value={v === undefined ? "" : String(v)} onChange={(e) => setDetail(i, p, e.target.value === "" ? undefined : p.kind === "scale" ? Number(e.target.value) : e.target.value)} className="h-8 min-w-0 rounded-md border border-rule bg-raised px-1.5 text-sm">
          <option value="">{none}</option>
          {options.map(([x, l]) => (
            <option key={x} value={x}>
              {l}
            </option>
          ))}
          {/* A value written by hand that isn't one of them, kept until changed. */}
          {v !== undefined && !options.some(([x]) => x === String(v)) && <option value={String(v)}>{String(v)}</option>}
        </select>
      );
    }
    return (
      <input
        key={p.key}
        data-part={`detail:${p.key}`}
        aria-label={label}
        value={typeof v === "string" || typeof v === "number" ? String(v) : ""}
        onChange={(e) => setDetail(i, p, e.target.value)}
        placeholder={p.label}
        className="h-8 w-28 min-w-0 rounded-md border border-rule bg-raised px-2 text-sm"
      />
    );
  };

  return (
    <div className="grid gap-2">
      {rows.length > 0 ? (
        <ul ref={list} aria-label={label} className="grid gap-1">
          {rows.map((r, i) => {
            const name = nameOf(r.item);
            const note = noteOf?.(r.item);
            const key = (e: KeyboardEvent) => {
              // Alt+Up and Alt+Down move the row, wherever in it the focus is.
              if (!ordered || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
              e.preventDefault();
              const part = (e.target as HTMLElement).closest<HTMLElement>("[data-part]")?.dataset.part;
              const by = e.key === "ArrowUp" ? -1 : 1;
              const out = moved(rows, i, by);
              if (!out) return;
              focusNext.current = part ? { key: r.key, part } : undefined;
              setRows(out);
              setSaid(`${name} moved to ${i + by + 1} of ${rows.length}.`);
            };
            return (
              <li
                key={r.key}
                data-row={r.key}
                // Pressed to drag it, the row takes focus: focus that left the field would save and close it.
                tabIndex={-1}
                draggable={ordered}
                onDragStart={(e) => {
                  setDragging(r.key);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => dragging !== undefined && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = rows.findIndex((x) => x.key === dragging);
                  setDragging(undefined);
                  if (from < 0 || from === i) return;
                  move(from, i - from, "remove");
                }}
                onDragEnd={() => setDragging(undefined)}
                onKeyDown={key}
                className={cn("flex flex-wrap items-center gap-1.5 rounded-md border border-rule bg-raised py-1 pr-1 pl-1.5 outline-none", dragging === r.key && "opacity-50")}
              >
                {ordered && <GripVertical className="size-4 shrink-0 cursor-grab text-muted" aria-hidden />}
                <span className="min-w-0 flex-1 text-sm break-words">
                  {name}
                  {note && <span className="text-[13px] text-muted"> · {note}</span>}
                </span>
                {props.map((p) => detail(p, i, name, r.item))}
                <span className="flex shrink-0 items-center">
                  {ordered && (
                    <>
                      <button type="button" data-part="up" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move “${name}” up`} title="Move up (Alt+Up)" className={icon}>
                        <ChevronUp className="size-4" aria-hidden />
                      </button>
                      <button type="button" data-part="down" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move “${name}” down`} title="Move down (Alt+Down)" className={icon}>
                        <ChevronDown className="size-4" aria-hidden />
                      </button>
                    </>
                  )}
                  <button type="button" data-part="remove" onClick={() => remove(i)} aria-label={`Remove “${name}”`} className={icon}>
                    <X className="size-4" aria-hidden />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[13px] text-muted">None yet.</p>
      )}
      <div ref={adder} data-list-add="">{adding}</div>
      <p role="status" aria-live="polite" className="sr-only">
        {said}
      </p>
    </div>
  );
}
