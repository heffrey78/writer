import type { SyncStatus } from "@writer/client";
import { TaskCommands, TasksPage } from "../tasks/tasks-page.tsx";
import { TaskPage } from "../tasks/task-page.tsx";
import { TaskSaid } from "../tasks/tick.tsx";
import { levelOf, pieceLevel, pieceSections, sectionById, unreadable, vocabulary, type Book } from "@writer/core";
import { joinSceneFile, writingModes } from "@writer/editor";
import { useWritingModes } from "@writer/editor/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router";
import { api, keys } from "../api.ts";
import { useCommands, type Command } from "../commands.ts";
import { ModuleCommands, ModuleStrips, moduleRecordTypes, moduleRoutes, useNewRecord } from "../modules.tsx";
import { flushOnQuit } from "../desktop.ts";
import { FileDown, History, ListOrdered } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { MENU_ITEM, Shell } from "../layout.tsx";
import { ErrorAlert } from "../ui/alert.tsx";
import { ErrorBoundary } from "../ui/error-boundary.tsx";
import { BiblePage } from "../bible/bible-page.tsx";
import { TidyPage } from "../bible/tidy-page.tsx";
import { MergeDialog } from "../bible/merge-dialog.tsx";
import { QuickLook } from "../bible/quick-look.tsx";
import { useNewNote } from "../notes/new-note.tsx";
import { NotesPage } from "../notes/notes-page.tsx";
import { NotesLeftDialog } from "../notes/notes-left.tsx";
import { useNewFormat } from "./new-format.tsx";
import { convertedNotes, useConversions } from "./convert.tsx";
import { useTaskMirrorCommands } from "./task-mirror-command.tsx";
import { BookKindContext, useWords } from "./kind.ts";
import { EntryOver, NEW_TYPE, NoteOver, RecordOver } from "./item-modals.tsx";
import { EntryPage } from "../bible/entry-page.tsx";
import { cn } from "../ui/cn.ts";
import { DraftsButton, useDrafts } from "./drafts.tsx";
import { ArrangeSidebar } from "./arrange-sidebar.tsx";
import { FieldsDialog, fieldsTitle, useFieldsDialog } from "../bible/fields-dialog.tsx";
import { SetsDialog, useSetsDialog } from "../bible/sets-dialog.tsx";
import { TablePage } from "./table-page.tsx";
import { CompileDialog } from "./compile.tsx";
import { ComparePage } from "./compare-page.tsx";
import { StoryMapPage, storyMapTabs } from "./story-map.tsx";
import { ProgressPage } from "./progress-page.tsx";
import { AdoptConflicts, useSwitchVersion, useVersions } from "./versions.tsx";
import { SaveConflicts, SyncConflicts } from "./conflicts.tsx";
import { useNovelEvents } from "./events.ts";
import { homeOf, Sidebar, useArrangeSidebar, useSidebar } from "./sidebar.tsx";
import { ArrangeBar, BottomBar, MoreSheet, useArrangeBar, useBookBar } from "./bottom-bar.tsx";
import { GoToButton } from "./go-to.tsx";
import { StructureCommands } from "./structure-commands.tsx";
import { useNarrow } from "../narrow.ts";
import { chapterTitle } from "./navigation.tsx";
import { NoticeBar } from "./notice.tsx";
import { OutlinePage } from "./outline-page.tsx";
import { SaveStatus } from "./save-status.tsx";
import { keepSync, syncQuery } from "./sync-status.ts";
import { useSpell } from "./spell.ts";
import { usePublish } from "../github/publish.tsx";
import { SyncBadge } from "./sync-badge.tsx";
import { createWorkspace, type Workspace } from "./workspace.ts";
import { mentionEdits } from "@writer/core";
import { createQuickEntries, type QuickEntries } from "../bible/quick-entries.ts";
import { unlink } from "../bible/quick-entry.ts";
import { useEntryPanel } from "./entry-tab.tsx";
import { BookPictureDialogs } from "../pictures/book-pictures.tsx";
import { PicturesPage } from "../pictures/pictures-page.tsx";
import { useNotice } from "./notice.tsx";
import { useWritingEditor } from "./writing-view.tsx";
import { PlacingBar } from "../dictation/placing-bar.tsx";
import { useGitHubRepo } from "../github/repo.ts";
import { WritingView } from "./writing-view.tsx";
import { keptText } from "../engine/kept.ts";
import { engineInPage } from "../platform.ts";
import { DictationControls } from "../dictation/dictation-ui.tsx";

// React Flow comes with the graph, loaded when it's first opened.
const GraphPage = lazy(() => import("../graph/graph-page.tsx").then((m) => ({ default: m.GraphPage })));

/** A novel's workspace: the manuscript on the left, the editor on the right, save and sync state on top. */

export function NovelPage() {
  const { novelId = "" } = useParams();
  // The open chapter or scene, for the tree.
  const { pathname, search } = useLocation();
  const current = /\/(chapter|scene)\/([^/]+)$/.exec(pathname)?.[2];
  const queryClient = useQueryClient();
  const novel = useQuery({ queryKey: keys.novel(novelId), queryFn: () => api.novel<Book>(novelId) });
  // Asked for once the book is in: they'd slow the request the text is waiting for (a first launch).
  const sync = useQuery({ ...syncQuery(queryClient, novelId), enabled: novel.isSuccess });
  const library = useQuery({ queryKey: keys.library, queryFn: api.library, staleTime: 30_000 });
  const folder = library.data?.novels.find((n) => n.id === novelId)?.path;
  const [workspace, setWorkspace] = useState<Workspace>();
  const [entries, setEntries] = useState<QuickEntries>();
  const [resolving, setResolving] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const newRecord = useNewRecord((s) => s.type);
  const newNote = useNewNote((s) => s.open);
  // Focus mode is for writing: elsewhere (the Outline, say) the chrome stays, or there'd be no way
  // out, since only the editor turns it off. Back in a chapter or scene, it's on again.
  const focus = useWritingModes((m) => m.focus) && current !== undefined;
  const collapsed = useSidebar((s) => s.collapsed);
  // A phone (#100): no sidebar, a bar at the bottom, and the page's name a way to go elsewhere.
  const narrow = useNarrow();
  const bookBar = useBookBar();
  const spell = useSpell(api, novelId, novel.data?.novel);

  // What the entries made in place report with: the latest model and navigation.
  const latest = useRef({ novel: novel.data?.novel, navigate: (_to: string) => {} });
  latest.current.novel = novel.data?.novel;

  useEffect(() => {
    const ws = createWorkspace({ api, novelId, ...(engineInPage ? { storage: keptText() ?? null } : {}), onModelSaved: () => void queryClient.invalidateQueries({ queryKey: keys.novel(novelId) }) });
    const detach = ws.autosave.attach(window);
    const unflush = flushOnQuit(() => ws.flush());
    const show = useNotice.getState().show;
    // The book's words, once it's loaded: these run later than the workspace is made.
    const words = () => latest.current.novel && vocabulary(latest.current.novel.kind);
    const label = (type: string) => latest.current.novel?.entityTypes.find((t) => t.key === type)?.label.toLowerCase() ?? words()?.entity.one ?? "entry";
    const made = createQuickEntries({
      api,
      novelId,
      onMade: async (e) => {
        await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
        show({
          message: `Added ${label(e.type)} “${e.name}” to the ${words()?.codex.one ?? "index"}.`,
          action: {
            label: "Add details",
            run: () => {
              // On the right sidebar's Entry tab when writing; otherwise its page.
              const editor = useWritingEditor.getState().editor;
              if (editor && !editor.isDestroyed && !writingModes.getState().focus) useEntryPanel.getState().open(e.id, { edit: true });
              else latest.current.navigate(`/novels/${novelId}/bible/${e.id}`);
            },
          },
        });
      },
      onRefused: (e, why) =>
        show({
          message: `Couldn't add “${e.name}” to the ${words()?.codex.one ?? "index"}: ${why}`,
          action: { label: "Try again", run: () => made.retry(e.id) },
          secondary: {
            label: "Unlink",
            run: () => {
              unlink(ws, latest.current.novel?.kind, e.id);
              made.discard(e.id);
            },
          },
        }),
    });
    // A new mention of someone or somewhere adds them to the piece's characters or locations, wherever
    // it's made: typed in the text, or linked from an entry's profile (#154).
    const unmention = ws.onEdit((path, before, after) => {
      const book = latest.current.novel;
      const f = ws.store.getState().files[path];
      if (!book || !f || !book.allPieces.some((s) => s.file === path)) return;
      const edits = mentionEdits(book, joinSceneFile(f), before, after);
      if (edits.length) void ws.editFrontMatter(path, edits);
    });
    setWorkspace(ws);
    setEntries(made);
    return () => {
      unmention();
      detach();
      unflush();
      made.dispose();
      ws.dispose();
    };
  }, [novelId]);

  // Changes to files that aren't open (new scenes, order files, the bible) reload the model, once things settle.
  const reload = useRef<ReturnType<typeof setTimeout>>(undefined);
  const connected = useNovelEvents(novelId, {
    file: (e) => {
      void workspace?.fileChanged(e).then((open) => {
        if (open && e.type === "change") return;
        clearTimeout(reload.current);
        reload.current = setTimeout(() => void queryClient.invalidateQueries({ queryKey: keys.novel(novelId) }), 300);
      });
    },
    sync: (status) => keepSync(queryClient, novelId, status),
    issues: () => void queryClient.invalidateQueries({ queryKey: keys.issues(novelId) }),
    tasks: () => void queryClient.invalidateQueries({ queryKey: keys.tasks(novelId) }),
    module: (module) => void queryClient.invalidateQueries({ queryKey: keys.module(novelId, module) }),
  });

  const syncNow = useMutation({
    mutationFn: async () => {
      await workspace?.autosave.flush();
      return api.syncNow(novelId);
    },
    onSuccess: (status: SyncStatus) => keepSync(queryClient, novelId, status),
  });

  const navigate = useNavigate();
  latest.current.navigate = (to) => void navigate(to);
  /** A new note, entry or module's record (an event), in its modal over its gallery (heffrey78/gh-writer#233): closed, back to the gallery if it was opened there. */
  const openNew = (path: string, gallery: string) => void navigate(`/novels/${novelId}/${path}`, { state: { fromGallery: pathname === `/novels/${novelId}/${gallery}` } });
  // Over the Notes screen, or a note open over it: the list's search, filters and sort, for the next address to
  // keep. Read as a command runs: the commands aren't made again for each letter searched.
  const here = useRef({ pathname, search });
  here.current = { pathname, search };
  const notesList = () => (/^\/novels\/[^/]+\/(notes|note\/[^/]+)$/.test(here.current.pathname) ? here.current.search : "");
  /** A note over the Notes list as it stands; closed, back to the list if it was opened there. */
  const openNote = (id: string) => void navigate(`/novels/${novelId}/note/${id}${notesList()}`, { state: { fromGallery: here.current.pathname === `/novels/${novelId}/notes` } });
  // A new entry asked for over the index (or an entry beside its list) keeps the list's search and filters under it.
  const newEntryPath = (type: string) => {
    const over = new URLSearchParams(/^\/novels\/[^/]+\/bible(\/[^/]+)?$/.test(pathname) ? search : "");
    over.set(NEW_TYPE, type);
    return `bible/new?${over.toString()}`;
  };
  // A new note, or a module's record (New off-page event), asked for from the palette, a gallery or the Timeline.
  useEffect(() => {
    if (!newNote) return;
    useNewNote.getState().set(false);
    openNote("new");
  }, [newNote]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!newRecord) return;
    useNewRecord.getState().ask(null);
    openNew(`${newRecord}/new`, "bible");
  }, [newRecord]); // eslint-disable-line react-hooks/exhaustive-deps
  // GitHub work tracking shows only for a novel on GitHub (heffrey78/gh-writer#8).
  const repo = useGitHubRepo(novelId);
  const model = novel.data?.novel;
  const conflict = sync.data?.state === "conflict";
  const versions = useVersions(novelId, { enabled: novel.isSuccess });
  const switchVersion = useSwitchVersion(novelId, workspace);
  const newFormat = useNewFormat(novelId, model);
  const conversions = useConversions(novelId, model);
  const mirrorCommands = useTaskMirrorCommands(novelId, model, Boolean(repo));
  // A book just made another kind: what the conversion said, once.
  useEffect(() => {
    if (!model) return;
    const notes = convertedNotes();
    if (notes) useNotice.getState().show({ message: `It's ${vocabulary(model.kind).book.a} now.${notes.length ? ` ${notes.join(" ")}` : ""}` });
  }, [model?.kind.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const w = model && vocabulary(model.kind);
  useCommands(
    (): Command[] => [
      { id: "novel.syncNow", title: "Sync now", group: "Sync", run: () => syncNow.mutate() },
      ...newFormat.commands,
      ...conversions.commands,
      ...mirrorCommands,
      ...(conflict ? [{ id: "novel.resolve", title: "Resolve sync conflicts", group: "Sync", run: () => setResolving(true) }] : []),
      { id: "novel.drafts", title: "Drafts: versions and checkpoints", group: "Drafts", keywords: ["alternate", "ending", "try", "history", "restore"], run: () => useDrafts.getState().set(true) },
      { id: "novel.checkpoints", title: "Checkpoints: make or restore one", group: "Drafts", run: () => useDrafts.getState().set(true) },
      ...(versions.data ?? [])
        .filter((v) => !v.current)
        .map((v) => ({ id: `novel.version.${v.id}`, title: `Open version: ${v.name}`, group: "Drafts", run: () => switchVersion.mutate(v) })),
      // Compiling runs on Node (@writer/export reads its fonts from disk): not where the engine runs in the page.
      ...(engineInPage ? [] : [{ id: "novel.compile", title: `Compile the ${w?.content.one ?? "manuscript"}…`, group: w?.book.One ?? "Novel", keywords: ["export", "docx", "word", "epub", "pdf", "e-book", w?.content.one ?? "manuscript"], run: () => setCompiling(true) }]),
      { id: "novel.arrangeSidebar", title: "Arrange the sidebar…", group: "App", keywords: ["order", "hide", "show", "pages", "views", "menu"], run: () => useArrangeSidebar.getState().set(true) },
      { id: "novel.arrangeBar", title: "Arrange the bar…", group: "App", keywords: ["phone", "bottom", "order", "pages", "tabs"], run: () => useArrangeBar.getState().set(true) },
      { id: "novel.bible", title: w?.codex.One ?? "Index", group: "Go to", run: () => void navigate(`/novels/${novelId}/bible`) },
      { id: "novel.tidy", title: `Tidy up the ${w?.codex.short ?? "index"}`, group: w?.codex.One ?? "Index", keywords: ["names not linked", "duplicates", "same", "merge", "empty", "summary", "gaps", "clean"], run: () => void navigate(`/novels/${novelId}/bible/tidy`) },
      { id: "novel.outline", title: "Outline", group: "Go to", keywords: ["table"], run: () => void navigate(`/novels/${novelId}/outline/table`) },
      { id: "novel.outlineCards", title: "Outline: cards", group: "Go to", keywords: ["corkboard", "index cards"], run: () => void navigate(`/novels/${novelId}/outline/cards`) },
      { id: "novel.progress", title: "Progress", group: "Go to", keywords: ["stats", "statistics", "goal", "target", "deadline", "streak", "words a day"], run: () => void navigate(`/novels/${novelId}/progress`) },
      { id: "novel.compare", title: "Compare: what changed between drafts", group: "Go to", keywords: ["diff", "changes"], run: () => void navigate(`/novels/${novelId}/compare`) },
      { id: "novel.graph", title: "Relationships", group: "Go to", keywords: ["diagram", "characters", "graph"], run: () => void navigate(`/novels/${novelId}/relationships`) },
      { id: "novel.notes", title: "Notes", group: "Go to", keywords: ["ideas", "brainstorm", "cards"], run: () => void navigate(`/novels/${novelId}/notes${here.current.pathname.endsWith("/notes") ? "" : notesList()}`) },
      { id: "novel.newNote", title: "New note", group: "Notes", keywords: ["idea", "brainstorm", "what if"], run: () => useNewNote.getState().set(true) },
      ...(model?.notes ?? []).map((n) => ({ id: `novel.note.${n.id}`, title: `Note: ${n.title}`, group: "Go to", keywords: n.tags, run: () => openNote(n.id) })),
      // Sets of types its kind has (#213): the library knows which kinds have some.
      ...(model && library.data?.kinds.find((k) => k.key === model.kind.key)?.sets.length
        ? [{ id: "novel.addSet", title: `Import ${w?.codex.one ?? "index"} types…`, group: w?.codex.One ?? "Index", keywords: ["fields", "types", "set", "add", "game", "rules", "system", ...(library.data.kinds.find((k) => k.key === model.kind.key)?.sets.map((x) => x.label) ?? [])], run: () => useSetsDialog.getState().show() }]
        : []),
      ...(model?.entityTypes ?? []).map((t) => ({ id: `novel.fields.${t.key}`, title: `${fieldsTitle(t)}…`, group: w?.codex.One ?? "Index", keywords: ["fields", "type", t.label], run: () => useFieldsDialog.getState().open(t.key) })),
      ...(model?.entityTypes ?? []).map((t) => ({ id: `novel.newEntry.${t.key}`, title: `New ${t.label.toLowerCase()}`, group: w?.codex.One ?? "Index", run: () => openNew(newEntryPath(t.key), "bible") })),
      ...(model?.entities ?? []).map((e) => ({
        id: `novel.entry.${e.id}`,
        title: `${model!.entityTypes.find((t) => t.key === e.type)?.label ?? e.type}: ${e.name}`,
        group: "Go to",
        keywords: e.aliases,
        run: () => void navigate(`/novels/${novelId}/bible/${e.id}`),
      })),
      ...(model ? pieceSections(model) : []).flatMap((c): Command[] => [
        { id: `novel.chapter.${c.id}`, title: `${w!.level(c.level).One}: ${chapterTitle(model!, c)}`, group: "Go to", run: () => void navigate(`/novels/${novelId}/chapter/${c.id}`) },
        ...c.childIds.flatMap((id): Command[] => {
          const s = model!.allPieces.find((x) => x.id === id);
          return s
            ? [{ id: `novel.scene.${s.id}`, title: `${w!.piece.One}: ${s.title}`, group: "Go to", keywords: [chapterTitle(model!, c)], run: () => void navigate(`/novels/${novelId}/scene/${s.id}`) }]
            : [];
        }),
      ]),
    ],
    [model, conflict, novelId, navigate, repo, versions.data, switchVersion.mutate, newFormat.commands.length, conversions.commands.length, library.data],
  );

  const heading =
    workspace &&
    novel.data &&
    (narrow && !unreadable(novel.data.novel) ? (
      <>
        <GoToButton novelId={novelId} novel={novel.data.novel} workspace={workspace} />
        <DraftsButton novelId={novelId} workspace={workspace} button={false} />
      </>
    ) : (
      <>
        <span className="truncate px-1 font-semibold">{novel.data.novel.config?.title ?? "Untitled"}</span>
        <DraftsButton novelId={novelId} workspace={workspace} />
      </>
    ));
  const menu = workspace && (
    <>
      <DropdownMenu.Item className={MENU_ITEM} onSelect={() => useDrafts.getState().set(true)}>
        <History className="size-4" aria-hidden /> Checkpoints…
      </DropdownMenu.Item>
      <DropdownMenu.Item className={MENU_ITEM} onSelect={() => useArrangeSidebar.getState().set(true)}>
        <ListOrdered className="size-4" aria-hidden /> Arrange the sidebar…
      </DropdownMenu.Item>
      {!engineInPage && (
        <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setCompiling(true)}>
          <FileDown className="size-4" aria-hidden /> Compile…
        </DropdownMenu.Item>
      )}
    </>
  );
  const actions = workspace && (
    <>
      <SaveStatus autosave={workspace.autosave} entries={entries?.store} />
      <SyncBadge
        status={sync.data}
        onSyncNow={() => syncNow.mutate()}
        syncing={syncNow.isPending}
        onResolve={() => setResolving(true)}
        {...(folder ? { onPublish: () => usePublish.getState().show({ id: novelId, folder }) } : {})}
      />
    </>
  );

  if (novel.isError) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">Couldn't open this book</h1>
        <ErrorAlert title={novel.error.message} className="mt-4">
          <Link to="/" className="text-accent underline">
            Back to your books
          </Link>
        </ErrorAlert>
      </Shell>
    );
  }
  if (novel.isPending || !workspace) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold text-muted" aria-busy="true">
          Opening…
        </h1>
      </Shell>
    );
  }

  const book = novel.data.novel;
  if (unreadable(book)) {
    // Its top bar is the same as a readable book's, and says the kind's words: a kind this copy
    // doesn't know reads as a novel.
    const older = book.diagnostics.find((d) => d.code === "E_OLDER_FORMAT");
    return (
      <BookKindContext.Provider value={book.kind}>
        <Shell heading={heading} actions={actions} title={book.config?.title ?? "Untitled"}>
          {older ? <OlderFormat message={older.message} /> : <TooNew kind={book.diagnostics.some((d) => d.code === "E_UNKNOWN_KIND")} />}
        </Shell>
      </BookKindContext.Provider>
    );
  }
  // Where the book opens: its kind's home page (a journal's journal page), else its first section.
  const home = homeOf(book.kind);
  const sameView = viewOf(["bible", ...moduleRecordTypes(book.kind).map((t) => t.type)]);
  return (
    <BookKindContext.Provider value={book.kind}>
      <Shell wide heading={heading} actions={actions} menu={menu} chrome={!focus} title={book.config?.title ?? "Untitled"}>
        {!connected && (
          <p role="alert" className="border-b border-warn/40 bg-warn-soft px-4 py-2 text-sm">
            Writer isn't answering. Your unsaved text is kept in this tab; start Writer again and it will be saved.
          </p>
        )}
        {/* On a phone the page itself scrolls: this grows with what's in it, so the room for the bottom bar comes after the last of it. */}
        <div className={focus ? "h-full" : narrow ? cn("flex min-h-full flex-col", bookBar && "pb-[4.75rem]") : cn("grid h-full", collapsed ? "grid-cols-[3.25rem_minmax(0,1fr)]" : "grid-cols-[3.25rem_minmax(0,1fr)] md:grid-cols-[16rem_minmax(0,1fr)]")}>
          {!focus && !narrow && (
            <Sidebar novelId={novelId} novel={book} workspace={workspace} current={current} />
          )}
          <StructureCommands novelId={novelId} novel={book} workspace={workspace} current={current} />
          {/* Positioned, so what a page places absolutely (a card's words for a screen reader, sr-only) scrolls
              with it: otherwise the Notes screen's reached past the window, the document itself could scroll,
              and typing in a note scrolled it, top bar and all (#361, as #356 beside the text). */}
          {/* What a module keeps in sight (a recipe's timers) is over the page: beside the sidebar the page scrolls
              under it, and on a phone it stays at the top of the screen. */}
          <div className="max-md:contents md:flex md:h-full md:min-h-0 md:min-w-0 md:flex-col">
            <ModuleStrips novelId={novelId} novel={book} workspace={workspace} />
            <div className="max-md:flex max-md:flex-1 max-md:flex-col max-md:*:w-full md:relative md:min-h-0 md:flex-1 md:overflow-y-auto">
              <ErrorBoundary what="this view" remount={sameView}>
                <Routes>
                  <Route index element={home ? <Navigate to={`/novels/${novelId}/${home}`} replace /> : pieceSections(book)[0] ? <Navigate to={`/novels/${novelId}/chapter/${pieceSections(book)[0]!.id}`} replace /> : <EmptyManuscript novel={book} />} />
                  <Route path="chapter/:chapterId" element={<ChapterRoute novelId={novelId} novel={book} workspace={workspace} spell={spell} entries={entries} />} />
                  <Route path="scene/:sceneId" element={<SceneRoute novelId={novelId} novel={book} workspace={workspace} spell={spell} entries={entries} />} />
                  <Route path="table/:sectionId" element={<TableRoute novelId={novelId} novel={book} workspace={workspace} spell={spell} entries={entries} />} />
                  <Route
                    path="relationships"
                    element={
                      <Suspense fallback={<p className="px-6 py-6 text-muted">Opening the graph…</p>}>
                        <GraphPage novelId={novelId} novel={book} />
                      </Suspense>
                    }
                  />
                  <Route path="story-map" element={<Navigate to={`/novels/${novelId}${storyMapTabs(book.kind)[0] ? `/story-map/${storyMapTabs(book.kind)[0]!.key}` : ""}`} replace />} />
                  <Route path="story-map/:tab" element={<StoryMapPage novelId={novelId} novel={book} workspace={workspace} />} />
                  <Route path="outline" element={<OutlinePage novelId={novelId} novel={book} workspace={workspace} />} />
                  <Route path="outline/:view" element={<OutlinePage novelId={novelId} novel={book} workspace={workspace} />} />
                  {/* An entry or a module's record (an event) opens beside the index's list (#134); a new one is named in a modal over it, a note over Notes (heffrey78/gh-writer#233). */}
                  <Route path="bible/*" element={<BibleRoute novelId={novelId} novel={book} workspace={workspace} spell={spell} />} />
                  {moduleRecordTypes(book.kind).map((t) => (
                    <Route key={t.type} path={`${t.type}/:recordId`} element={<RecordRoute type={t} novelId={novelId} novel={book} workspace={workspace} spell={spell} />} />
                  ))}
                  <Route path="note/:noteId" element={<NotesPage novelId={novelId} novel={book} over={<NoteOver novelId={novelId} novel={book} workspace={workspace} spell={spell} />} />} />
                  <Route path="pictures" element={<PicturesPage novelId={novelId} novel={book} />} />
                  <Route path="progress" element={<ProgressPage novelId={novelId} novel={book} />} />
                  <Route path="compare" element={<ComparePage novelId={novelId} workspace={workspace} />} />
                  <Route path="notes" element={<NotesPage novelId={novelId} novel={book} />} />
                  <Route path="tasks" element={<TasksPage novelId={novelId} novel={book} workspace={workspace} />} />
                  <Route path="tasks/:taskId" element={<TaskRoute novelId={novelId} novel={book} workspace={workspace} spell={spell} />} />
                  {moduleRoutes({ novelId, novel: book, workspace, spell, entries })}
                  {/* A module's record since moved into the entries, with its ID (an off-page event, D31): its old address opens its entry. */}
                  <Route path=":was/:id" element={<Moved novelId={novelId} novel={book} />} />
                  <Route path="*" element={<Missing what="page" />} />
                </Routes>
              </ErrorBoundary>
            </div>
          </div>
        </div>
        <SyncConflicts novelId={novelId} novel={book} workspace={workspace} open={resolving} onClose={() => setResolving(false)} />
        <AdoptConflicts novelId={novelId} novel={book} workspace={workspace} />
        {compiling && <CompileDialog novelId={novelId} novel={book} workspace={workspace} onClose={() => setCompiling(false)} />}
        <SaveConflicts novel={book} workspace={workspace} />
        <ArrangeSidebar novelId={novelId} novel={book} />
        <FieldsDialog novelId={novelId} novel={book} />
        <SetsDialog novelId={novelId} novel={book} />
        <MergeDialog novelId={novelId} novel={book} />
        <QuickLook novelId={novelId} novel={book} workspace={workspace} />
        {!focus && <BottomBar novelId={novelId} novel={book} />}
        <MoreSheet novelId={novelId} novel={book} />
        <ArrangeBar novelId={novelId} novel={book} />
        <ModuleCommands novelId={novelId} novel={book} workspace={workspace} />
        <NoticeBar />
        <TaskCommands novelId={novelId} novel={book} />
        <TaskSaid />
        <DictationControls />
        {workspace && <PlacingBar novelId={novelId} novel={book} workspace={workspace} />}
        <NotesLeftDialog />
        <BookPictureDialogs novelId={novelId} novel={book} workspace={workspace} />
        {newFormat.dialog}
        {conversions.dialog}
      </Shell>
    </BookKindContext.Provider>
  );
}

/**
 * A view's address: an item in its modal is its gallery's view, which stays as it was underneath
 * (heffrey78/gh-writer#233). `over` are the addresses whose items open over the codex: its entries', and its modules' records'.
 */
const viewOf = (over: string[]) => {
  const codex = new RegExp(`/(${over.join("|")})/[^/]+$`);
  return (pathname: string) => pathname.replace(/\/note\/[^/]+$/, "/notes").replace(codex, "/bible");
};

type RouteProps = { novelId: string; novel: Book; workspace: Workspace; spell: ReturnType<typeof useSpell>; entries?: QuickEntries | undefined };

/** The index, with an entry beside its list (/bible/<id>), a new one being named over it (/bible/new), or an entry as a page of its own (/bible/<id>/page). */
function BibleRoute({ novelId, novel, workspace, spell }: RouteProps) {
  const [id, page] = (useParams()["*"] ?? "").split("/");
  if (id && page === "page") {
    const entity = novel.entities.find((e) => e.id === id);
    return entity ? <EntryPage key={entity.id} novelId={novelId} novel={novel} entity={entity} workspace={workspace} /> : <Missing what={vocabulary(novel.kind).entity.one} />;
  }
  if (id === "tidy") return <TidyPage novelId={novelId} novel={novel} workspace={workspace} />;
  if (id === "new") return <BiblePage novelId={novelId} novel={novel} workspace={workspace} spell={spell} over={<EntryOver novelId={novelId} novel={novel} workspace={workspace} spell={spell} />} />;
  return <BiblePage novelId={novelId} novel={novel} workspace={workspace} spell={spell} selected={id ? { entry: id } : undefined} />;
}

/** A module's record (an off-page event) beside the index's list, or a new one being named over it. */
function RecordRoute({ type, ...props }: RouteProps & { type: ReturnType<typeof moduleRecordTypes>[number] }) {
  const { recordId } = useParams();
  const { novelId, novel, workspace, spell } = props;
  if (recordId === "new") return <BiblePage novelId={novelId} novel={novel} workspace={workspace} spell={spell} over={<RecordOver type={type} {...props} />} />;
  return <BiblePage novelId={novelId} novel={novel} workspace={workspace} spell={spell} selected={recordId ? { record: { type, id: recordId } } : undefined} />;
}

function ChapterRoute(props: RouteProps) {
  const { chapterId } = useParams();
  const chapter = pieceSections(props.novel).find((c) => c.id === chapterId) ?? props.novel.allSections.find((c) => c.id === chapterId && c.level === pieceLevel(props.novel));
  return chapter ? <WritingView {...props} view={{ chapter }} /> : <Missing what={vocabulary(props.novel.kind).level(pieceLevel(props.novel)).one} />;
}

/** A section run at the table (#218), where its level says how. */
function TableRoute(props: RouteProps) {
  const { sectionId } = useParams();
  const section = props.novel.allSections.find((c) => c.id === sectionId && c.level === pieceLevel(props.novel));
  return section && levelOf(props.novel.kind, section.level).play ? <TablePage {...props} section={section} /> : <Missing what={vocabulary(props.novel.kind).level(pieceLevel(props.novel)).one} />;
}

function SceneRoute(props: RouteProps) {
  const { sceneId } = useParams();
  const scene = props.novel.allPieces.find((s) => s.id === sceneId);
  const chapter = sectionById(props.novel, scene?.sectionId);
  return scene ? <WritingView {...props} view={{ scene, chapter }} /> : <Missing what={vocabulary(props.novel.kind).piece.one} />;
}

function TaskRoute({ novelId, novel, workspace, spell }: RouteProps) {
  const { taskId } = useParams();
  return <TaskPage key={taskId} novelId={novelId} novel={novel} workspace={workspace} id={taskId ?? ""} spell={spell} />;
}

function Moved({ novelId, novel }: { novelId: string; novel: Book }) {
  const { id } = useParams();
  return novel.entities.some((e) => e.id === id) ? <Navigate to={`/novels/${novelId}/bible/${id}`} replace /> : <Missing what="page" />;
}

function Missing({ what }: { what: string }) {
  const w = useWords();
  return (
    <div className="p-8">
      <h1 className="text-xl font-semibold">No such {what}</h1>
      <p className="mt-2 text-muted">It may have been moved or deleted. Choose another from the {w.content.one}.</p>
    </div>
  );
}

const LATEST_RELEASE = "https://github.com/heffrey78/writer/releases/latest";

/** A book this copy can't read: a newer format, or (`kind`) a kind of book it doesn't ship. Never written, lest it be written wrong (D11). */
function TooNew({ kind }: { kind: boolean }) {
  return (
    <div className="mx-auto max-w-xl px-6 py-10">
      <h1 className="text-2xl font-semibold">This {kind ? "book" : "novel"} needs a newer Writer</h1>
      <p className="mt-3">
        {kind
          ? "It's a kind of book this copy of Writer doesn't know, probably made by a newer copy on another computer. To keep from saving it wrongly, this copy won't open it."
          : "It was saved in a newer format than this copy of Writer can read, probably by a newer copy on another computer. To keep from saving it wrongly, this copy won't open it."}
      </p>
      <p className="mt-3">
        <a href={LATEST_RELEASE} target="_blank" rel="noreferrer" className="text-accent underline">
          Get the latest Writer
        </a>
        , then open the {kind ? "book" : "novel"} again. Nothing in it has changed.
      </p>
      <p className="mt-6">
        <Link to="/" className="text-accent underline">
          Back to your books
        </Link>
      </p>
    </div>
  );
}

/** A book in format 1 or 2 (novel.yaml), which this copy no longer opens: `message` says how to move it. */
function OlderFormat({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-xl px-6 py-10">
      <h1 className="text-2xl font-semibold">This book is in an older format</h1>
      <p className="mt-3">{message}</p>
      <p className="mt-3">Nothing in it has changed.</p>
      <p className="mt-6">
        <Link to="/" className="text-accent underline">
          Back to your books
        </Link>
      </p>
    </div>
  );
}

function EmptyManuscript({ novel }: { novel: Book }) {
  const w = vocabulary(novel.kind);
  return (
    <div className="p-8">
      <h1 className="text-xl font-semibold">No {w.level(pieceLevel(novel)).many} yet</h1>
      <p className="mt-2 text-muted">Nothing is written in this {w.book.one} yet.</p>
    </div>
  );
}
