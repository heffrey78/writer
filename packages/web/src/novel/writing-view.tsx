import { pieceLevel, pieceSections, readFrontMatter, recordType, type Section, type Book, type Piece } from "@writer/core";
import { passageOf } from "../issues/anchors.ts";
import { SectionPanel } from "./section-panel.tsx";
import { useShapeMove } from "./new-format.tsx";
import { countWords, vocabulary, word } from "@writer/core";
import {
  appContextMenu,
  caretBlock,
  caretScene,
  contributeMenuItems,
  editorWords,
  findCommands,
  getMarkdown,
  linkCommands,
  liveCounts,
  MENTION_INFO_KEYS,
  mentionAtCaret,
  selectPassage,
  selectQuote,
  serializeProse,
  sessionCommands,
  spellCommands,
  structureCommands,
  writingModeCommands,
  type EditorCommand,
  type Manuscript,
  type MentionTarget,
} from "@writer/editor";
import { ChapterEditor, FindReplace, SceneEditor, useWritingModes, WordCount, type SpellService } from "@writer/editor/react";
import type { Editor } from "@tiptap/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { BookPlus, Plus } from "lucide-react";
import { Button } from "../ui/button.tsx";
import { create, useStore } from "zustand";
import { joinSceneFile, splitSceneFile } from "@writer/editor";
import { api } from "../api.ts";
import { useCommands } from "../commands.ts";
import type { QuickEntries } from "../bible/quick-entries.ts";
import { NameEntryDialog } from "../bible/name-entry.tsx";
import { useGitHubRepo } from "../github/repo.ts";
import { RaisePanel, selectedPassage, useRaise } from "../issues/raise.tsx";
import { IssuePanel, useIssuePanel } from "../issues/issue-panel.tsx";
import { RaiseTaskPanel } from "../tasks/raise-task.tsx";
import { TaskPanel, useTaskPanel } from "../tasks/task-panel.tsx";
import { taskTitle } from "../tasks/lists.ts";
import { keepsTasks } from "../tasks/use-tasks.ts";
import { useIssueList } from "../issues/use-issues.ts";
import { useQuickEntry } from "../bible/quick-entry.ts";
import { mentionEntities } from "../bible/types.ts";
import { editorNotNames, useNotAName } from "../bible/not-names.ts";
import { NameReviewBar } from "../bible/name-review.tsx";
import { useCurrentScene } from "./current.ts";
import { EntryTab, useEntryPanel } from "./entry-tab.tsx";
import { useBookKind, useWords } from "./kind.ts";
import { SceneNotes, useSceneNotes } from "../notes/scene-notes.tsx";
import { leaveMention, MentionCard, useMentionCard } from "./mention-card.tsx";
import { useNotice } from "./notice.tsx";
import { isSidebarKey, RightSidebar, useRightSidebar, useWideSidebar } from "./right-sidebar.tsx";
import { usePageMenu } from "../page-menu.ts";
import { DictateButton } from "../dictation/dictation-ui.tsx";
import { pinnedLine, SceneDetails, usePins } from "./scene-details.tsx";
import { TodayCount } from "./today-count.tsx";
import { useStructure } from "./structure.ts";
import { TitleDialog } from "./structure-dialogs.tsx";
import { chapterTitle } from "./navigation.tsx";
import { usePictures } from "./use-pictures.tsx";
import { RunPieces, type Run, type RunTools } from "./run.tsx";
import type { Workspace } from "./workspace.ts";
import { onAndroid } from "../platform.ts";
import { useSelectionToolbar } from "../selection-toolbar.ts";
import { useNarrow } from "./sidebar.tsx";
import { FormattingBar, FormattingToggle, useFormattingBar, useFormattingCommand } from "./formatting-bar.tsx";
import { useTextFocused, WritingBar, type BarAction } from "./writing-bar.tsx";
import { cn } from "../ui/cn.ts";
import { useBookBar } from "./bottom-bar.tsx";
import { usePassageRequest } from "./go-to-passage.ts";
import { AddToEntryDialog, useAddToEntry } from "../bible/add-to-entry.tsx";

interface Props {
  novelId: string;
  novel: Book;
  workspace: Workspace;
  /** A chapter (continuous), a single scene, or a run of pieces each in its own editor (#64). */
  view: { chapter: Section } | { scene: Piece; chapter: Section | undefined } | { run: Run };
  spell: { service: SpellService; onAddWord: (word: string) => void } | undefined;
  /** Where entries made from the @ menu go (see createQuickEntries). */
  entries?: QuickEntries | undefined;
}

/** The editor of the writing view on screen, if any: where a panel opened from elsewhere returns focus. */
export const useWritingEditor = create<{ editor: Editor | undefined }>(() => ({ editor: undefined }));

/**
 * The editor for a chapter or a scene, or the editors of a run of pieces, wired to the workspace's
 * files, with word counts and find and replace. In a run, the editor the caret is in (or was last in)
 * is the one the commands and panels act on.
 */
export function WritingView({ novelId, novel, workspace, view, spell, entries }: Props) {
  const navigate = useNavigate();
  const w = vocabulary(novel.kind);
  const words = useMemo(() => editorWords(novel.kind), [novel.kind]);
  const files = useStore(workspace.store, (s) => s.files);
  const [editor, setEditor] = useState<Editor>();
  const formatting = useFormattingBar((f) => f.shown);
  useFormattingCommand();
  // Pieces folded on a section's page (#217), for as long as it's open.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const byId = useMemo(() => new Map(novel.allPieces.map((s) => [s.id, s])), [novel]);
  const scenes = useMemo(
    () => ("run" in view ? view.run.pieces : "scene" in view ? [view.scene] : view.chapter.childIds.map((id) => byId.get(id)).filter((s): s is Piece => s !== undefined)),
    [view, byId],
  );
  // A run's pieces open their own files, as they come near the screen.
  const paths = "run" in view ? [] : scenes.map((s) => s.file);
  // In a run, the piece the caret is in, or was last in.
  const [runPiece, setRunPiece] = useState<Piece>();
  const entities = useMemo(() => mentionEntities(novel), [novel]);
  // Words that aren't the entry they look like (D19): not underlined, and kept from the text.
  const notAName = useNotAName(novelId, novel);
  const keepNotAName = useRef(notAName);
  keepNotAName.current = notAName;
  const notNames = useMemo(() => editorNotNames(novel, (j, words) => void keepNotAName.current(j, words)), [novel.notNames, novel.allPieces]); // eslint-disable-line react-hooks/exhaustive-deps
  const newEntry = useQuickEntry(novel, entries);
  useEffect(() => {
    if (!editor) return;
    useWritingEditor.setState({ editor });
    return () => {
      if (useWritingEditor.getState().editor === editor) useWritingEditor.setState({ editor: undefined });
    };
  }, [editor]);
  // A passage opened from an entry's profile (#153): its words selected once its piece is in the
  // editor, after the editor's own autofocus (which a new editor applies just before "create").
  const passage = useStore(usePassageRequest, (s) => s.request);
  useEffect(() => {
    usePassageRequest.setState({ showing: scenes.map((s) => s.id) });
    return () => usePassageRequest.setState({ showing: [] });
  }, [scenes]);
  useEffect(() => {
    if (!passage || !editor || editor.isDestroyed || !scenes.some((s) => s.id === passage.piece)) return;
    const select = () => {
      usePassageRequest.setState({ request: undefined });
      const found = passage.place ? selectPassage(editor, passage.file, passage.place) : passage.quote !== undefined && selectQuote(editor, passage.file, passage.quote);
      if (!found) {
        useNotice.getState().show({ message: `That passage reads differently now: it may have been changed since. Here's the ${w.piece.one} it was in.` });
      }
    };
    if (editor.isInitialized) return select();
    editor.on("create", select);
    return () => void editor.off("create", select);
  }, [passage, editor, scenes, w]);
  // Focus goes to the text when a chapter or scene is opened, not when it reloads (files renamed by a move).
  // Not on a phone, where focus opens the keyboard over the page: there the text waits for a tap, as a
  // note does (#277).
  const viewId = "run" in view ? `run:${view.run.key}` : "scene" in view ? view.scene.id : view.chapter.id;
  const focusedView = useRef<string | undefined>(undefined);
  const narrow = useNarrow();
  const autofocus = !narrow && focusedView.current !== viewId;
  useEffect(() => {
    if (!editor) return;
    const mark = () => void (focusedView.current = viewId);
    if (editor.isFocused) mark();
    editor.on("focus", mark);
    return () => void editor.off("focus", mark);
  }, [editor, viewId]);
  const loaded = paths.every((p) => files[p]);

  useEffect(() => {
    void workspace.open(paths);
  }, [workspace, paths.join("\n")]);

  // Let the workspace see text typed but not reported yet, so a change on disk never replaces it.
  useEffect(() => {
    if (!editor) return;
    const offs = paths.map((path) =>
      workspace.live(path, () => {
        if (editor.isDestroyed) return undefined;
        if (editor.state.doc.type.name !== "chapter") return getMarkdown(editor);
        let md: string | undefined;
        editor.state.doc.forEach((node) => void (node.attrs.id === path && (md = serializeProse(node))));
        return md;
      }),
    );
    return () => offs.forEach((off) => off());
  }, [editor, workspace, paths.join("\n")]);

  // Pictures added, changed and replaced, asked about in a dialog (heffrey78/gh-writer#203, #200).
  const { pictureUrl, picturesFor, ask: askPicture, dialog: pictureDialog } = usePictures(novelId);
  const pictures = picturesFor(() => editor);
  useCommands(
    () => [
      {
        id: "writing.insertPicture",
        title: "Insert a picture…",
        group: "Writing",
        keywords: ["image", "map", "illustration", "figure"],
        run: () => askPicture(editor),
      },
    ],
    [editor],
  );

  // The scene the author is in, for "restore this scene": the open one, or the caret's in a chapter.
  const setCurrent = useCurrentScene((s) => s.set);
  useEffect(() => {
    const byPath = (path: string | undefined) => scenes.find((s) => s.file === path);
    const update = () => {
      const s = "scene" in view ? view.scene : "run" in view ? runPiece : editor && !editor.isDestroyed ? byPath(caretScene(editor)) : scenes[0];
      setCurrent(s ? { id: s.id, title: s.title, path: s.file } : undefined);
    };
    update();
    editor?.on("selectionUpdate", update);
    return () => {
      editor?.off("selectionUpdate", update);
      setCurrent(undefined);
    };
  }, [editor, view, scenes, setCurrent, runPiece]);

  // The right sidebar: the Scene tab follows the scene the author is in.
  const current = useCurrentScene((s) => s.scene);
  const sidebar = useRightSidebar();
  const entryShown = useEntryPanel((s) => s.history[s.at]);
  // What the Entry tab is called while it shows a module's record: "Event".
  const shownRecord = entryShown === undefined ? undefined : novel.moduleRecords.find((r) => r.id === entryShown);
  const recordShown = shownRecord && recordType(novel.kind, shownRecord.type);
  const focusMode = useWritingModes((m) => m.focus);
  const quickNote = novel.kind.piece.quickNote;
  // Too narrow for the sidebar's strip: its tabs in the ⋯ menu, where a touch can reach them.
  const wideSidebar = useWideSidebar();
  const showTab = sidebar.show;
  // The sidebar asked for while an issue is being read, which has its place: the issue closes. One
  // being raised stays, with what's typed in it.
  const reveal = (show: () => void) => () => {
    if (useIssuePanel.getState().numbers.length) useIssuePanel.setState({ numbers: [], editor: undefined });
    if (useTaskPanel.getState().ids.length) useTaskPanel.setState({ ids: [], editor: undefined });
    show();
  };
  useEffect(() => {
    if (wideSidebar) return;
    usePageMenu.getState().set(
      [
        { id: "writing.sceneTab", label: `Show the ${w.piece.one}'s details`, short: "Details", run: reveal(() => showTab("scene")) },
        { id: "writing.notesTab", label: `Show the ${w.piece.one}'s notes`, short: "Its notes", run: reveal(() => showTab("notes")) },
        { id: "writing.entryTab", label: `Show the open ${w.entity.one}`, short: `The open ${w.entity.one}`, run: reveal(() => showTab("entry")) },
      ],
      `This ${w.piece.one}`,
    );
    return () => usePageMenu.getState().set([]);
  }, [wideSidebar, showTab, w]);
  useCommands(
    () => [
      {
        id: "writing.sidebar",
        title: sidebar.open ? "Hide the right sidebar" : "Show the right sidebar",
        group: "Writing",
        keys: "Mod-Shift-\\",
        keywords: [`${w.piece.one} details`, w.entity.one, "panel"],
        // Over an issue being read, the sidebar comes back on its last tab rather than toggling.
        run: () => (useIssuePanel.getState().numbers.length ? reveal(() => sidebar.show(useRightSidebar.getState().tab))() : sidebar.toggle()),
      },
      { id: "writing.sceneTab", title: `Show the ${w.piece.one}'s details`, group: "Writing", keywords: ["sidebar", "panel", `who's in it`, w.entity.many], run: reveal(() => sidebar.show("scene")) },
      { id: "writing.entryTab", title: `Show the open ${w.entity.one}`, group: "Writing", keywords: ["sidebar", w.codex.one, "panel"], run: reveal(() => sidebar.show("entry")) },
      { id: "writing.notesTab", title: `Show the ${w.piece.one}'s notes`, group: "Writing", keywords: ["sidebar", "panel", "sticky"], run: reveal(() => sidebar.show("notes")) },
      {
        id: "writing.newSceneNote",
        title: `New note on this ${w.piece.one}`,
        group: "Notes",
        keywords: ["idea", "sticky", "brainstorm"],
        run: () => {
          sidebar.show("notes");
          useSceneNotes.getState().request();
        },
      },
      // The kind's quick note, made at once on the open piece: a campaign's Note from the table.
      ...(quickNote
        ? [
            {
              id: "writing.quickNote",
              title: quickNote.command,
              group: "Notes",
              keywords: ["note", "jot", "pinned", w.piece.one],
              run: () => {
                sidebar.show("notes");
                useSceneNotes.getState().request({ title: quickNote.title });
              },
            },
          ]
        : []),
    ],
    [sidebar.open, sidebar.toggle, sidebar.show, w, quickNote],
  );
  const toText = () => {
    if (editor && !editor.isDestroyed) editor.commands.focus(null, { scrollIntoView: false });
  };

  // Mentions: a card on hover or Alt+Enter, and the entry on the sidebar's Entry tab.
  useEffect(
    () => () => {
      useMentionCard.getState().hide();
      useRaise.setState({ passage: undefined, editor: undefined });
      useIssuePanel.setState({ numbers: [], editor: undefined });
      useTaskPanel.setState({ ids: [], editor: undefined });
    },
    [viewId],
  );

  // Issues about a passage (heffrey78/gh-writer#9), for a novel on GitHub: from a command, or the selection's context menu.
  const repo = useGitHubRepo(novelId);
  const raising = useRaise((s) => s.passage !== undefined);
  const issueOpen = useIssuePanel((s) => s.numbers.length > 0);
  // A book that keeps tasks (D26) has tasks about passages in issues' place: added from the selection, marked in the margin.
  const keeps = keepsTasks(novel);
  const taskOpen = useTaskPanel((s) => s.ids.length > 0);
  // The sidebar's shortcut while an issue being read has its place: the sidebar, which listens for
  // it, isn't there to hear it.
  useEffect(() => {
    if (!issueOpen && !taskOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isSidebarKey(e)) return;
      e.preventDefault();
      useIssuePanel.setState({ numbers: [], editor: undefined });
      useTaskPanel.setState({ ids: [], editor: undefined });
      useRightSidebar.getState().show(useRightSidebar.getState().tab);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [issueOpen, taskOpen]);
  // Open issues about passages, beside them in the margin.
  const openIssues = useIssueList(novelId, { state: "open" }, { enabled: !!repo && !keeps });
  // A task's marker has a number of its own here, its place in the list, as an issue's has its number.
  const anchoredTasks = useMemo(
    () => (keeps ? novel.tasks.filter((t) => t.status === "open" && t.piece && t.quote) : []),
    [keeps, novel.tasks],
  );
  const anchored = useMemo(
    () =>
      keeps
        ? anchoredTasks.flatMap((t, i) => {
            const scene = novel.allPieces.find((p) => p.id === t.piece);
            return scene ? [{ number: i + 1, title: taskTitle(t), scene: scene.file, quote: t.quote!, label: `${w.task.One}: ${taskTitle(t)}` }] : [];
          })
        : repo
        ? (openIssues.data?.issues ?? []).flatMap((i) => {
            const passage = passageOf(i, novel);
            const anchor = passage?.anchor;
            const scene = passage?.scene;
            return anchor && scene ? [{ number: i.number, title: i.title, scene: scene.file, quote: anchor.quote }] : [];
          })
        : [],
    [repo, openIssues.data, novel, keeps, anchoredTasks, w],
  );
  const issueMarksFor = (get: () => Editor | undefined) => ({
    issues: anchored,
    onOpen: (numbers: number[]) => {
      const editor = get();
      if (!editor || editor.isDestroyed) return;
      useRaise.setState({ passage: undefined, editor: undefined });
      if (keeps) useTaskPanel.getState().open(numbers.flatMap((n) => anchoredTasks[n - 1]?.id ?? []), editor);
      else useIssuePanel.getState().open(numbers, editor);
    },
  });
  const issueMarks = issueMarksFor(() => editor);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const raiseFromSelection = () => {
    if (!editor || editor.isDestroyed) return;
    const passage = selectedPassage(editor, novel);
    if (!passage) {
      useNotice.getState().show({ message: `Select the passage the ${keeps ? w.task.one : "issue"} is about first.` });
      return;
    }
    useIssuePanel.setState({ numbers: [], editor: undefined });
    useTaskPanel.setState({ ids: [], editor: undefined });
    useRaise.getState().open(passage, editor);
  };
  // Words just written, into an entry (#157): its notes, or a field.
  const addFromSelection = () => {
    if (!editor || editor.isDestroyed) return;
    const passage = selectedPassage(editor, novel);
    if (!passage) {
      useNotice.getState().show({ message: `Select the words to add to ${w.entity.a} first.` });
      return;
    }
    useAddToEntry.getState().open(passage, editor);
  };
  const addLabel = `Add to ${w.entity.a}…`;
  /** What selected words offer, wherever they're offered: the menu, the phone's toolbar, the writing bar. */
  const onSelection = [...(keeps ? [{ id: "add-task", label: `Add ${w.task.a} about this…`, run: raiseFromSelection }] : repo ? [{ id: "raise-issue", label: "Raise an issue…", run: raiseFromSelection }] : []), { id: "add-to-entry", label: addLabel, icon: BookPlus, run: addFromSelection }];
  // On a phone, in Android's selection toolbar (#95).
  useSelectionToolbar(onSelection);
  useEffect(() => {
    // Ctrl+Shift+E (⌘⇧E), by the key's place: not Ctrl+Alt+E, which is AltGr+E (€) on many keyboards.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.code !== "KeyE") return;
      if (!editor || editor.isDestroyed || !editor.view.hasFocus()) return;
      e.preventDefault();
      addFromSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // Footnotes (#58), from the palette as by their keys: a new one where the caret is, or between a note and its place.
  useCommands(
    () =>
      editor
        ? [
            { id: "writing.footnote", title: "Add a footnote", group: "Writing", keys: "Mod-Alt-f", keywords: ["note", "reference", "citation"], run: () => void editor.chain().focus().addFootnote().run() },
            { id: "writing.followFootnote", title: "Go to the footnote, or back to the text", group: "Writing", keywords: ["note", "reference"], run: () => void editor.chain().focus().followFootnote().run() },
          ]
        : [],
    [editor],
  );
  useCommands(
    () => [{ id: "writing.addToEntry", title: `Add the selected words to ${w.entity.a}…`, group: "Writing", keys: "Mod-Shift-e", keywords: ["quote", "notes", "field", w.codex.one], run: addFromSelection }],
    [editor, novel, w],
  );
  useCommands(
    () =>
      keeps
        ? [{ id: "writing.addTask", title: `Add ${w.task.a} about this…`, group: w.task.Many, keywords: ["selection", "passage", "task", "to do", ...novel.kind.issueKinds.map((k) => k.label.toLowerCase())], run: raiseFromSelection }]
        : repo
          ? [{ id: "writing.raiseIssue", title: "Raise an issue about the selection…", group: "GitHub", keywords: ["note", "plot hole", "continuity", "research", "github"], run: raiseFromSelection }]
          : [],
    [repo, keeps, editor, novel, w],
  );
  const sceneOf = (sceneId: string | undefined) => ("scene" in view ? view.scene : "run" in view ? runPiece : novel.allPieces.find((s) => s.file === sceneId));
  const mentionsFor = (get: () => Editor | undefined, piece?: Piece) => ({
    show: (target: MentionTarget) => {
      const editor = get();
      if (editor) useMentionCard.getState().show({ ...target, scene: piece ?? sceneOf(target.sceneId), editor });
    },
    leave: leaveMention,
  });
  const onMention = mentionsFor(() => editor);
  // What each editor of a run is given: the same tools, acting on it.
  const runTools = (piece: Piece | undefined, get: () => Editor | undefined): RunTools => ({
    entities,
    newEntry,
    issueMarks: issueMarksFor(get),
    onMention: mentionsFor(get, piece),
    pictureUrl,
    pictures: picturesFor(get),
    ...(spell ? { spell } : {}),
  });
  useCommands(
    () => [
      {
        id: "writing.mentionCard",
        title: "Show the mention's card",
        group: "Writing",
        keys: MENTION_INFO_KEYS,
        run: () => {
          const at = editor && !editor.isDestroyed ? mentionAtCaret(editor) : undefined;
          const element = at && (editor!.view.nodeDOM(at.pos) as HTMLElement | null);
          if (!at || !element) return;
          const sceneId = editor!.state.doc.type.name === "chapter" ? (editor!.state.doc.resolve(at.pos).node(1).attrs.id as string) : undefined;
          // After the palette has closed and given focus back.
          requestAnimationFrame(() => onMention.show({ ...at, element, sceneId, via: "keyboard" }));
        },
      },
    ],
    [editor, view],
  );

  // Split the scene at the caret: the paragraph holding it starts the new scene.
  const structure = useStructure(novelId, novel, workspace);
  const [splitting, setSplitting] = useState<{ scene: string; block: number }>();
  const notify = useNotice((s) => s.show);
  useCommands(
    () => [
      {
        id: "writing.split",
        title: `Split the ${w.piece.one} at the caret`,
        group: w.content.One,
        run: () => {
          const at = editor && !editor.isDestroyed ? caretBlock(editor) : undefined;
          const scene = at && scenes.find((s) => s.file === at.sceneId);
          if (scene && at.block > 0) setSplitting({ scene: scene.id, block: at.block });
          else if (scene) notify({ message: `The caret is in the ${w.piece.one}'s first paragraph: put it in the paragraph that should start the new ${w.piece.one}.` });
        },
      },
    ],
    [editor, scenes, w],
  );

  // The editor's own commands, run on this editor; their shortcuts work in the text.
  useCommands(() => {
    const finding = findCommands(words);
    const group = (c: EditorCommand) => (finding.includes(c) ? "Find" : "Writing");
    return [...writingModeCommands, ...structureCommands, ...sessionCommands, ...finding, ...spellCommands, ...linkCommands].map((c: EditorCommand) => ({
      id: c.id,
      title: c.title,
      group: group(c),
      ...(c.keys ? { keys: c.keys } : {}),
      ...(c.isActive ? { isActive: () => c.isActive!() } : {}),
      run: () => c.run(editor),
    }));
  }, [editor, words]);

  // For the single-scene view, the chapter's count is the other scenes' plus this one's live count.
  // Find and replace searches every scene; open ones live in the editor. Scene IDs here are file paths.
  const manuscript: Manuscript = useMemo(
    () =>
      pieceSections(novel).map((c) => ({
        id: c.id,
        title: chapterTitle(novel, c),
        scenes: c.childIds.flatMap((id) => {
          const s = byId.get(id);
          return s ? [{ id: s.file, title: s.title, markdown: s.body }] : [];
        }),
      })),
    [novel, byId],
  );

  const replaceClosed = (changed: { id: string; markdown: string }[]) => {
    for (const { id: path, markdown } of changed) {
      // A run's other pieces may be open in their own editors: through the workspace, which they show.
      if ("run" in view && workspace.store.getState().files[path]) {
        workspace.change(path, markdown);
        continue;
      }
      void api.readFile(novelId, path).then(({ content, hash }) => api.writeFile(novelId, path, joinSceneFile({ ...splitSceneFile(content), body: markdown }), hash));
    }
  };

  const openScene = (path: string) => {
    const scene = novel.allPieces.find((s) => s.file === path);
    if (!scene) return;
    // In the chapter view, open the chapter holding it; otherwise the scene.
    if ("chapter" in view && !("scene" in view) && scene.sectionId) void navigate(`/novels/${novelId}/chapter/${scene.sectionId}`);
    else void navigate(`/novels/${novelId}/scene/${scene.id}`);
  };

  // A section's own page: its pieces, together (not one of them, nor a run of a module's).
  const sectionView = "run" in view || "scene" in view ? undefined : view.chapter;
  const heading = "run" in view ? view.run.heading : "scene" in view ? view.scene.title : chapterTitle(novel, view.chapter);

  // The pinned details under each scene's title, following the details as they change (not the text).
  const pinKeys = usePins((p) => p.keys);
  const frontMatters = scenes.map((s) => files[s.file]?.frontMatter ?? "").join("\0");
  const pinned = useMemo(
    () =>
      Object.fromEntries(
        scenes.flatMap((s) => {
          const f = files[s.file];
          const line = f && pinKeys.length ? pinnedLine(novel, readFrontMatter(joinSceneFile({ ...f, body: "" })) ?? {}, pinKeys) : "";
          return line ? [[s.file, line]] : [];
        }),
      ),
    [frontMatters, pinKeys, novel], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // The Scene tab shows the scene the caret is in, or one stepped to from it (◀ ▶) until the caret moves.
  const [stepped, setStepped] = useState<{ from: string; to: string }>();
  const atCaret = current && scenes.find((s) => s.id === current.id);
  useEffect(() => {
    if (!editor) return;
    const back = () => setStepped(undefined);
    editor.on("selectionUpdate", back);
    return () => void editor.off("selectionUpdate", back);
  }, [editor]);
  const detailsScene = (stepped && stepped.from === atCaret?.id && novel.allPieces.find((s) => s.id === stepped.to)) || atCaret;

  // The text scrolls on its own, so the sidebar beside it stays put.
  return (
    <div className="flex min-h-full flex-col max-md:flex-1 lg:h-full lg:min-h-0 lg:flex-row">
      <div className="flex min-w-0 flex-1 flex-col lg:overflow-y-auto">
      <NameReviewBar novelId={novelId} novel={novel} workspace={workspace} />
      {formatting && !narrow && <FormattingBar editor={editor} className="sticky top-0 z-10 border-b border-rule bg-paper px-6 py-1" />}
      <div
        className="mx-auto grid w-full max-w-[calc(var(--ghw-prose-measure)+3rem)] flex-1 content-start gap-3 px-6 py-6"
        onContextMenu={(e) => {
          // On a phone, a long-press is Android's: its own toolbar, with Raise an issue… added (#95).
          if (onAndroid) return;
          // On selected text in the editor, unless something there (the spelling menu) took the click.
          if (!editor || editor.isDestroyed || e.defaultPrevented || !editor.view.dom.contains(e.target as Node)) return;
          if (!selectedPassage(editor, novel)) return;
          // The desktop app's menu shows it with its own items.
          if (appContextMenu()) return contributeMenuItems(e.nativeEvent, { items: onSelection.map(({ label, run }) => ({ label, run })) });
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-xl font-semibold">{heading}</h1>
          {/* The length of what's open, by its title; in a chapter, a scene's is on its card, and the session's and today's are below. A run's pieces say their own. */}
          {"run" in view ? view.run.controls : <WordCount show={"scene" in view ? ["scene"] : ["chapter"]} words={words} />}
        </div>
        {"scene" in view && pinned[view.scene.file] && <p className="ghw-pinned -mt-2 text-[13px] text-muted">{pinned[view.scene.file]}</p>}
        {"run" in view && view.run.top}
        {/* A book in its kind's earlier shape (D23) has no scenes to add until it moves: said here, where
            they'd be added, and not only in the palette. */}
        {!("run" in view) && novel.kind.moveOn && (
          <div>
            <Button size="sm" onClick={() => useShapeMove.getState().ask("adding")}>
              <Plus className="size-4" aria-hidden />
              {novel.kind.moveOn.adding}
            </Button>
          </div>
        )}
        {sectionView && <SectionPanel novelId={novelId} novel={novel} workspace={workspace} section={sectionView} structure={structure} folded={folded} onFold={(id, fold) => setFolded((was) => (fold ? new Set([...was, id]) : new Set([...was].filter((x) => x !== id))))} />}
        {/* A folded piece's text is out of the way until it's unfolded (#217). */}
        {sectionView && folded.size > 0 && <style>{[...folded].flatMap((id) => (byId.get(id) ? [`.ghw-scene[data-scene="${CSS.escape(byId.get(id)!.file)}"]{display:none}`] : [])).join("\n")}</style>}
        {splitting && (
          <TitleDialog
            title={`Split the ${w.piece.one} here`}
            label={`Title of the new ${w.piece.one}`}
            action="Split"
            submit={(title) => structure.split(splitting.scene, splitting.block, title)}
            onClose={() => setSplitting(undefined)}
          />
        )}
        <FindReplace manuscript={manuscript} editor={editor ?? null} onReplace={replaceClosed} onOpenScene={openScene} words={words} />
        {"run" in view ? (
          <RunPieces
            key={view.run.key}
            run={view.run}
            workspace={workspace}
            piece={w.piece.one}
            label={(piece) => `${w.piece.One} text: ${piece.title}`}
            tools={runTools}
            onFocus={(editor, piece) => {
              setEditor(editor);
              setRunPiece(piece);
            }}
          />
        ) : !("scene" in view) && scenes.length === 0 ? (
          <EmptyChapter autofocus={autofocus} onAdd={(title) => structure.createScene(view.chapter.id, title)} />
        ) : !loaded ? (
          <p role="status" className="text-muted">
            Opening…
          </p>
        ) : "scene" in view ? (
          <SceneEditor
            key={view.scene.file}
            label={`${w.piece.One} text`}
            sceneId={view.scene.file}
            markdown={files[view.scene.file]!.body}
            onChange={(md) => workspace.change(view.scene.file, md)}
            onReady={setEditor}
            autofocus={autofocus}
            entities={entities}
            newEntry={newEntry}
            notNames={notNames}
            issueMarks={issueMarks}
            onMention={onMention}
            pictureUrl={pictureUrl}
            pictures={pictures}
            {...(spell ? { spell } : {})}
          />
        ) : (
          <ChapterEditor
            key={view.chapter.id}
            label={`${w.level(view.chapter.level).One} text`}
            words={words}
            scenes={scenes.map((s) => ({ id: s.file, title: s.title, markdown: files[s.file]!.body }))}
            pinned={pinned}
            onChange={(changed) => changed.forEach((c) => workspace.change(c.id, c.markdown))}
            onReady={setEditor}
            autofocus={autofocus}
            entities={entities}
            newEntry={newEntry}
            notNames={notNames}
            issueMarks={issueMarks}
            onMention={onMention}
            pictureUrl={pictureUrl}
            pictures={pictures}
            {...(spell ? { spell } : {})}
          />
        )}
      </div>
      <StatusBar novelId={novelId} workspace={workspace} editor={editor} picture={(file) => askPicture(editor, file)} selection={onSelection.map(({ label, icon, run }) => ({ label, ...(icon ? { icon } : {}), run }))} />
      </div>
      {raising || issueOpen || taskOpen ? (
        // An issue being raised or read takes the sidebar's place until it's closed: beside the text,
        // or on a narrow screen over it, as the sidebar's sheet is.
        <div className="fixed inset-y-0 right-0 z-40 w-[28rem] max-w-[90vw] shrink-0 overflow-y-auto border-l border-rule bg-panel shadow-xl lg:relative lg:inset-auto lg:z-auto lg:max-w-none lg:shadow-none">
          {keeps ? <RaiseTaskPanel novelId={novelId} novel={novel} /> : <RaisePanel novelId={novelId} novel={novel} />}
          {!raising && (keeps ? <TaskPanel novelId={novelId} novel={novel} /> : <IssuePanel novelId={novelId} />)}
        </div>
      ) : (
        !focusMode && (
          <RightSidebar
            toText={toText}
            labels={{ scene: w.piece.One, entry: recordShown ? word(recordShown.noun).Short : w.entity.One }}
            content={{
              scene: detailsScene ? (
                <SceneDetails
                  key={detailsScene.file}
                  novelId={novelId}
                  novel={novel}
                  workspace={workspace}
                  path={detailsScene.file}
                  title={detailsScene.title}
                  onStep={(to) => atCaret && setStepped({ from: atCaret.id, to })}
                  newEntry={newEntry.create}
                  issues={repo && !keeps ? anchored.filter((a) => a.scene === detailsScene.file).map(({ number, title }) => ({ number, title })) : undefined}
                  onOpenIssue={(n) => issueMarks.onOpen([n])}
                />
              ) : (
                <p className="p-4 text-sm text-muted">{loaded ? `${w.piece.A}’s details show here once the ${w.level(pieceLevel(novel)).one} has one.` : "Opening…"}</p>
              ),
              notes: detailsScene ? (
                <SceneNotes key={detailsScene.id} novelId={novelId} novel={novel} workspace={workspace} scene={detailsScene} spell={spell} />
              ) : (
                <p className="p-4 text-sm text-muted">{loaded ? `${w.piece.A}’s notes show here once the ${w.level(pieceLevel(novel)).one} has one.` : "Opening…"}</p>
              ),
              entry: <EntryTab novelId={novelId} novel={novel} workspace={workspace} spell={spell} />,
            }}
          />
        )
      )}
      {menu && (
        <SelectionMenu
          at={menu}
          onClose={(back) => {
            setMenu(undefined);
            if (back && editor && !editor.isDestroyed) editor.commands.focus(null, { scrollIntoView: false });
          }}
          items={onSelection.map(({ label, run }) => ({
            label,
            run: () => {
              setMenu(undefined);
              run();
            },
          }))}
        />
      )}
      <AddToEntryDialog novelId={novelId} novel={novel} workspace={workspace} />
      {pictureDialog}
      <NameEntryDialog novel={novel} />
      <MentionCard novelId={novelId} novel={novel} />
    </div>
  );
}

/** What can be done with the selected text: a menu at the pointer, by keyboard too (Escape returns to the text). */
function SelectionMenu({ at, onClose, items }: { at: { x: number; y: number }; onClose: (back: boolean) => void; items: { label: string; run: () => void }[] }) {
  const menu = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    // On Linux and macOS the menu opens as the button goes down; the editor takes the focus back as it
    // comes up: take it again then.
    const refocus = () => setTimeout(() => first.current?.focus());
    // Closed by a click anywhere else (not by losing focus, for the same reason).
    const outside = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && onClose(false);
    document.addEventListener("mouseup", refocus, { once: true });
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("mouseup", refocus);
      document.removeEventListener("pointerdown", outside);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      ref={menu}
      role="menu"
      aria-label="Selected text"
      onKeyDown={(e) => {
        if (e.key === "Escape" || e.key === "Tab") {
          e.preventDefault();
          onClose(true);
        }
      }}
      style={{ left: Math.min(at.x, window.innerWidth - 220), top: Math.min(at.y, window.innerHeight - 20 - 36 * items.length) }}
      className="fixed z-50 grid min-w-48 rounded-md border border-rule bg-raised p-1 text-sm shadow-lg"
    >
      {items.map((item, i) => (
        <button
          key={item.label}
          ref={i === 0 ? first : undefined}
          type="button"
          role="menuitem"
          onClick={item.run}
          onKeyDown={(e) => {
            // Up and down between the items, as a menu.
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const all = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
            all[(all.indexOf(e.currentTarget) + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
          }}
          className="rounded px-2 py-1.5 text-left hover:bg-accent-soft focus:bg-accent-soft focus:outline-none"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** A chapter with no scenes yet: there's nothing to write in until it has one. */
function EmptyChapter({ autofocus, onAdd }: { autofocus: boolean; onAdd: (title: string) => Promise<unknown> }) {
  const [adding, setAdding] = useState(false);
  const w = useWords();
  // The level that holds pieces: the innermost.
  const section = w.level(useBookKind().levels.at(-1)?.key ?? "");
  return (
    <div className="grid justify-items-start gap-3 rounded-lg border border-dashed border-rule px-5 py-6">
      <p>
        This {section.one} has no {w.piece.many} yet.
      </p>
      <Button autoFocus={autofocus} onClick={() => setAdding(true)}>
        <Plus className="size-4" aria-hidden /> Add {w.piece.a}
      </Button>
      {adding && <TitleDialog title={`New ${w.piece.one}`} action={`Add ${w.piece.one}`} submit={onAdd} onClose={() => setAdding(false)} />}
    </div>
  );
}

/**
 * Under the text, quietly: Dictate where the app can hear, the writing session's words, and today's
 * against the daily goal. In focus mode, only while the count is pinned there. On a phone while
 * writing, the writing bar instead (#96), on top of the keyboard: the page ends there.
 */
function StatusBar({ novelId, workspace, editor, selection, picture }: { novelId: string; workspace: Workspace; editor: Editor | undefined; selection: BarAction[]; picture: (file: File) => void }) {
  const hidden = useWritingModes((m) => m.focus && !m.pinCount);
  const words = editorWords(useBookKind());
  const narrow = useNarrow();
  const focused = useTextFocused();
  const writing = narrow && focused;
  // On a phone, above the book's bar while it's there (#100): it gives way to the keyboard.
  const above = useBookBar() ? "bottom-[4.75rem]" : "bottom-0";
  const formatting = useFormattingBar((f) => f.shown);
  if (writing)
    return (
      <div data-covers-text className={cn("sticky z-10 border-t border-rule bg-paper px-1 py-1 text-[13px] text-muted", above)}>
        {formatting && <FormattingBar editor={editor} phone className="border-b border-rule pb-1" />}
        <WritingBar editor={editor} dictate={<DictateButton editor={editor} bar />} selection={selection} picture={picture} />
      </div>
    );
  if (hidden) return null;
  return (
    <div data-covers-text className={cn("sticky z-10 flex flex-wrap items-baseline justify-end gap-x-4 gap-y-1 border-t border-rule bg-paper px-6 py-1.5 text-[13px] text-muted", above)}>
      <DictateButton editor={editor} />
      {!narrow && <FormattingToggle />}
      <WordCount show={["session"]} label="This session" words={words} />
      <TodayCount novelId={novelId} workspace={workspace} />
    </div>
  );
}
