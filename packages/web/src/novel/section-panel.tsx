import { editYaml, entriesOf, entryIds, levelOf, pieceLevel, storyTimeValue, textValue, vocabulary, type Book, type FieldDef, type Piece, type Section, type YamlEdit } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, Pencil } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useCommands } from "../commands.ts";
import { api, keys } from "../api.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Picker } from "../ui/picker.tsx";
import { AddInPlace } from "./add-in-place.tsx";
import { useNotice } from "./notice.tsx";
import { toolsForDate } from "./scene-details.tsx";
import { dropMove, type useStructure } from "./structure.ts";
import type { Workspace } from "./workspace.ts";

/*
 * A section's page above its text, where its level has a status or fields of its own (D23, #217): a
 * session's status, day and party, and everything its scenes name; then its pieces in order, each
 * with its number, title, status and who and where, folded or unfolded, moved by Alt+Up and Alt+Down
 * or by dragging, and a new one added in place. When every piece is as far as the level's last status
 * (a session's scenes played or skipped), it offers to give the section that status: never unasked.
 */

/** The fields a section's level declares, if any: what makes its page more than its text. */
export const sectionLevel = (novel: Book, section: Section) => {
  const level = levelOf(novel.kind, section.level);
  return level.statuses?.length || level.fields?.length ? level : undefined;
};

/** Edit a section's _<level>.yaml in place, refused (and tried once more) if it changed on disk underneath. */
async function editSectionFile(novelId: string, path: string, edits: YamlEdit[]): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { content, hash } = await api.readFile(novelId, path);
    const result = await api.writeFile(novelId, path, editYaml(content, edits), hash);
    if (result.ok) return;
  }
  throw new Error(`“${path}” keeps changing on disk; try again.`);
}

interface Props {
  novelId: string;
  novel: Book;
  workspace: Workspace;
  section: Section;
  structure: ReturnType<typeof useStructure>;
  /** The pieces whose text is folded away. */
  folded: ReadonlySet<string>;
  onFold: (id: string, fold: boolean) => void;
}

export function SectionPanel({ novelId, novel, workspace, section, structure, folded, onFold }: Props) {
  const level = sectionLevel(novel, section);
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const ids = useId();
  const [said, setSaid] = useState("");
  const [dragging, setDragging] = useState<string>();
  const [drop, setDrop] = useState<{ id: string; after: boolean }>();
  const navigate = useNavigate();
  useCommands(
    () => (level?.play && level.key === pieceLevel(novel) ? [{ id: "section.table", title: `${level.play.label}: ${section.title}`, group: vocabulary(novel.kind).level(level.key).One, run: () => void navigate(`/novels/${novelId}/table/${section.id}`) }] : []),
    [level, section.id, section.title],
  );
  if (!level || level.key !== pieceLevel(novel)) return null;
  const w = vocabulary(novel.kind);
  const levelWords = w.level(level.key);
  const pieces = section.childIds.map((id) => novel.allPieces.find((p) => p.id === id)).filter((p): p is Piece => !!p);
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const change = async (edits: YamlEdit[], told: string) => {
    try {
      await editSectionFile(novelId, section.file, edits);
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      setSaid(told);
    } catch (e) {
      show({ message: `Couldn't change the ${levelWords.one}: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const statusLabel = (key: string | undefined) => level.statuses?.find((s) => s.key === key)?.label ?? key ?? "";
  const pieceStatus = (key: string) => novel.kind.statuses.find((s) => s.key === key)?.label ?? key;

  // Every piece as far as the level's last status (played, or past it: skipped): the section may take it.
  const last = level.statuses?.at(-1);
  const reach = last ? novel.kind.statuses.findIndex((s) => s.key === last.key) : -1;
  const done = !!last && reach >= 0 && pieces.length > 0 && pieces.every((p) => novel.kind.statuses.findIndex((s) => s.key === p.status) >= reach);
  const offer = done && section.status !== last!.key;

  // What its pieces name, together: who's in the session and where it goes.
  const named = novel.kind.fields.flatMap((f) => {
    if (!("entityType" in f.type)) return [];
    const all = [...new Set(pieces.flatMap((p) => entryIds(f, p.fields[f.key])))];
    return all.length ? [{ label: f.label, names: all.map(name) }] : [];
  });

  return (
    // Its grids' one column no wider than the page (minmax(0, 1fr)): a long name or title wraps, and a
    // phone's page doesn't scroll sideways (#284).
    <section aria-label={`The ${levelWords.one}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border border-rule bg-panel p-3 text-sm">
      <p role="status" className="sr-only">
        {said}
      </p>
      {level.play && (
        <div className="flex flex-wrap gap-2">
          <Link to={`/novels/${novelId}/table/${section.id}`} className="inline-flex h-8 items-center rounded-md border border-rule bg-raised px-3 font-medium hover:bg-paper max-md:h-11">
            {level.play.label}
          </Link>
        </div>
      )}
      <dl className="grid grid-cols-[minmax(0,1fr)] gap-1.5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-baseline">
        {level.statuses?.length ? (
          <>
            <dt className="text-muted">
              <label htmlFor={`${ids}-status`}>{levelWords.One} status</label>
            </dt>
            <dd>
              <select
                id={`${ids}-status`}
                value={section.status ?? ""}
                onChange={(e) => void change([{ path: ["status"], value: e.target.value }], `${section.title}: ${statusLabel(e.target.value)}.`)}
                className="h-8 rounded-md border border-rule bg-raised px-2 max-md:h-11"
              >
                {level.statuses.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </dd>
          </>
        ) : null}
        {(level.fields ?? []).map((f) => (
          <SectionField key={f.key} novelId={novelId} novel={novel} section={section} field={f} onChange={(edits, told) => void change(edits, told)} />
        ))}
        {named.map((n) => (
          <div key={n.label} className="contents">
            <dt className="text-muted">{n.label}</dt>
            <dd>{n.names.join(", ")}</dd>
          </div>
        ))}
      </dl>
      {offer && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-raised p-2">
          <span>
            Every {w.piece.one} is {novel.kind.statuses.slice(reach).map((s) => s.label.toLowerCase()).join(" or ")}.
          </span>
          <Button size="sm" variant="primary" onClick={() => void change([{ path: ["status"], value: last!.key }], `${section.title} marked ${last!.label.toLowerCase()}.`)}>
            Mark {section.title} {last!.label.toLowerCase()}
          </Button>
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
        <h2 id={`${ids}-pieces`} className="text-xs font-semibold tracking-wide text-muted uppercase">
          {w.piece.Many} · {pieces.length}
        </h2>
        <ol aria-labelledby={`${ids}-pieces`} className="grid grid-cols-[minmax(0,1fr)] gap-1">
          {pieces.map((p, i) => {
            const title = p.title || `Untitled ${w.piece.one}`;
            const isFolded = folded.has(p.id);
            const who = entriesOf(novel, p).filter((id) => !(level.fields ?? []).some((f) => entryIds(f, section.fields[f.key]).includes(id)));
            return (
              <li
                key={p.id}
                aria-label={`${i + 1}. ${title}`}
                // Dropped on the upper or lower half of a row: before it or after it, as in the outline.
                onDragOver={(e) => {
                  if (!dragging || dragging === p.id) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setDrop({ id: p.id, after: e.clientY > rect.top + rect.height / 2 });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const move = dragging && drop ? dropMove(novel, dragging, drop.id, drop.after) : undefined;
                  if (dragging && move) void structure.move(dragging, move.index, move.to);
                  setDragging(undefined);
                  setDrop(undefined);
                }}
                onKeyDown={(e) => {
                  // Alt+Up and Alt+Down move the piece, wherever in its row the focus is.
                  if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                  e.preventDefault();
                  void structure.step(p.id, e.key === "ArrowUp" ? -1 : 1);
                }}
                className={cn(
                  "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-rule bg-paper px-2 py-1.5",
                  dragging === p.id && "opacity-50",
                  drop?.id === p.id && (drop.after ? "shadow-[inset_0_-2px_0_var(--ghw-accent)]" : "shadow-[inset_0_2px_0_var(--ghw-accent)]"),
                )}
              >
                {/* The handle drags, as in the outline, and takes Alt+Up and Alt+Down. A phone can't drag: it has the arrows instead. */}
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    setDragging(p.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", title);
                  }}
                  onDragEnd={() => {
                    setDragging(undefined);
                    setDrop(undefined);
                  }}
                  aria-label={`Move “${title}”`}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  title="Drag to move, or Alt+Up and Alt+Down"
                  className="shrink-0 cursor-grab rounded p-0.5 text-muted hover:bg-panel max-md:hidden"
                >
                  <GripVertical className="size-4" aria-hidden />
                </button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={!isFolded}
                  aria-label={`${isFolded ? "Unfold" : "Fold"} “${title}”`}
                  onClick={() => {
                    onFold(p.id, !isFolded);
                    setSaid(`“${title}” ${isFolded ? "unfolded" : "folded"}.`);
                  }}
                >
                  {isFolded ? <ChevronRight className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
                </Button>
                <span className="text-muted tabular-nums">{i + 1}.</span>
                <Link to={`/novels/${novelId}/scene/${p.id}`} className="min-w-0 font-medium underline decoration-rule underline-offset-[3px] hover:decoration-accent">
                  {title}
                </Link>
                <select
                  aria-label={`Status of “${title}”`}
                  value={p.status}
                  onChange={(e) => void workspace.editFrontMatter(p.file, [{ path: ["status"], value: e.target.value }]).then(() => queryClient.invalidateQueries({ queryKey: keys.novel(novelId) }), (err: unknown) => show({ message: `Couldn't change the status: ${err instanceof Error ? err.message : String(err)}` }))}
                  className="h-7 rounded-md border border-rule bg-raised px-1.5 text-[13px] max-md:h-11"
                >
                  {novel.kind.statuses.map((s) => (
                    <option key={s.key} value={s.key}>
                      {pieceStatus(s.key)}
                    </option>
                  ))}
                </select>
                <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{who.map(name).join(", ")}</span>
                <Button size="sm" variant="ghost" className="md:hidden" onClick={() => void structure.step(p.id, -1)} disabled={i === 0} aria-label={`Move “${title}” up`} title="Move up">
                  <ArrowUp className="size-4" aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" className="md:hidden" onClick={() => void structure.step(p.id, 1)} disabled={i === pieces.length - 1} aria-label={`Move “${title}” down`} title="Move down">
                  <ArrowDown className="size-4" aria-hidden />
                </Button>
              </li>
            );
          })}
        </ol>
        <AddInPlace
          label={`Add ${w.piece.a}`}
          name={`Add ${w.piece.a} to ${section.title}`}
          add={async (title) => {
            const made = await structure.createScene(section.id, title, pieces.at(-1)?.id ?? null, { stay: true });
            if (made) setSaid(`Added “${title}” to ${section.title}.`);
            return !!made;
          }}
        />
      </div>
    </section>
  );
}

/** One of a section's fields, read and changed in place: entries from a picker of their type; a time as a day or a date. */
function SectionField({ novelId, novel, section, field: f, onChange }: { novelId: string; novel: Book; section: Section; field: FieldDef; onChange: (edits: YamlEdit[], told: string) => void }) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  // A text's editor closed by a key: the blur as it goes saves nothing, and the focus returns to the pencil.
  const left = useRef(false);
  const back = useRef(false);
  const pencil = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (editing || !back.current) return;
    back.current = false;
    pencil.current?.focus();
  }, [editing]);
  const value = section.fields[f.key];
  let shown: ReactNode;
  let editor: ReactNode;
  if (f.type.kind === "entities" || f.type.kind === "entity") {
    const type = f.type.entityType;
    const chosen = entryIds(f, value);
    const items = novel.entities.filter((e) => e.type === type).sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ value: e.id, label: e.name, keywords: e.aliases }));
    shown = chosen.map((x) => novel.entities.find((e) => e.id === x)?.name ?? x).join(", ") || <span className="text-muted">None yet</span>;
    editor =
      f.type.kind === "entities" ? (
        <Picker
          label={f.label}
          hideLabel
          items={items}
          value={undefined}
          chosen={chosen}
          onChange={(v) => {
            if (!v) return;
            const next = chosen.includes(v) ? chosen.filter((x) => x !== v) : [...chosen, v];
            onChange([next.length ? { path: [f.key], value: next } : { path: [f.key], remove: true }], `${f.label}: ${next.map((x) => novel.entities.find((e) => e.id === x)?.name ?? x).join(", ") || "none"}.`);
          }}
          placeholder={chosen.length ? `${chosen.length} chosen` : "Choose…"}
        />
      ) : (
        <Picker label={f.label} hideLabel items={items} value={chosen[0]} onChange={(v) => onChange([v ? { path: [f.key], value: v } : { path: [f.key], remove: true }], `${f.label} set.`)} placeholder="Choose…" allowNone />
      );
  } else if (f.type.kind === "story-time") {
    const t = storyTimeValue(value);
    const text = !t ? "" : "at" in t ? t.at : `${t.day}`;
    shown = !t ? <span className="text-muted">Not set</span> : "at" in t ? t.at : `Day ${t.day}${t.time ? `, ${t.time}` : ""}`;
    editor = (
      <input
        id={id}
        aria-label={`${f.label}: a day's number, or a date`}
        defaultValue={text}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Escape") setEditing(false);
          if (e.key !== "Enter") return;
          e.preventDefault();
          const v = e.currentTarget.value.trim();
          setEditing(false);
          // As it was: a year alone (D31) isn't made a day of the same number.
          if (v === text) return;
          const next = !v ? undefined : /^\d+$/.test(v) ? { day: Number(v) } : { at: v };
          onChange([next ? { path: [f.key], value: next } : { path: [f.key], remove: true }], `${f.label}: ${v || "not set"}.`);
          if (next?.at !== undefined) toolsForDate(novelId, next.at);
        }}
        className="h-8 w-40 rounded-md border border-rule bg-raised px-2"
      />
    );
  } else if (f.type.kind === "text") {
    const text = textValue(value);
    shown = text || <span className="text-muted">Not set</span>;
    const save = (v: string) => {
      setEditing(false);
      if (v !== text) onChange([v ? { path: [f.key], value: v } : { path: [f.key], remove: true }], `${f.label}: ${v || "not set"}.`);
    };
    editor = (
      <input
        aria-label={f.label}
        defaultValue={text}
        autoFocus
        // Leaving it saves it, as the piece's card does: only Escape puts it back.
        onBlur={(e) => !left.current && save(e.currentTarget.value.trim())}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== "Escape") return;
          e.preventDefault();
          left.current = true;
          back.current = true;
          if (e.key === "Enter") save(e.currentTarget.value.trim());
          else setEditing(false);
        }}
        className="h-8 w-56 max-w-full rounded-md border border-rule bg-raised px-2 max-md:h-11"
      />
    );
  } else return null;
  const inPlace = f.type.kind === "story-time" || f.type.kind === "text";
  const label = f.type.kind === "story-time" ? "Day" : f.label;
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-2">
        {editing || !inPlace ? null : <span>{shown}</span>}
        {inPlace ? (
          editing ? (
            editor
          ) : (
            // The app's pencil, as on an entry's profile: edits it in place.
            <button
              ref={pencil}
              type="button"
              onClick={() => {
                left.current = false;
                setEditing(true);
              }}
              aria-label={`Edit the ${label.toLowerCase()}`}
              title="Edit"
              className="shrink-0 rounded p-1 text-muted hover:bg-paper hover:text-ink max-md:p-3"
            >
              <Pencil className="size-3.5" aria-hidden />
            </button>
          )
        ) : (
          // The picker, then who's chosen under it.
          <div className="grid gap-1">
            {editor}
            <span className="text-[13px] text-muted">{shown}</span>
          </div>
        )}
      </dd>
    </>
  );
}
