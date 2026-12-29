import { canNest, CARD_FIELDS, fieldGroups, fieldLabel, fieldsOfType, LISTABLE, sharedFields, typePlural, vocabulary, type Book, type EntryFieldDef, type FieldHolds, type ItemProp } from "@writer/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { create } from "zustand";
import { api, keys } from "../api.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Modal } from "../ui/dialog.tsx";
import { declared, DETAIL_KINDS, detailRow, detailsProblem, keyOf, narrowed, row, type DetailRow, type Row } from "./field-rows.ts";

/*
 * A type's fields for this book (#138, #164): added, renamed, moved (by keyboard or by dragging),
 * changed in what they hold and removed, saved together as the type's list in book.yaml. A field
 * renamed can take its values with it in every entry of the type. "Use the fields these entries
 * already have" offers the keys two or more of them share. Removing a field never removes a value:
 * the entries keep it, shown under Other. A field can hold several values, an entries field's items carry
 * details, and a link be called something from its other end (D28, #390); taking a field back to one value
 * asks first where entries hold several, and leaves their values as written.
 */

/** Which type's fields are being changed: opened from the index, a type's heading or the palette. */
export const useFieldsDialog = create<{ type: string | undefined; open: (type: string) => void; close: () => void }>((set) => ({
  type: undefined,
  open: (type) => set({ type }),
  close: () => set({ type: undefined }),
}));

/** A type's entries in running text: "characters", but "NPCs" as written. */
export const pluralInText = (type: { label: string; plural?: string }) => {
  const p = typePlural(type);
  return /^[A-Z]{2}/.test(p) ? p : p.toLowerCase();
};

/** The dialog's title, and what opens it: "Fields of characters". */
export const fieldsTitle = (type: { label: string; plural?: string }) => `Fields of ${pluralInText(type)}`;

/** What a field may hold, in words. */
const holdsWords = (piece: string): Record<FieldHolds, string> => ({
  text: "Text",
  "long-text": "Long text",
  number: "A number",
  "yes-no": "Yes or no",
  choice: "One of a list",
  entry: "An entry",
  entries: "Entries",
  time: "A time",
  piece: piece.charAt(0).toUpperCase() + piece.slice(1),
});

/** The rows in the order they're shown: those under no heading, then each heading's (D22). */
const grouped = (rows: Row[]): Row[] => fieldGroups(rows).flatMap((g) => g.fields);
const headingOf = (r: Row) => r.heading?.trim() || undefined;

/**
 * A field moved up or down among the fields under its heading; at its group's edge, its whole group
 * past the next (never above the fields under no heading, which come first). Undefined where it can't.
 */
function moveField(rows: Row[], id: number, by: -1 | 1): { rows: Row[]; said: string } | undefined {
  const groups = fieldGroups(rows);
  const gi = groups.findIndex((g) => g.fields.some((r) => r.id === id));
  const g = groups[gi];
  if (!g) return undefined;
  const fi = g.fields.findIndex((r) => r.id === id);
  const to = fi + by;
  if (to >= 0 && to < g.fields.length) {
    const fields = [...g.fields];
    fields.splice(to, 0, ...fields.splice(fi, 1));
    const moved = groups.flatMap((x) => (x === g ? fields : x.fields));
    return { rows: moved, said: `${g.fields[fi]!.label} moved to ${to + 1} of ${g.fields.length}${g.heading ? ` under ${g.heading}` : ""}.` };
  }
  const other = groups[gi + by];
  if (!g.heading || !other?.heading) return undefined;
  const order = [...groups];
  order.splice(gi + by, 0, ...order.splice(gi, 1));
  return { rows: order.flatMap((x) => x.fields), said: `${g.heading} moved ${by < 0 ? "before" : "after"} ${other.heading}.` };
}

/** The dialog for whichever type useFieldsDialog names. */
export function FieldsDialog({ novelId, novel }: { novelId: string; novel: Book }) {
  const { type: key, close } = useFieldsDialog();
  useEffect(() => () => close(), [novelId, close]);
  const type = novel.entityTypes.find((t) => t.key === key);
  if (!type) return null;
  const title = fieldsTitle(type);
  return (
    <Modal title={title} onClose={close} className="w-[min(44rem,calc(100vw-2rem))]">
      <Editing key={type.key} novelId={novelId} novel={novel} type={type} close={close} />
    </Modal>
  );
}

function Editing({ novelId, novel, type, close }: { novelId: string; novel: Book; type: Book["entityTypes"][number]; close: () => void }) {
  const queryClient = useQueryClient();
  const w = vocabulary(novel.kind);
  const HOLDS_WORDS = holdsWords(w.piece.a);
  const plural = pluralInText(type);
  const [events, setEvents] = useState(type.is === "happening");
  const [rows, setRows] = useState<Row[]>(() => grouped(fieldsOfType(novel, type.key).map((f) => row(f, f.key))));
  const focusDetail = useRef<number | undefined>(undefined);
  const [said, setSaid] = useState("");
  const [renaming, setRenaming] = useState<Record<string, boolean>>({});
  const [dragging, setDragging] = useState<number>();
  const list = useRef<HTMLOListElement>(null);
  const focusLabel = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (focusLabel.current === undefined) return;
    list.current?.querySelector<HTMLInputElement>(`[data-row="${focusLabel.current}"] input`)?.focus();
    focusLabel.current = undefined;
  });
  useEffect(() => {
    if (focusDetail.current === undefined) return;
    list.current?.querySelector<HTMLInputElement>(`[data-detail="${focusDetail.current}"] input`)?.focus();
    focusDetail.current = undefined;
  });

  const entries = novel.entities.filter((e) => e.type === type.key);
  const before = fieldsOfType(novel, type.key);
  // Fields taken back to one value where entries hold several: asked about before saving (D28).
  const narrowing = narrowed(before, rows, entries);
  const [asked, setAsked] = useState(false);
  const setDetail = (id: number, d: number, changes: Partial<DetailRow>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, details: r.details.map((x) => (x.id === d ? { ...x, ...changes } : x)) } : r)));
  const moveDetail = (r: Row, d: DetailRow, by: -1 | 1) => {
    const i = r.details.indexOf(d);
    const to = i + by;
    if (to < 0 || to >= r.details.length) return;
    const details = [...r.details];
    details.splice(to, 0, ...details.splice(i, 1));
    set(r.id, { details });
    setSaid(`${d.label || "The detail"} moved to ${to + 1} of ${details.length}.`);
  };
  const suggestions = sharedFields(novel, type.key, rows.map((r) => r.key));
  const set = (id: number, changes: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...changes } : r)));
  const move = (id: number, by: -1 | 1) => {
    const moved = moveField(rows, id, by);
    if (!moved) return;
    setRows(moved.rows);
    setSaid(moved.said);
  };
  /** Dropped on another field: put there, under that field's heading. */
  const drop = (id: number, on: Row) => {
    const dragged = rows.find((r) => r.id === id);
    if (!dragged) return;
    const rest = rows.filter((r) => r.id !== id);
    rest.splice(rows.indexOf(on) > rows.indexOf(dragged) ? rest.indexOf(on) + 1 : rest.indexOf(on), 0, { ...dragged, heading: on.heading });
    setRows(grouped(rest));
    setSaid(`${dragged.label} moved${headingOf(on) ? ` under ${headingOf(on)}` : ""}.`);
  };
  const noun = type.label.toLowerCase();
  /** One field says what each entry is within, the same all through the book (D30): ticked on one, it's off any other, and off changing. */
  const nest = (r: Row, on: boolean) => {
    const other = on ? rows.find((x) => x.nests && x.id !== r.id) : undefined;
    setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, nests: on, ...(on ? { changes: false } : {}) } : on ? { ...x, nests: false } : x)));
    const also = [other && `${other.label} no longer does`, on && r.changes && `it can't change from one ${w.piece.one} to another`].filter(Boolean).join(", and ");
    setSaid(on ? `${r.label} says what each ${noun} is within${also ? `: ${also}` : ""}.` : `${r.label} no longer says what each ${noun} is within.`);
  };
  const headings = [...new Set(rows.flatMap((r) => headingOf(r) ?? []))];
  const add = (f: EntryFieldDef = { key: "", holds: "text" }) => {
    const r = { ...row(f), ...(f.key ? { label: fieldLabel(f), keyFromLabel: false } : {}) };
    setRows((rs) => [...rs, r]);
    focusLabel.current = r.id;
    setSaid(f.key ? `Added ${r.label}.` : "Added a field.");
  };

  // A field whose key changed, with values under its old key in entries of the type: offered to rename there.
  const renamed = rows.filter((r) => r.was && r.was !== r.key && entries.some((e) => e.fields[r.was!] !== undefined));
  const problem = (() => {
    const seen = new Set<string>();
    for (const r of rows) {
      if (!r.key) return `${r.label || "A field"} needs a key: lowercase letters, digits and _.`;
      if (!/^[a-z][a-z0-9_]*$/.test(r.key)) return `“${r.key}” can't be a key: lowercase letters, digits and _, starting with a letter.`;
      if (seen.has(r.key)) return `Two fields have the key “${r.key}”.`;
      seen.add(r.key);
      if (r.holds === "choice" && !r.optionsText.split(",").some((o) => o.trim())) return `${r.label || r.key} is one of a list: give its options, separated by commas.`;
      const details = detailsProblem(r);
      if (details) return details;
    }
    const onCard = rows.filter((r) => r.card);
    if (onCard.length > CARD_FIELDS) return `A card shows ${CARD_FIELDS} fields at most, and ${onCard.length} are ticked to show on it: untick ${onCard.length - CARD_FIELDS === 1 ? "one" : onCard.length - CARD_FIELDS}.`;
    return undefined;
  })();

  const save = useMutation({
    mutationFn: () =>
      api.bible.setTypeFields(
        novelId,
        type.key,
        grouped(rows).map(declared),
        renamed.filter((r) => renaming[r.id] !== false).map((r) => ({ from: r.was!, to: r.key })),
        events === (type.is === "happening") ? undefined : events,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      close();
    },
  });

  const ids = useId();
  const control = "h-8 w-full min-w-0 rounded-md border border-rule bg-raised px-2 text-sm";
  /** An entries field's details on each item (D28): what each link can say, as a role or since when. */
  const details = (r: Row, name: string) => (
    <div role="group" aria-labelledby={`${ids}-details-${r.id}`} className="grid gap-1.5 pl-6">
      <span id={`${ids}-details-${r.id}`} className="text-xs font-medium">
        Details on each of {name}
      </span>
      {r.details.map((d, i) => {
        const label = d.label || "New detail";
        return (
          <div key={d.id} role="group" aria-label={label} data-detail={d.id} className="flex flex-wrap items-end gap-2 rounded-md border border-rule p-1.5">
            <label className="grid min-w-28 flex-[2] gap-1 text-xs font-medium">
              Detail
              <input value={d.label} onChange={(e) => setDetail(r.id, d.id, { label: e.target.value, ...(d.keyFromLabel ? { key: keyOf(e.target.value) } : {}) })} placeholder="Role" className={control} />
            </label>
            <label className="grid min-w-32 flex-1 gap-1 text-xs font-medium">
              What it is
              <select value={d.kind} onChange={(e) => setDetail(r.id, d.id, { kind: e.target.value as ItemProp["kind"] })} className={control}>
                {(Object.keys(DETAIL_KINDS) as ItemProp["kind"][]).map((k) => (
                  <option key={k} value={k}>
                    {DETAIL_KINDS[k]}
                  </option>
                ))}
              </select>
            </label>
            {d.kind === "choice" && (
              <>
                <label className="grid min-w-40 flex-[2] gap-1 text-xs font-medium">
                  Words, separated by commas
                  <input value={d.valuesText} onChange={(e) => setDetail(r.id, d.id, { valuesText: e.target.value })} placeholder="leader, member, spy" className={control} />
                </label>
                <label className="grid min-w-28 flex-1 gap-1 text-xs font-medium">
                  When none is given
                  <select value={d.default ?? ""} onChange={(e) => setDetail(r.id, d.id, { default: e.target.value || undefined })} className={control}>
                    <option value="">Nothing</option>
                    {[...new Set(d.valuesText.split(",").map((v) => v.trim()).filter(Boolean))].map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {d.kind === "scale" && (
              <>
                <label className="grid w-20 gap-1 text-xs font-medium">
                  From
                  <input type="number" step={1} value={d.min} onChange={(e) => setDetail(r.id, d.id, { min: e.target.valueAsNumber })} className={control} />
                </label>
                <label className="grid w-20 gap-1 text-xs font-medium">
                  To
                  <input type="number" step={1} value={d.max} onChange={(e) => setDetail(r.id, d.id, { max: e.target.valueAsNumber })} className={control} />
                </label>
              </>
            )}
            <label className="flex h-8 items-center gap-1.5 text-sm">
              <input type="checkbox" checked={d.onCard} onChange={(e) => setDetail(r.id, d.id, { onCard: e.target.checked })} /> Shown with the name
            </label>
            <span className="flex">
              <Button size="sm" variant="ghost" onClick={() => moveDetail(r, d, -1)} disabled={i === 0} aria-label={`Move ${label} up`}>
                <ArrowUp className="size-4" aria-hidden />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => moveDetail(r, d, 1)} disabled={i === r.details.length - 1} aria-label={`Move ${label} down`}>
                <ArrowDown className="size-4" aria-hidden />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  set(r.id, { details: r.details.filter((x) => x.id !== d.id) });
                  setSaid(`Removed ${label}.`);
                }}
                aria-label={`Remove ${label}`}
              >
                <X className="size-4" aria-hidden />
              </Button>
            </span>
          </div>
        );
      })}
      <div>
        <Button
          size="sm"
          onClick={() => {
            const d = detailRow();
            set(r.id, { details: [...r.details, d] });
            focusDetail.current = d.id;
            setSaid(`Added a detail to ${name}.`);
          }}
        >
          <Plus className="size-4" aria-hidden /> Add a detail
        </Button>
      </div>
    </div>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (problem) return;
        if (narrowing.length && !asked) {
          setAsked(true);
          return;
        }
        save.mutate();
      }}
      className="grid gap-4"
    >
      <p className="text-sm text-muted">
        The fields every {type.label.toLowerCase()} has, in order. An entry's value is written to its file once it's filled; removing a field here keeps the values, shown under Other.
      </p>
      {!type.builtin && (
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={events} onChange={(e) => setEvents(e.target.checked)} /> These are events, each with a time of its own
        </label>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
      {rows.length ? (
        <ol ref={list} aria-label={`Fields of ${plural}`} className="grid max-h-[50vh] gap-2 overflow-y-auto">
          {rows.map((r, i) => {
            const name = r.label || r.key || "New field";
            const startsGroup = i === 0 ? headingOf(r) !== undefined : headingOf(r) !== headingOf(rows[i - 1]!);
            return (
              <Fragment key={r.id}>
                {startsGroup && (
                  <li aria-hidden className="pt-1 text-xs font-semibold tracking-wide text-muted uppercase">
                    {headingOf(r) ?? "No heading"}
                  </li>
                )}
                <li
                  data-row={r.id}
                  aria-label={name}
                  draggable
                  onDragStart={(e) => {
                    setDragging(r.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => dragging !== undefined && e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragging === undefined || dragging === r.id) return;
                    drop(dragging, r);
                    setDragging(undefined);
                  }}
                  onDragEnd={() => setDragging(undefined)}
                  onKeyDown={(e) => {
                    // Alt+Up and Alt+Down move the field, wherever in it the focus is.
                    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                    e.preventDefault();
                    move(r.id, e.key === "ArrowUp" ? -1 : 1);
                  }}
                  className={cn("grid gap-2 rounded-md border border-rule bg-paper p-2", dragging === r.id && "opacity-50")}
                >
                  <div className="flex flex-wrap items-end gap-2">
                    <GripVertical className="mb-2 size-4 shrink-0 cursor-grab text-muted" aria-hidden />
                    <label className="grid min-w-32 flex-[2] gap-1 text-xs font-medium">
                      Label
                      <input
                        value={r.label}
                        onChange={(e) => set(r.id, { label: e.target.value, ...(r.keyFromLabel ? { key: keyOf(e.target.value) } : {}) })}
                        className={control}
                      />
                    </label>
                    <label className="grid min-w-24 flex-1 gap-1 text-xs font-medium">
                      Key
                      <input value={r.key} onChange={(e) => set(r.id, { key: e.target.value.trim(), keyFromLabel: false })} spellCheck={false} className={cn(control, "font-mono text-xs")} />
                    </label>
                    <label className="grid min-w-32 flex-1 gap-1 text-xs font-medium">
                      Holds
                      <select value={r.holds} onChange={(e) => set(r.id, { holds: e.target.value as FieldHolds })} className={control}>
                        {(Object.keys(HOLDS_WORDS) as FieldHolds[]).map((h) => (
                          <option key={h} value={h}>
                            {HOLDS_WORDS[h]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="grid min-w-28 flex-1 gap-1 text-xs font-medium">
                      Heading
                      <input
                        value={r.heading ?? ""}
                        list={`${ids}-headings`}
                        onChange={(e) => set(r.id, { heading: e.target.value })}
                        // Into its group once it's written, not at each letter.
                        onBlur={() => setRows((rs) => grouped(rs))}
                        placeholder="None"
                        className={control}
                      />
                    </label>
                  </div>
                  {r.holds === "choice" && (
                    <label className="grid gap-1 pl-6 text-xs font-medium">
                      Options, separated by commas
                      <input value={r.optionsText} onChange={(e) => set(r.id, { optionsText: e.target.value })} placeholder="alive, dead, missing" className={control} />
                    </label>
                  )}
                  {(r.holds === "entry" || r.holds === "entries") && (
                    <div className="flex flex-wrap gap-2 pl-6">
                      <label className="grid min-w-40 flex-1 gap-1 text-xs font-medium">
                        Of the type
                        <select value={typeof r.type === "string" ? r.type : r.type ? "*several" : ""} onChange={(e) => set(r.id, { type: e.target.value || undefined })} className={control}>
                          <option value="">Any {w.entity.one}</option>
                          {/* Several types (D29) are kept as written until one is picked. */}
                          {r.type && typeof r.type !== "string" && (
                            <option value="*several" disabled>
                              {r.type.map((k) => novel.entityTypes.find((t) => t.key === k)?.label ?? k).join(" or ")}
                            </option>
                          )}
                          {novel.entityTypes.map((t) => (
                            <option key={t.key} value={t.key}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="grid min-w-40 flex-1 gap-1 text-xs font-medium">
                        Called from the other side
                        <input value={r.reverse ?? ""} onChange={(e) => set(r.id, { reverse: e.target.value })} placeholder={r.holds === "entries" ? "Member of" : "Leader of"} className={control} />
                      </label>
                    </div>
                  )}
                  {r.holds === "entries" && details(r, name)}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-6 text-sm">
                    {LISTABLE.includes(r.holds) && (
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={!!r.list} onChange={(e) => set(r.id, { list: e.target.checked })} /> {r.holds === "choice" ? "Pick several" : "Several values"}
                      </label>
                    )}
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={!!r.card} onChange={(e) => set(r.id, { card: e.target.checked })} /> Show on card
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={!!r.changes}
                        onChange={(e) => {
                          set(r.id, { changes: e.target.checked, ...(e.target.checked ? { nests: false } : {}) });
                          if (e.target.checked && r.nests) setSaid(`${name} no longer says what each ${noun} is within.`);
                        }}
                      />{" "}
                      Can change from one {w.piece.one} to another
                    </label>
                    {canNest({ holds: r.holds, ...(r.type ? { type: r.type } : {}), ...(r.symmetric ? { symmetric: true } : {}) }, type.key) && (
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={!!r.nests} onChange={(e) => nest(r, e.target.checked)} /> Says what each {noun} is within
                      </label>
                    )}
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" onClick={() => move(r.id, -1)} disabled={!moveField(rows, r.id, -1)} aria-label={`Move ${name} up`} title="Move up (Alt+Up)">
                      <ArrowUp className="size-4" aria-hidden />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => move(r.id, 1)} disabled={!moveField(rows, r.id, 1)} aria-label={`Move ${name} down`} title="Move down (Alt+Down)">
                      <ArrowDown className="size-4" aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRows((rs) => rs.filter((x) => x.id !== r.id));
                        setSaid(`Removed ${name}.`);
                      }}
                      aria-label={`Remove ${name}`}
                    >
                      <X className="size-4" aria-hidden />
                    </Button>
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-muted">No fields yet.</p>
      )}
      <datalist id={`${ids}-headings`}>
        {headings.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => add()}>
          <Plus className="size-4" aria-hidden /> Add a field
        </Button>
      </div>

      {suggestions.length > 0 && (
        <section aria-labelledby={`${ids}-shared`} className="grid gap-2 rounded-md border border-rule p-2">
          <h3 id={`${ids}-shared`} className="text-sm font-medium">
            Use the fields these {plural} already have
          </h3>
          <ul className="flex flex-wrap gap-1.5">
            {suggestions.map((f) => (
              <li key={f.key}>
                <Button size="sm" onClick={() => add(f)} aria-label={`Add ${fieldLabel(f)}, ${HOLDS_WORDS[f.holds].toLowerCase()}`}>
                  <Plus className="size-3.5" aria-hidden /> {fieldLabel(f)} <span className="text-muted">· {HOLDS_WORDS[f.holds].toLowerCase()}</span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {renamed.length > 0 && (
        <fieldset className="grid gap-1 text-sm">
          <legend className="font-medium">Renamed</legend>
          {renamed.map((r) => {
            const count = entries.filter((e) => e.fields[r.was!] !== undefined).length;
            return (
              <label key={r.id} className="flex items-center gap-1.5">
                <input type="checkbox" checked={renaming[r.id] !== false} onChange={(e) => setRenaming((was) => ({ ...was, [r.id]: e.target.checked }))} />
                Rename “{r.was}” to “{r.key}” in {count} {count === 1 ? type.label.toLowerCase() : plural}
              </label>
            );
          })}
        </fieldset>
      )}

      {asked && narrowing.length > 0 && (
        <section role="alert" aria-labelledby={`${ids}-narrowed`} className="grid gap-1.5 rounded-md border border-warn bg-warn-soft p-2 text-sm">
          <h3 id={`${ids}-narrowed`} className="font-medium">
            {narrowing.length === 1 ? `${narrowing[0]!.row.label} will hold one value` : "These fields will hold one value"}
          </h3>
          {narrowing.map(({ row: r, entries: holding }) => (
            <p key={r.id}>
              {narrowing.length > 1 && <span className="font-medium">{r.label}: </span>}
              {holding.length === 1 ? "This holds" : `These ${holding.length} hold`} several now:{" "}
              {holding.map((e, i) => (
                <Fragment key={e.id}>
                  {i > 0 && ", "}
                  <Link to={`/novels/${novelId}/bible/${e.id}`} onClick={close} className="underline">
                    {e.name}
                  </Link>
                </Fragment>
              ))}
              .
            </p>
          ))}
          <p>Their values stay as written, and show as a problem until each holds one. Save anyway?</p>
        </section>
      )}
      {problem && <p className="text-sm text-danger">{problem}</p>}
      {save.isError && <ErrorAlert title="Couldn't save the fields">{save.error instanceof Error ? save.error.message : String(save.error)}</ErrorAlert>}
      <div className="flex justify-end gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!!problem || save.isPending}>
          {save.isPending ? "Saving…" : asked && narrowing.length ? "Save anyway" : "Save the fields"}
        </Button>
      </div>
    </form>
  );
}
