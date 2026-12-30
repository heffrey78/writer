import { countWords, dateKnown, storyDate, itemText, pieceLevel, pieceSections, readFrontMatter, sceneFacts, statusWord, textValue, vocabulary, type Book, type FieldDef, type ItemProp, type YamlEdit } from "@writer/core";
import { chapterTitle } from "@writer/core/diagrams";
import { joinSceneFile } from "@writer/editor";
import { ChevronLeft, ChevronRight, Pencil, Pin, Plus, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useParams } from "react-router";
import { create, useStore } from "zustand";
import { typePlural } from "@writer/core";
import { MENU_ITEM } from "../layout.tsx";
import { api } from "../api.ts";
import { moduleDayToDate, ModulePieceActions, modulePieceQuestions } from "../modules.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Picker, type PickerItem, type PickerProps } from "../ui/picker.tsx";
import { useEntryPanel } from "./entry-tab.tsx";
import { InThisPiece } from "./in-this-piece.tsx";
import { useNotice } from "./notice.tsx";
import type { Workspace } from "./workspace.ts";
import { useWords } from "./kind.ts";
import { PieceTasks } from "../tasks/about.tsx";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DURATION = /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/;
const AT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;
/** A date, or only its year, or its year and month (D31). */
const DATE = /^\d{4}(-(0[1-9]|1[0-2]))?$|^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;

/**
 * A date written as only a year or a month: the book's own tools, vendored before they knew one (D31),
 * are brought up to date with it, so its checks on GitHub read it. Nothing where they are already.
 */
export function toolsForDate(novelId: string | undefined, at: string): void {
  if (novelId && dateKnown(at)) void api.bible.updateTools(novelId).catch(() => {});
}

type Ref = string | { id: string; [key: string]: unknown };
const refId = (r: Ref) => (typeof r === "string" ? r : r.id);

const PINS = "ghw.pinnedDetails";

/** The details pinned under each scene's title in the text (heffrey78/gh-writer#153), by row key: remembered in this browser. */
export const usePins = create<{ keys: string[]; toggle: (key: string) => void }>((set, get) => ({
  keys: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PINS) ?? "[]") as unknown;
      return Array.isArray(saved) ? saved.filter((k): k is string => typeof k === "string") : [];
    } catch {
      return [];
    }
  })(),
  toggle: (key) => {
    const keys = get().keys.includes(key) ? get().keys.filter((k) => k !== key) : [...get().keys, key];
    set({ keys });
    try {
      localStorage.setItem(PINS, JSON.stringify(keys));
    } catch {
      // Not remembered where storage is blocked.
    }
  },
}));

const listOf = (fm: Record<string, unknown>, key: string): Ref[] => (Array.isArray(fm[key]) ? (fm[key] as Ref[]) : []);

/** When a scene happens, as read: "Day 3, 18:30", a date, or nothing; and how long, as "45 min". `keys`: a story-time field's. */
export function whenOf(fm: Record<string, unknown>, keys = { when: "when", duration: "duration" }): { when: string; duration: string } {
  const value = fm[keys.when];
  const w = value && typeof value === "object" ? (value as { at?: string; day?: number; time?: string }) : undefined;
  const when = w?.at !== undefined ? storyDate(String(w.at)) : w?.day !== undefined ? `Day ${w.day}${w.time ? `, ${w.time}` : ""}` : "";
  const duration = str(fm[keys.duration]);
  return { when, duration: duration && readableDuration(duration) };
}

/** A story-time field's keys. */
const timeKeys = (f: FieldDef) => ({ when: f.key, duration: f.type.kind === "story-time" ? f.type.durationKey : "duration" });


/**
 * Each detail a scene has, as a few words for its pinned line, by row key in the card's order:
 * names for entries, "Day 3, 18:30 · 45 min" for when, the tags as written.
 */
export function detailTexts(novel: Book, fm: Record<string, unknown>): Record<string, string> {
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const names = (ids: string[]) => ids.map(name).join(", ");
  const typeOf = (id: string) => novel.entities.find((e) => e.id === id)?.type ?? novel.entityTypes.find((t) => id.startsWith(`${t.prefix}_`))?.key;
  const texts: Record<string, string> = {};
  for (const f of novel.kind.fields) {
    const t = f.type;
    if (t.kind === "entity") texts[f.key] = str(fm[f.key]) && name(str(fm[f.key]));
    else if (t.kind === "entities") texts[f.key] = names(listOf(fm, f.key).map(refId));
    else if (t.kind === "text") texts[f.key] = textValue(fm[f.key]);
    else if (t.kind === "story-time") {
      const { when, duration } = whenOf(fm, timeKeys(f));
      texts[f.key] = [when, duration].filter(Boolean).join(" · ");
    } else {
      for (const type of ownTypes(novel)) texts[`type:${type.key}`] = names(listOf(fm, f.key).map(refId).filter((id) => typeOf(id) === type.key));
    }
  }
  texts.tags = (Array.isArray(fm.tags) ? (fm.tags as unknown[]) : []).map(String).join(", ");
  return texts;
}

/** The book's own entry types, beyond its kind's, by name: each a row of an own-entities field. */
const ownTypes = (novel: Book) => novel.entityTypes.filter((t) => !t.builtin).sort((a, b) => a.label.localeCompare(b.label));

/** A scene's pinned line: its pinned details that it has, in the card's order. */
export function pinnedLine(novel: Book, fm: Record<string, unknown>, keys: readonly string[]): string {
  return Object.entries(detailTexts(novel, fm))
    .filter(([k, v]) => v && keys.includes(k))
    .map(([, v]) => v)
    .join(" · ");
}

/**
 * A scene's planning details as a card on the right sidebar's Scene tab (heffrey78/gh-writer#150): its title and place
 * in the chapter, the synopsis as a lead, the status as five steps, then a row for each detail it
 * has (point of view, where, when, plotlines, characters, other entries, themes, tags); the ones it
 * hasn't are behind "Add…". Each row's pencil edits it in place; Escape (or Done) returns to the row.
 * Names open their entry on the Entry tab. ◀ ▶ step through the chapter's scenes without moving the
 * caret. Each change rewrites only the front-matter lines it touches, through the workspace (so it
 * autosaves and merges like typing).
 */
export function SceneDetails({
  novelId,
  novel,
  workspace,
  path,
  title,
  onStep,
  newEntry,
}: {
  novelId: string;
  novel: Book;
  workspace: Workspace;
  path: string;
  title: string;
  /** Show another scene's card (◀ ▶), by its ID. */
  onStep?: (sceneId: string) => void;
  /** Make an entry of a type from a picker's search (see useQuickEntry): returns its ID at once. */
  newEntry?: (type: string, name: string) => string | undefined;
}) {
  const file = useStore(workspace.store, (s) => s.files[path]);
  const show = useNotice((s) => s.show);
  const fm = useMemo(() => (file ? (readFrontMatter(joinSceneFile(file)) ?? {}) : {}), [file?.frontMatter]); // eslint-disable-line react-hooks/exhaustive-deps
  const headingId = useId();
  const pins = usePins();
  const [editing, setEditing] = useState<string | null>(null);
  const pencils = useRef(new Map<string, HTMLButtonElement | null>());
  const editor = useRef<HTMLDivElement>(null);
  const returnTo = useRef<string | null>(null);
  // What opened the editor, for the focus to go back to: a card's pencil, or a row's.
  const opener = useRef<HTMLElement | null>(null);
  const adding = useRef<HTMLButtonElement>(null);
  // The Add… menu opens inside the card's landmark, not at the end of the page.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  // A neighbouring scene, stepped to, isn't open in the editor: open it here to read and edit.
  useEffect(() => void workspace.open([path]), [workspace, path]);

  // Into the editor as a row opens; back to its pencil as it closes.
  useEffect(() => {
    if (editing) {
      editor.current?.querySelector<HTMLElement>("input, textarea, select, button")?.focus();
    } else if (returnTo.current) {
      const back = opener.current;
      // Not the menu item that opened it, gone with its menu, nor the page.
      if (back && back.isConnected && back !== document.body) back.focus();
      else (pencils.current.get(returnTo.current) ?? adding.current)?.focus();
      returnTo.current = null;
      opener.current = null;
    }
  }, [editing]);
  const start = (key: string) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditing(key);
  };
  // A row chosen from an Add… menu keeps the focus its editor took: the closing menu would take it back to its button.
  const intoEditor = (e: Event) => {
    if (editor.current) e.preventDefault();
  };
  const done = () => {
    returnTo.current = editing;
    setEditing(null);
  };

  const edit = (edits: YamlEdit[]) =>
    void workspace.editFrontMatter(path, edits).catch((e: unknown) =>
      show({
        message: `Couldn't change the details: ${e instanceof Error ? e.message : String(e)}`,
      }),
    );
  const set = (key: string, value: unknown) => edit([value === undefined || value === "" ? { path: [key], remove: true } : { path: [key], value }]);

  const ofType = (type: string): PickerItem[] =>
    novel.entities
      .filter((e) => e.type === type)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ value: e.id, label: e.name, keywords: e.aliases }));
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  /** A picker's "New <type>" option, for a type key. */
  const making = (type: string): Pick<PickerProps, "create"> => {
    const noun = novel.entityTypes.find((t) => t.key === type)?.label.toLowerCase();
    return newEntry && noun ? { create: { noun, create: (n) => newEntry(type, n) } } : {};
  };

  const list = (key: string): Ref[] => (Array.isArray(fm[key]) ? (fm[key] as Ref[]) : []);
  /** Add an item to a list: appended in its place, or the list made. */
  const append = (key: string, item: Ref) => {
    const items = list(key);
    edit([items.length ? { path: [key, items.length], value: item } : { path: [key], value: [item] }]);
  };
  const removeAt = (key: string, i: number) => edit([list(key).length === 1 ? { path: [key], value: [] } : { path: [key, i], remove: true }]);
  /** Change a field of a plotline or theme: a bare ID becomes a map holding it. */
  const setField = (key: string, i: number, field: string, value: unknown) => {
    const item = list(key)[i]!;
    const empty = value === undefined || value === "";
    if (typeof item === "string") {
      if (!empty) edit([{ path: [key, i], value: { id: item, [field]: value } }]);
    } else edit([empty ? { path: [key, i, field], remove: true } : { path: [key, i, field], value }]);
  };

  // Where the scene is: its chapter, its place in it, and its neighbours.
  const scene = novel.allPieces.find((s) => s.file === path);
  const chapter = scene && pieceSections(novel).find((c) => c.childIds.includes(scene.id));
  const at = chapter && scene ? chapter.childIds.indexOf(scene.id) : -1;
  const prev = chapter && at > 0 ? chapter.childIds[at - 1] : undefined;
  const next = chapter && at >= 0 ? chapter.childIds[at + 1] : undefined;
  // What the rest of the book says about it: worked out again when the book is, not as it's typed.
  const facts = useMemo(() => (scene ? sceneFacts(novel, scene.id) : []), [novel, scene?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The piece as it is in the workspace: who's in it shows as they're added, and its names as they're typed.
  const live = useMemo(
    () => scene && file && { ...scene, body: file.body, fields: { ...scene.fields, ...Object.fromEntries(novel.kind.fields.map((f) => [f.key, fm[f.key]])) } },
    [scene, file?.body, fm, novel.kind], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!file) return null;
  const tags = Array.isArray(fm.tags) ? (fm.tags as string[]) : [];
  const statuses = novel.kind.statuses.map((s) => s.key);
  const status = statuses.includes(fm.status as string) ? (fm.status as string) : statuses[0]!;
  const synopsis = str(fm.synopsis);

  const link = (id: string) => <EntityLink key={id} novel={novel} id={id} />;
  const names = (ids: string[]) => ids.map((id, i) => [i > 0 && ", ", link(id)]);
  const pickerFor = (key: string, label: string, type: string, chosen: string[], add: (id: string) => void) => (
    <Picker
      label={`Add to ${label.toLowerCase()}`}
      items={ofType(type).filter((i) => !chosen.includes(i.value))}
      value={undefined}
      onChange={(v) => v && add(v)}
      placeholder={`Add ${/^[aeiou]/i.test(type) ? "an" : "a"} ${novel.entityTypes.find((t) => t.key === type)?.label.toLowerCase() ?? type}…`}
      {...making(type)}
    />
  );

  /** Each row: its key, label, whether it has anything, how it reads and how it's edited. */
  type Row = { key: string; label: string; filled: boolean; view: ReactNode; edit: ReactNode; plain?: boolean; entry?: boolean };
  /** A list field's rows: one, or (the book's own types) one for each type. */
  const fieldRows = (f: FieldDef): Row[] => {
    const t = f.type;
    const group = f.group ?? f.label;
    if (t.kind === "entity") {
      const id = str(fm[f.key]);
      return [
        {
          key: f.key,
          label: f.label,
          entry: true,
          filled: !!id,
          view: id && link(id),
          edit: <Picker label={f.label} items={ofType(t.entityType)} value={id || undefined} onChange={(v) => set(f.key, v)} placeholder={`No ${f.label.toLowerCase()}`} allowNone {...making(t.entityType)} />,
        },
      ];
    }
    if (t.kind === "text") {
      const value = textValue(fm[f.key]);
      return [{ key: f.key, label: f.label, plain: true, filled: !!value, view: value, edit: <TextField label={f.label} value={value} onEnter={done} onSave={(v) => set(f.key, v)} /> }];
    }
    if (t.kind === "story-time") {
      const keys = timeKeys(f);
      const value = fm[keys.when];
      const when = value && typeof value === "object" ? (value as { at?: string; day?: number; time?: string }) : undefined;
      const read = whenOf(fm, keys);
      return [
        {
          key: f.key,
          label: f.label,
          plain: true,
          filled: when?.at !== undefined || when?.day !== undefined || !!str(fm[keys.duration]),
          view: (
            <>
              {read.when || "Not set"}
              {read.duration && <span className="text-muted"> · {read.duration}</span>}
            </>
          ),
          edit: <StoryTimeFields when={when} duration={str(fm[keys.duration])} edit={edit} novel={novel} keys={keys} />,
        },
      ];
    }
    if (t.kind === "own-entities") {
      return ownTypes(novel).map((type) => {
        const chosen = list(f.key)
          .map((r, i) => ({ id: refId(r), i }))
          .filter(({ id }) => (novel.entities.find((e) => e.id === id)?.type ?? novel.entityTypes.find((x) => id.startsWith(`${x.prefix}_`))?.key) === type.key);
        const label = typePlural(type);
        return {
          key: `type:${type.key}`,
          label,
          entry: true,
          filled: chosen.length > 0,
          view: names(chosen.map((c) => c.id)),
          edit: (
            <Group label={label}>
              <Chips items={chosen.map(({ id, i }) => ({ id, label: name(id), remove: () => removeAt(f.key, i) }))} />
              {pickerFor(`type:${type.key}`, label, type.key, chosen.map((c) => c.id), (v) => append(f.key, v))}
            </Group>
          ),
        };
      });
    }
    const items = list(f.key);
    const chosen = items.map(refId);
    const props = (t.item ?? []).filter((p) => p.onCard !== false);
    if (!props.length) {
      return [
        {
          key: f.key,
          label: f.label,
          entry: true,
          filled: chosen.length > 0,
          view: names(chosen),
          edit: (
            <Group label={group}>
              <Chips items={chosen.map((id, i) => ({ id, label: name(id), remove: () => removeAt(f.key, i) }))} />
              {pickerFor(f.key, group, t.entityType, chosen, (v) => append(f.key, v))}
            </Group>
          ),
        },
      ];
    }
    // Entries that carry something (a plotline's weight and beat, a theme's strength): each its own small form.
    const control = (p: ItemProp, i: number, label: string, item: Record<string, unknown>) =>
      p.kind === "choice" ? (
        <SelectField key={p.key} label={`${p.label} of “${label}”`} value={typeof item[p.key] === "string" ? (item[p.key] as string) : (p.default ?? "")} options={p.values.map((v) => [v, v])} onChange={(v) => setField(f.key, i, p.key, v)} />
      ) : p.kind === "scale" ? (
        <SelectField
          key={p.key}
          label={`${p.label} of “${label}”`}
          value={item[p.key] === undefined ? "" : String(item[p.key])}
          options={[["", "—"], ...Object.entries(p.options)]}
          onChange={(v) => setField(f.key, i, p.key, v ? Number(v) : undefined)}
        />
      ) : (
        <TextField key={p.key} label={`${p.label} of “${label}”`} value={str(item[p.key])} onSave={(v) => setField(f.key, i, p.key, v)} />
      );
    return [
      {
        key: f.key,
        label: f.label,
        entry: true,
        filled: items.length > 0,
        view: items.map((r, i) => {
          const item: Record<string, unknown> = typeof r === "string" ? {} : r;
          return (
            <span key={`${refId(r)}-${i}`}>
              {i > 0 && ", "}
              {link(refId(r))}
              <span className="text-muted">{itemText(f, item)}</span>
            </span>
          );
        }),
        edit: (
          <Group label={group}>
            <ul className="grid gap-2">
              {items.map((r, i) => {
                const label = name(refId(r));
                const item: Record<string, unknown> = typeof r === "string" ? {} : r;
                // One thing carried sits beside the name; more, each on a line of its own.
                return props.length === 1 ? (
                  <li key={`${refId(r)}-${i}`} className="flex items-end gap-2 rounded-md border border-rule p-2">
                    <span className="flex-1 self-center font-medium">{label}</span>
                    {control(props[0]!, i, label, item)}
                    <RemoveButton label={label} onClick={() => removeAt(f.key, i)} />
                  </li>
                ) : (
                  <li key={`${refId(r)}-${i}`} className="grid gap-1.5 rounded-md border border-rule p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{label}</span>
                      <RemoveButton label={label} onClick={() => removeAt(f.key, i)} />
                    </div>
                    {props.map((p) => control(p, i, label, item))}
                  </li>
                );
              })}
            </ul>
            {pickerFor(f.key, group, t.entityType, chosen, (v) => append(f.key, v))}
          </Group>
        ),
      },
    ];
  };
  const rows: Row[] = [
    ...novel.kind.fields.flatMap(fieldRows),
    {
      key: "tags",
      label: "Tags",
      plain: true,
      filled: tags.length > 0,
      view: tags.join(", "),
      edit: (
        <TextField
          label="Tags"
          hint="Separated by commas."
          value={tags.join(", ")}
          onEnter={done}
          onSave={(v) => {
            const next = [
              ...new Set(
                v
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
              ),
            ];
            if (next.join("\n") !== tags.join("\n")) set("tags", next.length ? next : undefined);
          }}
        />
      ),
    },
  ];
  // Entry fields show as the cards of who's in it; the rest (when, tags) as rows.
  const shown = rows.filter((r) => !r.entry && (r.filled || r.key === editing));
  const empty = rows.filter((r) => !r.entry && !r.filled && r.key !== editing);
  const entryRows = rows.filter((r) => r.entry);
  const editingEntry = entryRows.find((r) => r.key === editing);
  /** The row that edits the field naming an entry: an own type's, for the book's own types. */
  const rowFor = (via: string, id: string) => {
    if (novel.kind.fields.find((f) => f.key === via)?.type.kind !== "own-entities") return via;
    return `type:${novel.entities.find((e) => e.id === id)?.type ?? novel.entityTypes.find((t) => id.startsWith(`${t.prefix}_`))?.key}`;
  };

  /** The editor of a row, in place: Escape (unless something in it took the key) or Done returns to the row. */
  const editorOf = (body: ReactNode) => (
    <div
      ref={editor}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        done();
      }}
      className="grid gap-2"
    >
      {body}
      <div className="flex items-center gap-2 text-xs text-muted">
        <Button size="sm" onClick={done}>
          Done
        </Button>
        <span>Escape returns to the card</span>
      </div>
    </div>
  );

  const w = vocabulary(novel.kind);
  const pin = (key: string, label: string) => {
    const on = pins.keys.includes(key);
    return (
      <button
        type="button"
        onClick={() => pins.toggle(key)}
        aria-pressed={on}
        aria-label={`Pin ${label.toLowerCase()} under the ${w.piece.one} titles`}
        title={on ? `Pinned under the ${w.piece.one} titles` : `Pin under the ${w.piece.one} titles`}
        className={cn("shrink-0 rounded p-1 hover:bg-paper hover:text-ink", on ? "text-accent" : "text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60")}
      >
        <Pin className="size-3.5" fill={on ? "currentColor" : "none"} aria-hidden />
      </button>
    );
  };
  const pinnedHere = rows.filter((r) => pins.keys.includes(r.key));

  const pencil = (key: string, label: string) => (
    <button
      ref={(el) => void pencils.current.set(key, el)}
      type="button"
      onClick={() => start(key)}
      aria-label={`Edit ${label.toLowerCase()}`}
      title="Edit"
      className="shrink-0 rounded p-1 text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60 hover:bg-paper hover:text-ink"
    >
      <Pencil className="size-3.5" aria-hidden />
    </button>
  );

  return (
    <section ref={setAnchor} aria-label={`Details of “${title}”`} className="grid content-start gap-4 p-4 text-sm">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="text-lg font-semibold">
            {title}
          </h2>
          <p className="text-xs text-muted">
            {chapter ? `${chapterTitle(novel, chapter)} · ${w.piece.one} ${at + 1} of ${chapter.childIds.length}` : `Not in ${w.level(pieceLevel(novel)).a}`}
            {/* Its length as it's written (the text's own count, from its file). */}
            {file && ` · ${words.format(countWords(file.body))} words`}
          </p>
        </div>
        {onStep && chapter && (
          <>
            <button type="button" disabled={!prev} onClick={() => prev && onStep(prev)} aria-label={`Previous ${w.piece.one}`} title={`Previous ${w.piece.one}`} className="rounded p-1 text-muted hover:bg-paper hover:text-ink disabled:opacity-40">
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button type="button" disabled={!next} onClick={() => next && onStep(next)} aria-label={`Next ${w.piece.one}`} title={`Next ${w.piece.one}`} className="rounded p-1 text-muted hover:bg-paper hover:text-ink disabled:opacity-40">
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </>
        )}
      </div>

      {editing === "synopsis" ? (
        editorOf(<TextField label="Synopsis" multiline value={synopsis} onEnter={done} onSave={(v) => set("synopsis", v)} />)
      ) : (
        <div className="group flex items-start gap-1">
          {synopsis ? (
            <p onClick={() => start("synopsis")} className="flex-1 cursor-text font-prose text-base leading-normal italic">
              {synopsis}
            </p>
          ) : (
            <p className="flex-1 text-muted">No synopsis yet.</p>
          )}
          {pencil("synopsis", "Synopsis")}
        </div>
      )}

      {editing === "status" ? (
        editorOf(<SelectField label="Status" value={status} options={statuses.map((s) => [s, statusWord(novel.kind, s)])} onChange={(v) => set("status", v)} />)
      ) : (
        <div className="group flex items-center gap-2">
          <div role="img" aria-label={`Status: ${statusWord(novel.kind, status)}`} className="flex gap-1" onClick={() => start("status")}>
            {statuses.map((s, i) => (
              <span key={s} title={statusWord(novel.kind, s)} className={cn("h-1.5 w-5 rounded-full", i <= statuses.indexOf(status) ? "bg-accent" : "bg-rule")} />
            ))}
          </div>
          <span className="flex-1 text-xs text-muted">{statusWord(novel.kind, status)}</span>
          {pencil("status", "Status")}
        </div>
      )}

      {shown.length > 0 && (
        <dl className="grid gap-0.5">
          {shown.map((r) => (
            <div key={r.key} className={cn("group -mx-1.5 flex items-baseline gap-2.5 rounded-md px-1.5 py-1.5", editing === r.key && "bg-panel")}>
              <dt className="w-24 shrink-0 text-[13px] text-muted">{r.label}</dt>
              <dd className="flex min-w-0 flex-1 items-baseline gap-1 leading-snug">
                <div className="min-w-0 flex-1" onClick={r.plain && editing !== r.key ? () => start(r.key) : undefined}>
                  {editing === r.key ? editorOf(r.edit) : r.view}
                </div>
                {editing !== r.key && pencil(r.key, r.label)}
                {editing !== r.key && pin(r.key, r.label)}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {live && <ModulePieceActions novelId={novelId} novel={novel} workspace={workspace} piece={live} on="card" />}

      {live && modulePieceQuestions(novel.kind).map((ask, i) => <Fragment key={i}>{ask({ novelId, novel, workspace, piece: live })}</Fragment>)}

      {empty.length > 0 && (
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button type="button" className="flex items-center gap-1 justify-self-start rounded px-1.5 py-1 text-[13px] text-muted hover:bg-paper hover:text-ink">
              <Plus className="size-3.5" aria-hidden /> Add…
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal container={anchor}>
            <DropdownMenu.Content align="start" sideOffset={4} onCloseAutoFocus={intoEditor} className="z-50 min-w-44 rounded-md border border-rule bg-raised p-1 shadow-lg">
              {empty.map((r) => (
                <DropdownMenu.Item key={r.key} className={MENU_ITEM} onSelect={() => start(r.key)}>
                  {r.label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}

      {live && (
        <InThisPiece
          novelId={novelId}
          novel={novel}
          workspace={workspace}
          piece={live}
          onEdit={(via, id) => start(rowFor(via, id))}
          editing={
            editingEntry &&
            editorOf(
              <>
                {editingEntry.edit}
                <button
                  type="button"
                  onClick={() => pins.toggle(editingEntry.key)}
                  aria-pressed={pins.keys.includes(editingEntry.key)}
                  className="flex items-center gap-1.5 justify-self-start rounded px-1.5 py-1 text-xs text-muted hover:bg-paper hover:text-ink"
                >
                  <Pin className="size-3.5" fill={pins.keys.includes(editingEntry.key) ? "currentColor" : "none"} aria-hidden />
                  Pin {editingEntry.label.toLowerCase()} under the {w.piece.one} titles
                </button>
              </>,
            )
          }
          add={
            entryRows.length > 0 && (
              <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger asChild>
                  <button
                    ref={adding}
                    type="button"
                    aria-label={`Add to this ${w.piece.one}…`}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[13px] text-muted hover:bg-paper hover:text-ink"
                  >
                    <Plus className="size-3.5" aria-hidden /> Add…
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal container={anchor}>
                  <DropdownMenu.Content align="end" sideOffset={4} onCloseAutoFocus={intoEditor} className="z-50 min-w-44 rounded-md border border-rule bg-raised p-1 shadow-lg">
                    {entryRows.map((r) => (
                      <DropdownMenu.Item key={r.key} className={MENU_ITEM} onSelect={() => start(r.key)}>
                        {r.label}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )
          }
        />
      )}

      {facts.length > 0 && (
        <section aria-labelledby={`${headingId}-facts`} className="grid gap-1.5 border-t border-rule pt-3">
          <h3 id={`${headingId}-facts`} className="text-xs font-semibold tracking-wide text-muted uppercase">
            From the {w.subject}
          </h3>
          <ul className="grid list-disc gap-1 pl-4">
            {facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </section>
      )}

      {pinnedHere.length > 0 && (
        <p className="text-xs text-muted">
          Pinned under each {w.piece.one}'s title: {pinnedHere.map((r) => r.label.toLowerCase()).join(", ")}.
        </p>
      )}

      {novel.allPieces.some((p) => p.file === path) && <PieceTasks novelId={novelId} novel={novel} pieceId={novel.allPieces.find((p) => p.file === path)!.id} />}
    </section>
  );
}

/**
 * A scene's or an event's story time, edited in place: a day of the story (and a time) or a date, and
 * how long it lasts. Each change is front matter `edits`, saved as it's made.
 */
export function StoryTimeFields({
  when,
  duration,
  edit,
  novel,
  keys = { when: "when", duration: "duration" },
}: {
  when: { at?: string; day?: number; time?: string } | undefined;
  duration: string;
  edit: (edits: YamlEdit[]) => void;
  /** The book, for what its modules offer once a day becomes a date: dating Day 1 from it (heffrey78/gh-writer#239). */
  novel?: Book;
  /** The front-matter keys of the time and how long it lasts (a story-time field's). */
  keys?: { when: string; duration: string };
}) {
  const whenKind = when?.at !== undefined ? "date" : when?.day !== undefined ? "day" : "";
  const set = (key: string, value: unknown) => edit([value === undefined || value === "" ? { path: [key], remove: true } : { path: [key], value }]);
  // The day it was on before it was given a date: a module may offer to make that date that day.
  const [wasDay, setWasDay] = useState<number>();
  const { novelId } = useParams<{ novelId: string }>();
  const time = useWords().time.One;
  return (
    <Group label={time}>
      <SelectField
        label="When it happens"
        value={whenKind}
        options={[
          ["", "Not set"],
          ["day", "A numbered day"],
          ["date", "A date"],
        ]}
        onChange={(v) => {
          setWasDay(whenKind === "day" && v === "date" ? when?.day : undefined);
          set(keys.when, v === "day" ? { day: 1 } : v === "date" ? { at: new Date().toISOString().slice(0, 10) } : undefined);
        }}
      />
      {whenKind === "day" && (
        <div className="grid grid-cols-2 gap-2">
          <TextField
            label="Day"
            inputMode="numeric"
            value={String(when?.day ?? "")}
            check={(v) => /^-?\d+$/.test(v) || "A whole number"}
            onSave={(v) => edit([{ path: [keys.when, "day"], value: Number(v) }])}
          />
          <TextField
            label="Time"
            placeholder="HH:MM"
            value={str(when?.time)}
            check={(v) => !v || TIME.test(v) || "Like 18:30"}
            onSave={(v) => edit([v ? { path: [keys.when, "time"], value: v } : { path: [keys.when, "time"], remove: true }])}
          />
        </div>
      )}
      {whenKind === "date" && (
        <TextField
          label="Date"
          placeholder="YYYY-MM-DD"
          value={str(when?.at)}
          hint="Or only a year, or a year and a month, like 1390 or 1390-10."
          check={(v) => DATE.test(v) || "Like 1912-04-14, 1912-04-14T23:40, 1912-04 or 1912"}
          onSave={(v) => {
            edit([{ path: [keys.when, "at"], value: v }]);
            toolsForDate(novelId, v);
          }}
        />
      )}
      {novel && novelId && wasDay !== undefined && whenKind === "date" && when?.at && AT.test(when.at) &&
        moduleDayToDate(novel.kind).map((offer, i) => <Fragment key={i}>{offer({ novelId, novel, day: wasDay, date: when.at!.slice(0, 10), done: () => setWasDay(undefined) })}</Fragment>)}
      <TextField
        label="Duration"
        placeholder="PT45M"
        hint="Like PT45M (45 minutes) or P2D (two days)."
        value={duration}
        check={(v) => !v || DURATION.test(v) || "Like PT45M or P2D"}
        onSave={(v) => set(keys.duration, v)}
      />
    </Group>
  );
}

const words = new Intl.NumberFormat();


/** PT1H30M as "1 h 30 min", P2D as "2 days": an ISO 8601 duration read aloud, or as written if it isn't one. */
export function readableDuration(iso: string): string {
  const m = DURATION.exec(iso);
  if (!m) return iso;
  const parts: string[] = [];
  const add = (n: string | undefined, one: string, many: string) => n && parts.push(`${parseFloat(n)} ${parseFloat(n) === 1 ? one : many}`);
  add(m[1], "year", "years");
  add(m[2], "month", "months");
  add(m[3], "week", "weeks");
  add(m[4], "day", "days");
  add(m[6], "h", "h");
  add(m[7], "min", "min");
  add(m[8], "s", "s");
  return parts.join(" ") || iso;
}

/** A name in the card: opens its entry on the Entry tab. */
function EntityLink({ novel, id }: { novel: Book; id: string }) {
  const entity = novel.entities.find((e) => e.id === id);
  if (!entity) return <span className="text-muted">{id}</span>;
  return (
    <button
      type="button"
      onClick={() => useEntryPanel.getState().open(id)}
      className="text-left text-accent underline decoration-accent/35 underline-offset-[3px] hover:decoration-accent"
    >
      {entity.name}
    </button>
  );
}

const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-2 border-t border-rule pt-3">
      <legend className="pr-2 text-xs font-semibold tracking-wide text-muted uppercase">{label}</legend>
      {children}
    </fieldset>
  );
}

export function Chips({ items }: { items: { id: string; label: string; remove: () => void }[] }) {
  if (!items.length) return <p className="text-muted">None yet.</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((i) => (
        <li key={i.id} className="flex items-center gap-1 rounded-full border border-rule bg-raised py-0.5 pr-1 pl-2.5 wrap-anywhere">
          {i.label}
          <RemoveButton label={i.label} onClick={i.remove} />
        </li>
      ))}
    </ul>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Remove “${label}”`} className="rounded-full p-0.5 text-muted hover:bg-paper hover:text-ink">
      <X className="size-3.5" aria-hidden />
    </button>
  );
}

function SelectField({ label, value, options, onChange }: { label: string; value: string; options: string[][]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 rounded-md border border-rule bg-raised px-2">
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onSave: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  hint?: string;
  inputMode?: "numeric";
  /** true if the text can be saved, or why not. */
  check?: (value: string) => true | string;
  /** After Enter has saved it (or found nothing to save). */
  onEnter?: () => void;
}

/** Text edited in place: saved when it loses focus or on Enter, if it changed and passes its check. Escape puts it back. */
function TextField({ label, value, onSave, multiline, placeholder, hint, inputMode, check, onEnter }: TextFieldProps) {
  const id = useId();
  // Escape put it back: the blur as it goes mustn't save what was typed.
  const cancelled = useRef(false);
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [problem, setProblem] = useState<string>();
  // Take the saved value when it changes from outside (another editor, a reload).
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
    setProblem(undefined);
  }
  /** Whether it's saved (or unchanged). */
  const save = (): boolean => {
    if (cancelled.current) return true;
    const v = draft.trim();
    if (v === value) {
      setProblem(undefined);
      return true;
    }
    const ok = check?.(v) ?? true;
    if (ok !== true) {
      setProblem(ok);
      return false;
    }
    setProblem(undefined);
    onSave(v);
    return true;
  };
  const common = {
    id,
    value: draft,
    placeholder,
    "aria-invalid": problem ? true : undefined,
    "aria-describedby": problem || hint ? `${id}-note` : undefined,
    onChange: (e: { target: { value: string } }) => {
      cancelled.current = false;
      setDraft(e.target.value);
    },
    onBlur: () => void save(),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (save()) onEnter?.();
      }
      if (e.key === "Escape") {
        cancelled.current = true;
        setDraft(value);
        setProblem(undefined);
      }
    },
    className: "w-full rounded-md border border-rule bg-raised px-2 py-1 aria-invalid:border-danger",
  };
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      {multiline ? <textarea rows={3} {...common} /> : <input inputMode={inputMode} {...common} className={`${common.className} h-8`} />}
      {(problem || hint) && (
        <p id={`${id}-note`} className={problem ? "text-xs text-danger" : "text-xs text-muted"}>
          {problem ?? hint}
        </p>
      )}
    </div>
  );
}
