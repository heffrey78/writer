import type { Content } from "@tiptap/core";
import type { Fragment, Node } from "@tiptap/pm/model";
import { Dropcursor, Gapcursor, Placeholder, UndoRedo } from "@tiptap/extensions";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { chapterContent, loadChapter, parseChapter, replaceScene, Scene, type SceneMarkdown, type SceneSource } from "./chapter.ts";
import type { EditorWords } from "./words.ts";
import { dispatchAside, loadMarkdown, setInitialMarkdown } from "./editor.ts";
import { Picture, proseContent } from "./extensions.ts";
import { DictationExtension, leaveDictation } from "./dictation.ts";
import { FootnotesExtension } from "./footnotes.ts";
import { FindExtension } from "./find.ts";
import { SearchHighlightExtension } from "./search.ts";
import { SelectFocusExtension } from "./select-focus.ts";
import { IssueMarksExtension, refreshIssueMarks, type AnchoredIssue } from "./issue-marks.ts";
import { PinnedLinesExtension, refreshPinnedLines } from "./pinned-lines.ts";
import { LinkSuggestExtension, linkSuggestKey } from "./link-suggest.ts";
import type { NotName } from "@writer/core";
import { MentionInfoExtension, type MentionTarget } from "./mention-info.ts";
import { PicturesExtension, type PictureCallbacks, type PictureMenuOpening } from "./pictures.ts";
import { LinksExtension } from "./links.ts";
import { TrailingParagraphExtension } from "./trailing.ts";
import { MentionSuggestExtension, type MentionEntity, type MentionType } from "./mention-suggest.ts";
import { SpellCheckExtension, type SpellService } from "./spell.ts";
import { writingModes, WritingModesExtension, type WritingModes } from "./modes.ts";
import { liveCounts, sessionWords, WordCountExtension, writingSession } from "./wordcount.ts";
import { serializeProse } from "./markdown.ts";

export interface SceneEditorProps {
  /**
   * The scene body (Markdown after the front matter). A value other than the editor's own last
   * output is loaded as a new document, discarding unreported edits. To switch scenes, give
   * each scene its own `key` so pending edits are reported for the scene they belong to.
   */
  markdown: string;
  /** Called with the new body once typing pauses, and straight away on blur, page hide and unmount. */
  onChange?: (markdown: string) => void;
  /** How long typing must pause before onChange, in milliseconds. */
  changeDelay?: number;
  /** Accessible name of the text area. */
  label: string;
  placeholder?: string;
  /** Put the caret in the text once it's shown, without scrolling to it. */
  autofocus?: boolean;
  className?: string;
  /** Receives the TipTap editor once it exists, for commands and state outside the component. */
  onReady?: (editor: Editor) => void;
  /** The scene's ID, for word counts across the writing session. */
  sceneId?: string;
  /** Spell checking: the checker, and where to save words added to the novel's dictionary. */
  spell?: SpellProps;
  /** What @ suggests: the story bible's entries. */
  entities?: readonly MentionEntity[];
  /** "New <type>" in the @ menu: the types, and a function making an entry that returns its ID at once. */
  newEntry?: NewEntryProps;
  /** Open issues about passages, shown in the margin beside them; `onOpen` gets the ones chosen. */
  issueMarks?: IssueMarksProps;
  /** A mention was hovered, or Alt+Enter pressed beside one: for a card about its entity. */
  onMention?: MentionCallbacks;
  /** Words that aren't the entry they look like (D19): not underlined, and how to keep another. */
  notNames?: NotNamesProps;
  /** Where a picture in the text loads from, given its repository path (images/…): the app's server. */
  pictureUrl?: (path: string) => string | undefined;
  /** Image files dropped or pasted in, and a picture to change: for the app to ask about and save. */
  pictures?: PictureCallbacks;
}

export interface SpellProps {
  service: SpellService;
  onAddWord?: (word: string) => void;
}

/** The spell-check extension for an editor; `onAddWord` reads the latest prop, as extensions are set up once. */
function useSpellExtension(spell: SpellProps | undefined) {
  const latest = useRef(spell);
  latest.current = spell;
  return SpellCheckExtension.configure({
    service: spell?.service ?? null,
    onAddWord: spell?.onAddWord ? (word) => latest.current?.onAddWord?.(word) : undefined,
  });
}

export interface MentionCallbacks {
  show: (target: MentionTarget) => void;
  /** The pointer left the mention. */
  leave: () => void;
}

/** Mention hover and shortcut, calling the latest `onMention` prop. */
function useMentionInfoExtension(callbacks: MentionCallbacks | undefined) {
  const latest = useRef(callbacks);
  latest.current = callbacks;
  return MentionInfoExtension.configure({ onShow: (t) => latest.current?.show(t), onLeave: () => latest.current?.leave() });
}

/**
 * Getting around tables and pictures (D10): a line to write on after a scene ending in one, the gap
 * cursor between two (a caret where there's no text), and a mark where something dragged will land.
 */
const movingAround = [TrailingParagraphExtension, Gapcursor, Dropcursor.configure({ color: false, width: 3, class: "ghw-dropcursor" })];

/**
 * Focus a new editor without scrolling: a piece opens at its page's top, with its title and details in
 * sight, however far down its text begins, and the caret waits in the text. The first key typed brings
 * it into view. TipTap's own autofocus scrolls to the caret (in typewriter mode, to its line), so this
 * does its work: TipTap's runs a moment after the editor is mounted, in a timeout, and this timeout, set
 * as the editor mounts, runs just before it.
 *
 * ProseMirror's focus, not TipTap's command, even one told not to scroll: in WebKit the command focuses
 * the text before its selection is in the page, which ProseMirror takes for the browser losing the
 * caret, and scrolls to the one it puts back. The selection is at the start already, as the editor is made.
 *
 * A dialog opened meanwhile keeps the focus, such as the palette opened while a scene was still
 * loading: what's typed in it mustn't land in the text. One on its way out (closed, while it fades)
 * doesn't.
 *
 * TipTap makes the editor as React renders it, which may be a while before React shows it: a phone's
 * Go to that made a new scene was still on the page, holding the focus, and the text never took it
 * (CI). An editor not on the page yet is focused once it is, unless a dialog has the focus by then.
 */
function focusInPlace({ editor }: { editor: Editor }) {
  if (!editor.options.autofocus) return;
  const focus = () => {
    const dialog = document.activeElement?.closest('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])');
    if (!dialog || dialog.contains(editor.view.dom)) editor.view.focus();
  };
  setTimeout(() => {
    if (editor.isDestroyed) return;
    editor.options.autofocus = false;
    if (editor.view.dom.isConnected) return focus();
    let frames = 0;
    const shown = () => {
      if (editor.isDestroyed || ++frames > SHOWN_WITHIN) return;
      if (!editor.view.dom.isConnected) return void requestAnimationFrame(shown);
      focus();
    };
    requestAnimationFrame(shown);
  });
}

/** How many frames a new editor may wait to be shown and still take the focus: about two seconds. */
const SHOWN_WITHIN = 120;

/** Pictures dropped, pasted, changed (Enter or a double-click on one), replaced (Change… on its toolbar) or asked for their menu (#371), handed to the latest `pictures` prop. */
function usePicturesExtension(callbacks: PictureCallbacks | undefined) {
  const latest = useRef(callbacks);
  latest.current = callbacks;
  return PicturesExtension.configure({
    callbacks: () => ({
      ...(latest.current?.add ? { add: (files: File[], at: number) => latest.current?.add?.(files, at) } : {}),
      ...(latest.current?.edit ? { edit: (at: number) => latest.current?.edit?.(at) } : {}),
      ...(latest.current?.change ? { change: (at: number) => latest.current?.change?.(at) } : {}),
      ...(latest.current?.menu ? { menu: (at: number, how: PictureMenuOpening) => latest.current?.menu?.(at, how) } : {}),
    }),
  });
}

export interface IssueMarksProps {
  issues: readonly AnchoredIssue[];
  onOpen: (numbers: number[]) => void;
}

/** Margin markers for the latest `issueMarks` prop, placed again when the issues change. */
function useIssueMarksExtension(issueMarks: IssueMarksProps | undefined) {
  const latest = useRef(issueMarks);
  latest.current = issueMarks;
  return IssueMarksExtension.configure({ issues: () => latest.current?.issues ?? [], onOpen: (n) => latest.current?.onOpen(n) });
}

/** Re-place the markers when the list of issues changes (not on every render). */
function useIssueMarksRefresh(editor: Editor | null, issueMarks: IssueMarksProps | undefined) {
  const key = JSON.stringify(issueMarks?.issues ?? []);
  useEffect(() => {
    if (editor) refreshIssueMarks(editor);
  }, [editor, key]);
}

export interface NewEntryProps {
  types: readonly MentionType[];
  create: (type: string, name: string) => string | undefined;
  /** Ask for a new entry's name (a dialog), for "New <type>…" chosen right after @: undefined if cancelled. */
  ask?: (type: string) => Promise<string | undefined>;
}

export interface NotNamesProps {
  /** The "Not a name here" judgements about the pieces shown (D19): those words aren't underlined. */
  judgements: readonly NotName[];
  /** Keep a new one, from "Not a name here" on the underlined word at the caret. */
  onNotName: (judgement: NotName) => void;
}

const NO_JUDGEMENTS: readonly NotName[] = [];

/** @ suggestions and link suggestions over the latest `entities`, `newEntry` and `notNames` props, as extensions are set up once. */
function useMentionExtension(entities: readonly MentionEntity[] | undefined, newEntry: NewEntryProps | undefined, notNames?: NotNamesProps, piece?: string) {
  const latest = useRef({ entities, newEntry, notNames, piece });
  latest.current = { entities, newEntry, notNames, piece };
  const read = () => latest.current.entities ?? [];
  return [
    MentionSuggestExtension.configure({
      entities: read,
      types: () => latest.current.newEntry?.types ?? [],
      onCreate: (type, name) => latest.current.newEntry?.create(type, name),
      // Set up once, like the editor's extensions: "New <type>…" right after @ only if the app can ask.
      ...(newEntry?.ask ? { askName: (type: string) => latest.current.newEntry?.ask?.(type) ?? Promise.resolve(undefined) } : {}),
    }),
    LinkSuggestExtension.configure({
      entities: read,
      notNames: () => latest.current.notNames?.judgements ?? NO_JUDGEMENTS,
      piece: () => latest.current.piece,
      onNotName: (j) => latest.current.notNames?.onNotName(j),
    }),
  ];
}

/** Underline again when the judgements change (not on every render). */
function useNotNamesRefresh(editor: Editor | null, notNames: NotNamesProps | undefined) {
  const judgements = notNames?.judgements;
  useEffect(() => {
    if (editor && !editor.isDestroyed) dispatchAside(editor.view, (state) => state.tr.setMeta(linkSuggestKey, true));
  }, [editor, judgements]);
}

/** A WYSIWYG editor for one scene's prose. */
/** The prose's extensions with pictures loading from `url`, when the app says where. */
function withPictures<T>(content: T[], url: ((path: string) => string | undefined) | undefined): T[] {
  return url ? content.map((e) => ((e as unknown) === Picture ? (Picture.configure({ url }) as T) : e)) : content;
}

export function SceneEditor({
  markdown,
  onChange,
  changeDelay = 300,
  label,
  placeholder = "Start writing…",
  autofocus = false,
  className,
  onReady,
  sceneId = "scene",
  spell,
  entities,
  newEntry,
  issueMarks,
  onMention,
  notNames,
  pictureUrl,
  pictures,
}: SceneEditorProps) {
  const picturesExtension = usePicturesExtension(pictures);
  const spellExtension = useSpellExtension(spell);
  const mentionExtension = useMentionExtension(entities, newEntry, notNames, sceneId);
  const issueMarksExtension = useIssueMarksExtension(issueMarks);
  const mentionInfo = useMentionInfoExtension(onMention);
  const callbacks = useRef({ onChange, onReady });
  callbacks.current = { onChange, onReady };
  // Read as it's needed, not when the editor is made: a run keeps the editor of the place where a
  // piece began once the piece is made, and from then on it writes that piece.
  const scene = useRef(sceneId);
  scene.current = sceneId;
  // The Markdown the editor last loaded or reported, to tell its own output from a new value.
  const known = useRef(markdown);
  const pending = useRef<{ doc: Node; timer: ReturnType<typeof setTimeout> } | null>(null);

  const flush = useRef(() => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    const md = serializeProse(p.doc);
    if (md === known.current) return;
    known.current = md;
    callbacks.current.onChange?.(md);
  }).current;

  const editor = useEditor({
    extensions: [
      ...withPictures(proseContent, pictureUrl),
      UndoRedo,
      SelectFocusExtension,
      issueMarksExtension,
      WritingModesExtension,
      WordCountExtension.configure({ sceneId: () => scene.current }),
      DictationExtension,
      FindExtension,
      SearchHighlightExtension,
      spellExtension,
      ...mentionExtension,
      mentionInfo,
      FootnotesExtension,
      picturesExtension,
      LinksExtension,
      ...movingAround,
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, class: "ghw-prose" },
    },
    autofocus,
    onMount: focusInPlace,
    onBeforeCreate: ({ editor }) => setInitialMarkdown(editor, known.current),
    onUpdate: ({ editor }) => {
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = { doc: editor.state.doc, timer: setTimeout(flush, changeDelay) };
    },
    onBlur: flush,
  });

  // From the instance useEditor returns: under StrictMode TipTap creates a second editor and
  // destroys it, and both fire their own create and mount events.
  useEffect(() => {
    if (editor) callbacks.current.onReady?.(editor);
  }, [editor]);

  useEffect(() => {
    if (!editor || markdown === known.current) return;
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
    known.current = markdown;
    loadMarkdown(editor, markdown);
  }, [editor, markdown]);

  useIssueMarksRefresh(editor, issueMarks);
  useNotNamesRefresh(editor, notNames);
  useFlushOnLeave(flush, editor);

  return <EditorContent editor={editor} className={className} />;
}

/** The writing modes (focus, dimming, typewriter), for the app to hide its chrome in focus mode. */
export function useWritingModes(): WritingModes;
export function useWritingModes<T>(select: (modes: WritingModes) => T): T;
export function useWritingModes<T>(select: (modes: WritingModes) => T = (m) => m as T): T {
  return useStore(writingModes, select);
}

/**
 * Report pending changes when the page is hidden or closed, and on unmount: with the words being
 * dictated written first, so they're reported with the rest.
 */
function useFlushOnLeave(flush: () => void, editor: Editor | null) {
  useEffect(() => {
    const leave = (behind = false) => {
      if (editor) leaveDictation(editor, behind);
      flush();
    };
    // Hidden, the page is still there behind: only the app knows whether dictation goes on (#262).
    const onHide = () => document.visibilityState === "hidden" && leave(true);
    const onPageHide = () => leave();
    // Android's app goes to the background without hiding its page: its plugin says so instead.
    const onBehind = () => leave(true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("writer-background", onBehind);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("writer-background", onBehind);
      leave();
    };
  }, [flush, editor]);
}

export interface ChapterEditorProps {
  /**
   * The chapter's scenes in reading order. A scene whose markdown isn't the editor's own last
   * output for it is replaced in place (other scenes and the undo history stay); a different
   * set or order of scenes reloads the chapter. Give each chapter its own `key`.
   */
  scenes: SceneSource[];
  /** Called with the scenes whose body changed, once typing pauses, and straight away on blur, page hide and unmount. */
  onChange?: (changed: SceneMarkdown[]) => void;
  /** How long typing must pause before onChange, in milliseconds. */
  changeDelay?: number;
  /** Accessible name of the text area. */
  label: string;
  /** The book's words: a scene's boundary is named with its piece's ("Scene: The Station"). */
  words: EditorWords;
  /** Put the caret in the text once it's shown, without scrolling to it. */
  autofocus?: boolean;
  className?: string;
  /** Receives the TipTap editor once it exists, for commands and state outside the component. */
  onReady?: (editor: Editor) => void;
  /** Spell checking: the checker, and where to save words added to the novel's dictionary. */
  spell?: SpellProps;
  /** What @ suggests: the story bible's entries. */
  entities?: readonly MentionEntity[];
  /** "New <type>" in the @ menu: the types, and a function making an entry that returns its ID at once. */
  newEntry?: NewEntryProps;
  /** Open issues about passages, shown in the margin beside them; `onOpen` gets the ones chosen. */
  issueMarks?: IssueMarksProps;
  /** A mention was hovered, or Alt+Enter pressed beside one: for a card about its entity. */
  onMention?: MentionCallbacks;
  /** Words that aren't the entry they look like (D19): not underlined, and how to keep another. */
  notNames?: NotNamesProps;
  /** A line of pinned details under each scene's title, by scene ID; display only. */
  pinned?: Readonly<Record<string, string>>;
  /** Where a picture in the text loads from, given its repository path (images/…): the app's server. */
  pictureUrl?: (path: string) => string | undefined;
  /** Image files dropped or pasted in, and a picture to change: for the app to ask about and save. */
  pictures?: PictureCallbacks;
}

/**
 * A chapter as one continuous, editable text, with each scene still its own file: edits are
 * reported per scene, and ordinary editing can't merge, split or delete scenes.
 */
export function ChapterEditor({
  scenes,
  onChange,
  changeDelay = 300,
  label,
  words,
  autofocus = false,
  className,
  onReady,
  spell,
  entities,
  newEntry,
  issueMarks,
  onMention,
  notNames,
  pinned,
  pictureUrl,
  pictures,
}: ChapterEditorProps) {
  const picturesExtension = usePicturesExtension(pictures);
  const spellExtension = useSpellExtension(spell);
  const latestPinned = useRef(pinned);
  latestPinned.current = pinned;
  const pinnedLines = useRef(PinnedLinesExtension.configure({ lines: () => latestPinned.current ?? {} })).current;
  const mentionExtension = useMentionExtension(entities, newEntry, notNames);
  const issueMarksExtension = useIssueMarksExtension(issueMarks);
  const mentionInfo = useMentionInfoExtension(onMention);
  const callbacks = useRef({ onChange, onReady });
  callbacks.current = { onChange, onReady };
  // Per scene: the Markdown last loaded or reported, and the content it was serialized from.
  // Content identity tells which scenes an edit touched; title changes keep content as is.
  const known = useRef(new Map(scenes.map((s) => [s.id, s.markdown])));
  const reported = useRef(new Map<string, Fragment>());
  const pending = useRef<{ doc: Node; timer: ReturnType<typeof setTimeout> } | null>(null);

  const remember = (doc: Node) => {
    reported.current = new Map();
    doc.forEach((scene) => reported.current.set(scene.attrs.id, scene.content));
  };

  const flush = useRef(() => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    const changed: SceneMarkdown[] = [];
    p.doc.forEach((scene) => {
      const id: string = scene.attrs.id;
      if (reported.current.get(id) === scene.content) return;
      reported.current.set(id, scene.content);
      const markdown = serializeProse(scene);
      if (markdown === known.current.get(id)) return;
      known.current.set(id, markdown);
      changed.push({ id, markdown });
    });
    if (changed.length) callbacks.current.onChange?.(changed);
  }).current;

  const editor = useEditor({
    extensions: [...withPictures(chapterContent, pictureUrl).map((e) => ((e as unknown) === Scene ? Scene.configure({ label: words.piece.One }) : e)), UndoRedo, SelectFocusExtension, issueMarksExtension, pinnedLines, WritingModesExtension, WordCountExtension, DictationExtension, FindExtension, SearchHighlightExtension, spellExtension, ...mentionExtension, mentionInfo, FootnotesExtension, picturesExtension, LinksExtension, ...movingAround],
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, class: "ghw-prose ghw-chapter" },
    },
    autofocus,
    onMount: focusInPlace,
    onBeforeCreate: ({ editor }) => {
      editor.options.content = parseChapter(scenes, editor.schema) as unknown as Content;
    },
    onUpdate: ({ editor }) => {
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = { doc: editor.state.doc, timer: setTimeout(flush, changeDelay) };
    },
    onBlur: flush,
  });

  useEffect(() => {
    if (!editor) return;
    remember(editor.state.doc);
    callbacks.current.onReady?.(editor);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const ids: string[] = [];
    editor.state.doc.forEach((scene) => void ids.push(scene.attrs.id));
    if (ids.join("\n") !== scenes.map((s) => s.id).join("\n")) {
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = null;
      known.current = new Map(scenes.map((s) => [s.id, s.markdown]));
      loadChapter(editor, scenes);
      remember(editor.state.doc);
      return;
    }
    for (const scene of scenes) {
      if (scene.markdown !== known.current.get(scene.id)) {
        known.current.set(scene.id, scene.markdown);
        replaceScene(editor, scene);
        const node = findScene(editor.state.doc, scene.id);
        if (node) reported.current.set(scene.id, node.content);
      } else if ((scene.title ?? "") !== findScene(editor.state.doc, scene.id)?.attrs.title) {
        setSceneTitle(editor, scene.id, scene.title ?? "");
      }
    }
    // Pending edits elsewhere in the chapter are reported from the document with the new scene.
    if (pending.current) pending.current.doc = editor.state.doc;
  }, [editor, scenes]);

  useIssueMarksRefresh(editor, issueMarks);
  useNotNamesRefresh(editor, notNames);
  const pinnedKey = JSON.stringify(pinned ?? {});
  useEffect(() => {
    if (editor) refreshPinnedLines(editor);
  }, [editor, pinnedKey]);
  useFlushOnLeave(flush, editor);

  return <EditorContent editor={editor} className={className} />;
}

function findScene(doc: Node, id: string): Node | undefined {
  let found: Node | undefined;
  doc.forEach((scene) => void (scene.attrs.id === id && (found = scene)));
  return found;
}

function setSceneTitle(editor: Editor, id: string, title: string) {
  let pos = -1;
  editor.state.doc.forEach((scene, offset) => void (scene.attrs.id === id && (pos = offset)));
  if (pos >= 0) editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "title", title).setMeta("addToHistory", false));
}

export interface WordCountProps {
  /** Words in the whole chapter, when the editor shows a single scene and the app knows the rest. */
  chapterWords?: number;
  /** Which counts to show (all by default). */
  show?: readonly ("scene" | "chapter" | "session")[];
  /** Its name for screen readers ("Word count"). */
  label?: string;
  /** The book's words for the scene's and chapter's counts. */
  words: EditorWords;
  className?: string;
}

const format = new Intl.NumberFormat();
const signed = (n: number) => (n > 0 ? `+${format.format(n)}` : n < 0 ? `−${format.format(-n)}` : "0");

/**
 * Scene, chapter and session word counts. It follows the editor the writer last used, and hides in
 * focus mode unless the count is pinned. A scene's or a chapter's count shown alone says "Words":
 * "Chapter 231" reads as the chapter's number.
 */
export function WordCount({ chapterWords, show = ["scene", "chapter", "session"], label = "Word count", words: names, className }: WordCountProps) {
  const counts = useStore(liveCounts);
  const session = useStore(writingSession);
  const hidden = useWritingModes((m) => m.focus && !m.pinCount);
  const words = sessionWords(session);
  const chapter = counts.view === "chapter" ? counts.chapter : chapterWords;
  const alone = !(show.includes("scene") && show.includes("chapter"));

  return (
    <div className={["ghw-wordcount", className].filter(Boolean).join(" ")} role="group" aria-label={label} hidden={hidden}>
      {show.includes("scene") && (
        <span>
          {alone ? "Words" : names.piece.One} <strong>{format.format(counts.scene)}</strong>
        </span>
      )}
      {show.includes("chapter") && chapter !== undefined && (
        <span>
          {alone ? "Words" : names.section.One} <strong>{format.format(chapter)}</strong>
        </span>
      )}
      {show.includes("session") && (
        <span className="ghw-session">
          Session <strong>{signed(words)}</strong>
        </span>
      )}
    </div>
  );
}

export { FindReplace, type FindReplaceProps } from "./find-panel.tsx";
export type { SpellService } from "./spell.ts";
export { ConflictResolver, type ConflictFileView, type ConflictResolverProps, type ResolvedFile } from "./conflict-resolver.tsx";
