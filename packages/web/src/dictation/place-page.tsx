import type { LibraryEntry } from "@writer/client";
import { listedOrder, pieceSections, vocabulary, type Book, type Piece } from "@writer/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { api, keys } from "../api.ts";
import { desktop, useOpenNovel } from "../desktop.ts";
import { Shell } from "../layout.tsx";
import { webModulesByIds, type PlaceTarget } from "../modules.tsx";
import { NotePicker } from "../share/save-to-writer.tsx";
import { taskTitle } from "../tasks/lists.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { dictationKeys, forgetDictation } from "./dictations.ts";
import { addToNote, addToPiece, addToTask, bookNow, type Where } from "./place.ts";
import { taskOf, titleOffered } from "./to-do.ts";

/**
 * Where a dictation goes (#254, #259): a book on the shelf, the one used last first; then a place in
 * it, in its kind's own words: the places its modules offer (Today's entry, in a journal), a piece
 * at its start or end, a new piece in a section, a new note or the end of one, a new task or the end
 * of an open one (#478). The main button says
 * the whole of what it will do. Placed, the dictation is deleted from the device only once the book's
 * file has its words (D25); Leave it for later keeps it waiting on the shelf.
 */
export function PlacePage() {
  const { id = "" } = useParams<{ id: string }>();
  const dictation = useQuery({ queryKey: dictationKeys.one(id), queryFn: () => api.dictations.read(id), staleTime: Infinity, gcTime: 0 });
  const library = useQuery({ queryKey: keys.library, queryFn: api.library });
  return (
    <Shell title="Place the dictation">
      <h1 className="text-2xl font-semibold">Where do these words go?</h1>
      {dictation.isError || library.isError ? (
        <ErrorAlert title="Couldn't open the dictation">{(dictation.error ?? library.error)!.message}</ErrorAlert>
      ) : dictation.data && library.data ? (
        <Picker id={id} text={dictation.data.text} books={library.data.novels} />
      ) : (
        <p className="mt-4 text-muted" role="status">
          Opening the dictation…
        </p>
      )}
    </Shell>
  );
}

type Kind = { kind: "module"; target: PlaceTarget } | { kind: "piece" } | { kind: "new-piece" } | { kind: "new-note" } | { kind: "note" } | { kind: "new-task" } | { kind: "task" };

const FIELD = "min-h-10 w-full rounded-md border border-rule bg-raised px-3 text-ink";

function Picker({ id, text, books }: { id: string; text: string; books: LibraryEntry[] }) {
  const navigate = useNavigate();
  const openNovel = useOpenNovel();
  const queryClient = useQueryClient();
  const ids = { book: useId(), place: useId(), piece: useId(), where: useId(), section: useId(), title: useId(), search: useId(), notes: useId(), taskTitle: useId(), task: useId() };
  // The book used last comes first: the shelf lists them so.
  const [bookId, setBookId] = useState(books[0]?.id);
  const entry = books.find((b) => b.id === bookId);
  const book = useQuery({ queryKey: keys.novel(bookId ?? ""), enabled: !!bookId, queryFn: () => api.novel<Book>(bookId!) });
  const novel = book.data?.novel;
  const w = novel ? vocabulary(novel.kind) : undefined;
  const targets = useMemo(() => webModulesByIds(entry?.modules ?? []).flatMap((m) => m.placeTargets ?? []), [entry]);
  const sections = useMemo(() => (novel ? listedOrder(novel, pieceSections(novel)) : []), [novel]);
  // Open tasks, those due first, as they come.
  const tasks = useMemo(() => (novel?.tasks ?? []).filter((t) => t.status === "open").sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9") || taskTitle(a).localeCompare(taskTitle(b))), [novel]);
  const canMake = !!novel && !novel.kind.piece.madeByDate && sections.length > 0;
  const places: Kind[] = [...targets.map((target): Kind => ({ kind: "module", target })), ...(novel?.pieces.length ? [{ kind: "piece" } as const] : []), ...(canMake ? [{ kind: "new-piece" } as const] : []), { kind: "new-note" }, ...(novel?.notes.length ? [{ kind: "note" } as const] : []), { kind: "new-task" }, ...(tasks.length ? [{ kind: "task" } as const] : [])];
  const [placeKey, setPlaceKey] = useState<string>();
  const place = places.find((p) => key(p) === placeKey) ?? places[0];
  // A new book: its first place, and nothing chosen in the last.
  useEffect(() => setPlaceKey(undefined), [bookId]);
  const [pieceId, setPieceId] = useState<string>();
  const [where, setWhere] = useState<Where | "choose">("end");
  const [sectionId, setSectionId] = useState<string>();
  const [title, setTitle] = useState("");
  const [noteId, setNoteId] = useState<string>();
  const [taskName, setTaskName] = useState(() => titleOffered(text));
  const [taskId, setTaskId] = useState<string>();
  const [query, setQuery] = useState("");
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState<string>();

  const pieces = useMemo(() => (novel ? listedOrder(novel, novel.pieces.filter((p) => p.position >= 0)) : []), [novel]);
  const q = query.trim().toLowerCase();
  const shown = (q ? pieces.filter((p) => p.title.toLowerCase().includes(q)) : pieces).slice(0, 60);
  const piece = pieces.find((p) => p.id === pieceId);
  const tasksShown = q ? tasks.filter((t) => taskTitle(t).toLowerCase().includes(q)) : tasks;
  const task = tasks.find((t) => t.id === taskId);
  const section = sections.find((s) => s.id === (sectionId ?? sections.at(-1)?.id)) ?? sections.at(-1);

  const label = (p: Kind): string => {
    if (!w) return "";
    if (p.kind === "module") return p.target.label(w);
    if (p.kind === "piece") return `In ${w.piece.a}`;
    if (p.kind === "new-piece") return `A new ${w.piece.one}`;
    if (p.kind === "new-note") return "A new note";
    if (p.kind === "new-task") return `A new ${w.task.one}`;
    if (p.kind === "task") return `Add to ${w.task.a}`;
    return "Add to a note";
  };
  const named = (p: Piece) => `‘${p.title || `Untitled ${w?.piece.one}`}’`;
  const action = (): string => {
    if (!w || !place) return "Place";
    if (place.kind === "module") return `Add to ${place.target.label(w).replace(/^T/, "t")}`;
    if (place.kind === "piece") return !piece ? `Choose ${w.piece.a}` : where === "choose" ? `Open ${named(piece)} to choose the place` : `Add to the ${where} of ${named(piece)}`;
    if (place.kind === "new-piece") return `Make a new ${w.piece.one}${section?.title ? ` in ‘${section.title}’` : ""}`;
    if (place.kind === "new-note") return "Make a new note of it";
    if (place.kind === "new-task") return `Make a new ${w.task.one}`;
    if (place.kind === "task") return task ? `Add to the end of ‘${taskTitle(task)}’` : `Choose the ${w.task.one}`;
    const note = novel?.notes.find((n) => n.id === noteId);
    return note ? `Add to the end of the note ‘${note.title}’` : "Choose the note";
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!bookId || !novel || !w || !place || placing) return;
    if (place.kind === "piece" && !piece) return setProblem(`Choose the ${w.piece.one} the words go in.`);
    if (place.kind === "note" && !noteId) return setProblem("Choose the note the words go in.");
    if (place.kind === "task" && !task) return setProblem(`Choose the ${w.task.one} the words go in.`);
    if (place.kind === "new-piece" && !title.trim()) return setProblem(`Give the new ${w.piece.one} a title.`);
    setProblem(undefined);
    setPlacing(true);
    try {
      let open: string;
      let said: string;
      if (place.kind === "module") {
        const made = await place.target.piece(bookId);
        await addToPiece(bookId, made, text, "end");
        open = `scene/${made}`;
        said = `Added to ${place.target.label(w).replace(/^T/, "t")} in ${entry!.title}.`;
      } else if (place.kind === "piece" && where === "choose") {
        // The writer puts the caret where the words go, in the piece itself (placing-bar.tsx).
        openNovel(bookId, `scene/${piece!.id}?placing=${encodeURIComponent(id)}`);
        // In the desktop app the book has a window of its own: this one goes back to the shelf.
        if (desktop) void navigate("/", { state: { said: `Choose the place in ${named(piece!)}, in its window.` } });
        return;
      } else if (place.kind === "piece") {
        await addToPiece(bookId, piece!.id, text, where as Where);
        open = `scene/${piece!.id}`;
        said = `Added to the ${where} of ${named(piece!)} in ${entry!.title}.`;
      } else if (place.kind === "new-piece") {
        const { id: made } = await api.manuscript.createScene(bookId, section!.id, title.trim());
        // Its file, now the engine has it.
        if (!(await bookNow(bookId)).pieces.some((p) => p.id === made)) throw new Error(`The new ${w.piece.one} isn't there.`);
        await addToPiece(bookId, made, text, "end");
        open = `scene/${made}`;
        said = `Made the ${w.piece.one} ‘${title.trim()}’ in ${entry!.title}.`;
      } else if (place.kind === "new-note") {
        const { id: made } = await api.notes.create(bookId, { note: text.trim() });
        open = `note/${made}`;
        said = `Made a new note in ${entry!.title}.`;
      } else if (place.kind === "new-task") {
        const { id: made } = await api.tasks.create(bookId, taskOf(text, taskName));
        open = `tasks/${made}`;
        said = `Made a new ${w.task.one} in ${entry!.title}.`;
      } else if (place.kind === "task") {
        await addToTask(bookId, task!.id, text);
        open = `tasks/${task!.id}`;
        said = `Added to the end of ‘${taskTitle(task!)}’ in ${entry!.title}.`;
      } else {
        await addToNote(bookId, noteId!, text);
        open = `note/${noteId}`;
        said = `Added to the end of the note in ${entry!.title}.`;
      }
      // The book has the words: only now does the device let them go (D25).
      await api.dictations.remove(id).catch(() => {});
      await Promise.all([forgetDictation(queryClient), queryClient.invalidateQueries({ queryKey: keys.novel(bookId) }), queryClient.invalidateQueries({ queryKey: ["tasks"] })]);
      void navigate("/", { state: { said, open: { book: bookId, path: open } } });
    } catch (err) {
      setProblem(`The words weren't placed, and they're still kept: ${err instanceof Error ? err.message : String(err)}`);
      setPlacing(false);
    }
  };

  if (!books.length)
    return (
      <div className="mt-4 grid gap-3">
        <p>There's no book on the shelf to put these words in yet. They're kept on this device until there is.</p>
        <Button className="w-fit" onClick={() => void navigate("/")}>
          Back to the shelf
        </Button>
      </div>
    );

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-5" aria-describedby={problem ? `${ids.place}-problem` : undefined}>
      <p className="text-sm text-muted">
        {countText(text)} · <q className="font-[family-name:var(--ghw-prose-font)] italic">{opening(text)}</q>
      </p>
      <div className="grid gap-5 md:grid-cols-[14rem_minmax(0,1fr)]">
        <fieldset className="grid content-start gap-1">
          <legend className="mb-1 text-sm font-medium">Book</legend>
          {books.map((b, i) => (
            <label key={b.id} className={cn("flex min-h-10 cursor-pointer items-start gap-2 rounded-md px-2 py-1.5", b.id === bookId && "bg-accent-soft ring-1 ring-accent")}>
              <input type="radio" name={ids.book} checked={b.id === bookId} onChange={() => setBookId(b.id)} className="mt-1 size-4" />
              <span>
                {b.title}
                {i === 0 && <span className="block text-xs text-muted">Used last</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid content-start gap-4">
          {book.isError ? (
            <ErrorAlert title="Couldn't open the book">{book.error.message}</ErrorAlert>
          ) : !novel || !w ? (
            <p className="text-muted" role="status">
              Opening the book…
            </p>
          ) : (
            <>
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-1 text-sm font-medium">Where in {entry?.title}</legend>
                {places.map((p) => (
                  <label key={key(p)} className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm", place && key(place) === key(p) ? "border-accent bg-accent-soft font-medium" : "border-rule")}>
                    <input type="radio" name={ids.place} checked={!!place && key(place) === key(p)} onChange={() => setPlaceKey(key(p))} className="size-4" />
                    {label(p)}
                  </label>
                ))}
              </fieldset>

              {place?.kind === "piece" && (
                <>
                  <div className="grid gap-1">
                    <label htmlFor={ids.search} className="text-sm font-medium">
                      Search the {w.piece.many}
                    </label>
                    <input id={ids.search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={FIELD} />
                  </div>
                  <fieldset className="grid max-h-72 gap-0.5 overflow-y-auto rounded-md border border-rule p-1">
                    <legend className="sr-only">The {w.piece.one}</legend>
                    {shown.map((p) => (
                      <label key={p.id} className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded px-2 text-sm", p.id === pieceId && "bg-accent-soft")}>
                        <input type="radio" name={ids.piece} checked={p.id === pieceId} onChange={() => setPieceId(p.id)} className="size-4" />
                        <span className="truncate">{p.title || `Untitled ${w.piece.one}`}</span>
                        {p.sectionId && <span className="ml-auto shrink-0 text-xs text-muted">{novel.sections.find((s) => s.id === p.sectionId)?.title}</span>}
                      </label>
                    ))}
                    {!shown.length && <p className="px-2 py-1 text-sm text-muted">No {w.piece.one} matches.</p>}
                  </fieldset>
                  <fieldset className="flex flex-wrap gap-2">
                    <legend className="mb-1 text-sm font-medium">Where in the {w.piece.one}</legend>
                    {(["start", "end", "choose"] as const).map((at) => (
                      <label key={at} className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm", where === at ? "border-accent bg-accent-soft font-medium" : "border-rule")}>
                        <input type="radio" name={ids.where} checked={where === at} onChange={() => setWhere(at)} className="size-4" />
                        {at === "choose" ? "At a place I choose…" : `At the ${at}`}
                      </label>
                    ))}
                  </fieldset>
                </>
              )}

              {place?.kind === "new-piece" && (
                <>
                  <div className="grid gap-1">
                    <label htmlFor={ids.section} className="text-sm font-medium">
                      In the {w.level(section?.level ?? "").one}
                    </label>
                    <select id={ids.section} value={section?.id} onChange={(e) => setSectionId(e.target.value)} className={FIELD}>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title || `Untitled ${w.level(s.level).one}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-1">
                    <label htmlFor={ids.title} className="text-sm font-medium">
                      The new {w.piece.one}'s title
                    </label>
                    <input id={ids.title} value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} />
                  </div>
                </>
              )}

              {place?.kind === "new-task" && (
                <div className="grid gap-1">
                  <label htmlFor={ids.taskTitle} className="text-sm font-medium">
                    The new {w.task.one}'s title
                  </label>
                  <input id={ids.taskTitle} value={taskName} onChange={(e) => setTaskName(e.target.value)} className={FIELD} />
                  {taskOf(text, taskName).body && <p className="text-sm text-muted">All the words go in its details.</p>}
                </div>
              )}

              {place?.kind === "task" && (
                <>
                  <div className="grid gap-1">
                    <label htmlFor={ids.search} className="text-sm font-medium">
                      Search {w.task.Many}
                    </label>
                    <input id={ids.search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={FIELD} />
                  </div>
                  <fieldset className="grid max-h-72 gap-0.5 overflow-y-auto rounded-md border border-rule p-1">
                    <legend className="sr-only">The {w.task.one}</legend>
                    {tasksShown.map((t) => (
                      <label key={t.id} className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded px-2 text-sm", t.id === taskId && "bg-accent-soft")}>
                        <input type="radio" name={ids.task} checked={t.id === taskId} onChange={() => setTaskId(t.id)} className="size-4" />
                        <span className="truncate">{taskTitle(t)}</span>
                      </label>
                    ))}
                    {!tasksShown.length && <p className="px-2 py-1 text-sm text-muted">No {w.task.one} matches.</p>}
                  </fieldset>
                </>
              )}

              {place?.kind === "note" && bookId && <NotePicker bookId={bookId} value={noteId} onChange={setNoteId} searchId={ids.search} listId={ids.notes} />}
            </>
          )}
        </div>
      </div>
      {problem && (
        <p id={`${ids.place}-problem`} role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t border-rule pt-4">
        <Button variant="ghost" onClick={() => void navigate("/", { state: { said: "The dictation is waiting to be placed." } })}>
          Leave it for later
        </Button>
        <Button type="submit" variant="primary" disabled={placing || !novel}>
          {placing ? "Placing…" : action()}
        </Button>
      </div>
    </form>
  );
}

const key = (p: Kind) => (p.kind === "module" ? `module:${p.target.key}` : p.kind);

const countText = (text: string) => {
  const n = text.split(/\s+/).filter(Boolean).length;
  return `${n} ${n === 1 ? "word" : "words"}`;
};

const opening = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= 140 ? line : `${line.slice(0, 140).replace(/\s+\S*$/, "")}…`;
};
