import { countWords, entryIds, levelOf, outerSections, pieceLevel, pieceValues, readFields, pieceSections, statusWord, textValue, vocabulary, type Book, type FieldDef, type Piece } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { GripVertical } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Link } from "react-router";
import { keys } from "../api.ts";
import { cn } from "../ui/cn.ts";
import { useAddInPlace } from "./add-in-place.tsx";
import { chapterTitle } from "./navigation.tsx";
import { useNotice } from "./notice.tsx";
import { dropMove, useStructure } from "./structure.ts";
import { useBookKind } from "./kind.ts";
import type { Workspace } from "./workspace.ts";

const number = new Intl.NumberFormat();

/**
 * The book as an outline: every scene in reading order under its part and chapter, with synopsis,
 * status, point of view, people, plotlines and words. Synopsis and status are edited in place; rows
 * move with Alt+Up/Down on their handle, or by dragging it.
 */
/** Outline as a table: every scene in reading order, with its synopsis and status edited in place. */
export function OutlineTable({ novelId, novel, workspace }: { novelId: string; novel: Book; workspace: Workspace }) {
  const structure = useStructure(novelId, novel, workspace);
  const adding = useAddInPlace(novel, structure);
  const dragging = useRef<string | undefined>(undefined);
  const [drop, setDrop] = useState<{ id: string; after: boolean }>();
  const name = (id: string | undefined) => novel.entities.find((e) => e.id === id)?.name;
  const w = vocabulary(novel.kind);

  const edit = useSceneEdit(novelId, workspace);
  // Where a level of its own has values (D23, a session's), its sections are rows of their own, with
  // their pieces under them or folded away (#219).
  const inner = levelOf(novel.kind, pieceLevel(novel));
  const withValues = !!(inner.statuses?.length || inner.fields?.length);
  const [only, setOnly] = useState(false);
  const shownMode = withValues && only;
  // A piece moved to another section, and where it came from, said beside it until it moves again.
  const [cameFrom, setCameFrom] = useState<ReadonlyMap<string, { from: string; title: string }>>(new Map());
  const noteMove = (id: string) => {
    const was = novel.allPieces.find((p) => p.id === id)?.sectionId;
    const section = was ? novel.allSections.find((x) => x.id === was) : undefined;
    if (section) setCameFrom((m) => new Map([...m, [id, { from: section.id, title: chapterTitle(novel, section) }]]));
  };
  const moveTo = (scene: Piece, to: string) => {
    const target = novel.allSections.find((x) => x.id === to);
    if (!target) return;
    noteMove(scene.id);
    void structure.move(scene.id, target.childIds.length, to);
  };

  // A row moved by keyboard keeps focus, even when it lands in another chapter (a new element)
  // after the model reloads: focus left on nothing goes back to its handle.
  const refocus = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = refocus.current;
    if (id && (document.activeElement === document.body || !document.activeElement?.isConnected)) document.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus();
  }, [novel]);

  const onHandleKey = (e: KeyboardEvent, scene: Piece) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    refocus.current = scene.id;
    noteMove(scene.id);
    const handle = e.currentTarget as HTMLElement;
    void Promise.resolve(structure.step(scene.id, e.key === "ArrowUp" ? -1 : 1)).then(() =>
      requestAnimationFrame(() => (document.querySelector<HTMLElement>(`[data-handle="${scene.id}"]`) ?? handle).focus()),
    );
  };

  const onDragOver = (e: DragEvent, scene: Piece) => {
    if (!dragging.current || dragging.current === scene.id) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    setDrop({ id: scene.id, after: e.clientY > rect.top + rect.height / 2 });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const id = dragging.current;
    const target = drop;
    dragging.current = undefined;
    setDrop(undefined);
    const move = id && target ? dropMove(novel, id, target.id, target.after) : undefined;
    if (id && move) {
      noteMove(id);
      void structure.move(id, move.index, move.to);
    }
  };

  // The kind's fields it shows as columns (a novel's point of view, characters and plotlines).
  const columns = readFields(novel.kind).filter((f) => f.outline?.column);
  const cell = (f: FieldDef, scene: Piece) => {
    const value = pieceValues(novel, scene)[f.key];
    return f.type.kind === "text" ? textValue(value) : entryIds(f, value).map(name).filter(Boolean).join(", ");
  };
  const span = 5 + columns.length;
  const groups = pieceSections(novel).map((c) => ({
    chapter: c,
    part: outerSections(novel).find((p) => p.id === c.parentId),
    scenes: c.childIds.map((id) => novel.allPieces.find((s) => s.id === id)).filter((s): s is Piece => s !== undefined),
  }));

  const sectionsWord = vocabulary(novel.kind).level(inner.key);
  return (
    <div className="grid gap-4">
      {withValues && (
        <div role="radiogroup" aria-label={`Show ${w.piece.many}`} className="flex gap-1 text-sm">
          {([
            [false, `With ${w.piece.many}`],
            [true, `${sectionsWord.Many} only`],
          ] as const).map(([value, label]) => (
            <label key={label} className={cn("flex cursor-pointer items-center gap-1.5 rounded-md border border-rule px-2.5 py-1 max-md:min-h-11", only === value && "bg-raised font-medium")}>
              <input type="radio" name="outline-pieces" checked={only === value} onChange={() => setOnly(value)} />
              {label}
            </label>
          ))}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <caption className="sr-only">
            Every {w.piece.one} in reading order, by {w.level(pieceLevel(novel)).one}
          </caption>
          <thead>
            <tr className="border-b border-rule text-left text-xs text-muted">
              <th scope="col" className="w-8 py-2">
                <span className="sr-only">Move</span>
              </th>
              <th scope="col" className="w-48 py-2 pr-3 font-medium">
                {w.piece.One}
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Synopsis
              </th>
              <th scope="col" className="w-28 py-2 pr-3 font-medium">
                Status
              </th>
              {columns.map((f) => (
                <th key={f.key} scope="col" className={cn("py-2 pr-3 font-medium", f.type.kind === "entity" ? "w-28" : "w-40")}>
                  {f.label}
                </th>
              ))}
              <th scope="col" className="w-16 py-2 text-right font-medium">
                Words
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ chapter, part, scenes }, i) => (
              <Fragment key={chapter.id}>
                {part && part.id !== groups[i - 1]?.part?.id && (
                  <tr>
                    <th scope="colgroup" colSpan={span} className="pt-5 pb-1 text-left text-xs font-semibold tracking-wide text-muted uppercase">
                      {part.title}
                    </th>
                  </tr>
                )}
                {withValues ? (
                  <tr className="border-b border-rule align-top">
                    <td />
                    <th scope="rowgroup" className="pt-3 pb-1 pr-3 text-left font-semibold">
                      <Link to={`/novels/${novelId}/chapter/${chapter.id}`} className="underline-offset-2 hover:underline">
                        {chapterTitle(novel, chapter)}
                      </Link>
                    </th>
                    <td className="pt-3 pr-3 text-muted">{chapter.synopsis ?? ""}</td>
                    <td className="pt-3 pr-3">{inner.statuses?.find((x) => x.key === chapter.status)?.label ?? ""}</td>
                    {columns.map((f) => (
                      <td key={f.key} className="pt-3 pr-3 text-muted">
                        {/* A text is its piece's own: only a section's entries add up. */}
                        {f.type.kind === "text" ? "" : [...new Set(scenes.flatMap((sc) => entryIds(f, pieceValues(novel, sc)[f.key])))].map(name).filter(Boolean).join(", ") || "—"}
                      </td>
                    ))}
                    <td className="pt-3 text-right text-muted tabular-nums">{number.format(scenes.reduce((n, sc) => n + countWords(sc.body), 0))}</td>
                  </tr>
                ) : (
                  <tr>
                    <th scope="colgroup" colSpan={span} className="pt-3 pb-1 text-left font-semibold">
                      <Link to={`/novels/${novelId}/chapter/${chapter.id}`} className="underline-offset-2 hover:underline">
                        {chapterTitle(novel, chapter)}
                      </Link>
                    </th>
                  </tr>
                )}
                {!shownMode && scenes.map((scene) => (
                  <tr
                    key={scene.id}
                    onDragOver={(e) => onDragOver(e, scene)}
                    onDrop={onDrop}
                    className={cn(
                      "border-b border-rule align-top",
                      drop?.id === scene.id && (drop.after ? "shadow-[inset_0_-2px_0_var(--ghw-accent)]" : "shadow-[inset_0_2px_0_var(--ghw-accent)]"),
                    )}
                  >
                    <td className="py-2">
                      <button
                        type="button"
                        data-handle={scene.id}
                        draggable
                        onDragStart={(e) => {
                          dragging.current = scene.id;
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", scene.title);
                        }}
                        onDragEnd={() => {
                          dragging.current = undefined;
                          setDrop(undefined);
                        }}
                        onKeyDown={(e) => onHandleKey(e, scene)}
                        aria-label={`Move “${scene.title}”`}
                        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                        className="cursor-grab rounded p-0.5 text-muted hover:bg-panel"
                      >
                        <GripVertical className="size-4" aria-hidden />
                      </button>
                    </td>
                    <td className={cn("py-2 pr-3", withValues && "pl-4")}>
                      <Link to={`/novels/${novelId}/scene/${scene.id}`} className="font-medium underline-offset-2 hover:underline">
                        {scene.title}
                      </Link>
                      {cameFrom.get(scene.id) && cameFrom.get(scene.id)!.from !== scene.sectionId && <span className="block text-[13px] text-muted">Moved from {cameFrom.get(scene.id)!.title}</span>}
                      {withValues && pieceSections(novel).length > 1 && (
                        <select
                          aria-label={`Move “${scene.title}” to…`}
                          value=""
                          onChange={(e) => e.target.value && moveTo(scene, e.target.value)}
                          className="mt-1 block h-7 max-w-full rounded-md border border-rule bg-raised px-1 text-[13px] max-md:h-11"
                        >
                          <option value="">Move to…</option>
                          {pieceSections(novel)
                            .filter((x) => x.id !== scene.sectionId)
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {chapterTitle(novel, x)}
                              </option>
                            ))}
                        </select>
                      )}
                    </td>
                    <td className="py-1 pr-3">
                      <Synopsis scene={scene} onSave={(v) => void edit(scene, "synopsis", v)} />
                    </td>
                    <td className="py-1 pr-3">
                      <StatusSelect scene={scene} onChange={(v) => void edit(scene, "status", v)} />
                    </td>
                    {columns.map((f) => (
                      <td key={f.key} className="py-2 pr-3">
                        {cell(f, scene) || <span className="text-muted">—</span>}
                      </td>
                    ))}
                    <td className="py-2 text-right tabular-nums">{number.format(countWords(scene.body))}</td>
                  </tr>
                ))}
                {!novel.kind.piece.madeByDate && !shownMode && (
                  <tr>
                    <td colSpan={span} className="py-1">
                      {adding.piece(chapter)}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {adding.sections()}
    </div>
  );
}

/** Change a scene's synopsis or status in its front matter, then reload the book; a failure says so. */
export function useSceneEdit(novelId: string, workspace: Workspace) {
  const queryClient = useQueryClient();
  const show = useNotice((s) => s.show);
  return async (scene: Piece, key: "synopsis" | "status", value: string) => {
    try {
      await workspace.editFrontMatter(scene.file, [value ? { path: [key], value } : { path: [key], remove: true }]);
      await workspace.autosave.flush();
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
    } catch (e) {
      show({ message: `Couldn't save the ${key}: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
}

/** A scene's status, chosen in place. */
export function StatusSelect({ scene, onChange }: { scene: Piece; onChange: (status: string) => void }) {
  const kind = useBookKind();
  return (
    <select aria-label={`Status of “${scene.title}”`} value={scene.status} onChange={(e) => onChange(e.target.value)} className="h-8 w-full rounded-md border border-rule bg-raised px-1.5">
      {kind.statuses.map(({ key: s }) => (
        <option key={s} value={s}>
          {statusWord(kind, s)}
        </option>
      ))}
    </select>
  );
}

/** The synopsis, editable in place: saved when it loses focus, or on Enter. */
export function Synopsis({ scene, onSave }: { scene: Piece; onSave: (value: string) => void }) {
  const [value, setValue] = useState(scene.synopsis ?? "");
  const [seen, setSeen] = useState(scene.synopsis ?? "");
  // Take the saved value when it changes from outside (another editor, a reload).
  if ((scene.synopsis ?? "") !== seen) {
    setSeen(scene.synopsis ?? "");
    setValue(scene.synopsis ?? "");
  }
  const save = () => value.trim() !== (scene.synopsis ?? "") && onSave(value.trim());
  return (
    <textarea
      aria-label={`Synopsis of “${scene.title}”`}
      value={value}
      rows={2}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          save();
        }
        if (e.key === "Escape") setValue(scene.synopsis ?? "");
      }}
      placeholder="Add a synopsis"
      className="w-full resize-none rounded-md border border-transparent focus:resize-y bg-transparent px-1.5 py-1 hover:border-rule focus:border-rule focus:bg-raised"
    />
  );
}
