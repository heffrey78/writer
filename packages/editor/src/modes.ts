import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { createStore } from "zustand/vanilla";

/*
 * Writing modes: focus mode (the app hides its chrome; optionally everything but the current
 * paragraph is dimmed) and typewriter scrolling (the caret line stays at a fixed height).
 * They are settings of the writer, not of a scene, so one store holds them for every editor and
 * for the app shell, and keeps them between sessions.
 */

export interface WritingModes {
  /** Focus mode: the app hides everything but the text. */
  focus: boolean;
  /** In focus mode, dim every paragraph except the current one. */
  dim: boolean;
  /** Keep the caret line at a fixed height while typing and moving by keyboard. */
  typewriter: boolean;
  /** Keep the word count visible in focus mode. */
  pinCount: boolean;
  /** Underline misspelled words (when the app provides a spell checker). */
  spellcheck: boolean;
  /** Underline names of bible entries written without a mention, offering to link them. */
  linkSuggestions: boolean;
}

export type WritingMode = keyof WritingModes;

interface WritingModesStore extends WritingModes {
  toggle(mode: WritingMode): void;
  set(modes: Partial<WritingModes>): void;
}

/** Where the caret line sits in typewriter mode, as a fraction of the scrolling area's height. */
export const TYPEWRITER_LINE = 0.4;

// Storage can be missing or throw (private windows, blocked site data): the modes then just
// don't persist.
const storage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
    } catch {}
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {}
  },
};

export const writingModes = createStore<WritingModesStore>()(
  persist(
    (set) => ({
      focus: false,
      dim: false,
      typewriter: false,
      pinCount: false,
      spellcheck: true,
      linkSuggestions: false,
      toggle: (mode) => set((s) => ({ [mode]: !s[mode] })),
      set: (modes) => set(modes),
    }),
    {
      name: "writer:writing-modes",
      storage: createJSONStorage(() => storage),
      partialize: ({ focus, dim, typewriter, pinCount, spellcheck, linkSuggestions }) => ({ focus, dim, typewriter, pinCount, spellcheck, linkSuggestions }),
    },
  ),
);

/** A named action for the command palette, with its default shortcut in TipTap notation. */
export interface EditorCommand {
  id: string;
  title: string;
  /** Default shortcut, e.g. "Mod-Shift-f", or undefined for none. */
  keys?: string;
  run(editor?: Editor): void;
  /** For toggles: whether the setting is on. */
  isActive?(): boolean;
}

function toggleMode(mode: WritingMode, editor?: Editor) {
  writingModes.getState().toggle(mode);
  // Back to the text with the selection as it was, e.g. when run from the palette.
  if (editor && !editor.isDestroyed) editor.commands.focus(null, { scrollIntoView: false });
}

export const writingModeCommands: EditorCommand[] = [
  {
    id: "editor.toggleFocusMode",
    title: "Focus mode",
    keys: "Mod-Shift-f",
    run: (editor) => toggleMode("focus", editor),
    isActive: () => writingModes.getState().focus,
  },
  {
    id: "editor.toggleTypewriterScrolling",
    title: "Typewriter scrolling",
    keys: "Mod-Shift-l",
    run: (editor) => toggleMode("typewriter", editor),
    isActive: () => writingModes.getState().typewriter,
  },
  {
    id: "editor.toggleFocusDimming",
    title: "Dim all but the current paragraph in focus mode",
    run: (editor) => toggleMode("dim", editor),
    isActive: () => writingModes.getState().dim,
  },
  {
    id: "editor.togglePinnedWordCount",
    title: "Show the word count in focus mode",
    run: (editor) => toggleMode("pinCount", editor),
    isActive: () => writingModes.getState().pinCount,
  },
];

const modesKey = new PluginKey<DecorationSet>("ghwWritingModes");

/** Writing-mode shortcuts, classes on the editor and typewriter scrolling. */
export const WritingModesExtension = Extension.create({
  name: "writingModes",
  addKeyboardShortcuts() {
    const shortcuts: Record<string, () => boolean> = {};
    for (const command of writingModeCommands) {
      if (command.keys) shortcuts[command.keys] = () => (command.run(this.editor), true);
    }
    return shortcuts;
  },
  addProseMirrorPlugins() {
    return [writingModesPlugin()];
  },
});

function writingModesPlugin(): Plugin {
  // Typewriter scrolling follows typing and keyboard movement, not clicks: recentring under
  // the pointer would move the text the writer just aimed at. So selection changes recentre
  // only when the last input was a key.
  let lastInput: "key" | "pointer" = "pointer";
  return new Plugin({
    key: modesKey,
    state: {
      init: (_, state) => currentParagraph(state),
      apply: (tr, old, _before, state) => (tr.docChanged || tr.selectionSet || tr.getMeta(modesKey) ? currentParagraph(state) : old),
    },
    props: {
      decorations: (state) => modesKey.getState(state),
      handleKeyDown: () => {
        lastInput = "key";
        return false;
      },
      handleDOMEvents: {
        pointerdown: () => {
          lastInput = "pointer";
          return false;
        },
      },
      // ProseMirror asks before scrolling the selection into view; in typewriter mode, centre it.
      // Otherwise ProseMirror scrolls it into the scrolling area, then the caret is lifted clear of
      // any bar over that area's foot, which ProseMirror counts as in view.
      handleScrollToSelection: (view) => {
        if (!writingModes.getState().typewriter) {
          queueMicrotask(() => uncoverCaret(view));
          return false;
        }
        centreCaret(view);
        return true;
      },
    },
    view: (view) => {
      const sync = () => {
        const { focus, dim, typewriter } = writingModes.getState();
        view.dom.classList.toggle("ghw-focus", focus);
        view.dom.classList.toggle("ghw-dim", focus && dim);
        view.dom.classList.toggle("ghw-typewriter", typewriter);
      };
      sync();
      const unsubscribe = writingModes.subscribe((modes, prev) => {
        if (view.isDestroyed) return;
        // Typewriter scrolling's room above the text comes and goes with it: the caret stays where
        // it was on the screen, not pushed down or pulled up by that room.
        const before = modes.typewriter !== prev.typewriter && view.hasFocus() ? caretLine(view) : undefined;
        sync();
        const after = before === undefined ? undefined : caretLine(view);
        if (before !== undefined && after !== undefined) scrollBy(view, after - before);
        if (modes.focus !== prev.focus || modes.dim !== prev.dim) view.dispatch(view.state.tr.setMeta(modesKey, true));
        // The app's chrome comes and goes with focus mode; keep the caret in sight once it has.
        // Only the writer's caret: a page of several editors (a journal's entries) has one in each,
        // and each scrolling to its own leaves the page at whichever went last.
        if (modes.focus !== prev.focus || modes.typewriter !== prev.typewriter) {
          requestAnimationFrame(() => {
            if (view.isDestroyed || !view.hasFocus()) return;
            if (writingModes.getState().typewriter) centreCaret(view);
            else view.dispatch(view.state.tr.scrollIntoView());
          });
        }
      });
      return {
        update: (view, before) => {
          if (!writingModes.getState().typewriter || !view.hasFocus()) return;
          const moved = !before.selection.eq(view.state.selection);
          if (view.state.doc !== before.doc || (moved && lastInput === "key")) centreCaret(view);
        },
        destroy: unsubscribe,
      };
    },
  });
}

/** In dimmed focus mode, mark the textblock holding the caret. */
function currentParagraph(state: EditorState): DecorationSet {
  const { focus, dim } = writingModes.getState();
  const $head = state.selection.$head;
  if (!focus || !dim || !$head.parent.isTextblock || $head.depth === 0) return DecorationSet.empty;
  return DecorationSet.create(state.doc, [Decoration.node($head.before(), $head.after(), { class: "ghw-current" })]);
}

/** Scroll so the caret line sits at TYPEWRITER_LINE of the scrolling area's height. */
export function centreCaret(view: EditorView): void {
  const line = caretLine(view);
  if (line === undefined) return;
  const scroller = scrollParent(view.dom);
  const target = scroller ? scroller.getBoundingClientRect().top + scroller.clientHeight * TYPEWRITER_LINE : window.innerHeight * TYPEWRITER_LINE;
  scrollBy(view, line - target);
}

/**
 * Marks an element over the foot of the text's scrolling area (a status bar, a bar above the
 * keyboard, a phone's bottom bar): the caret is kept above it while typing.
 */
export const COVERS_TEXT = "data-covers-text";
/** Room kept between the caret and a bar over the text. */
const CLEAR = 8;

/**
 * Scroll the caret up from under whatever covers the text at the foot of the screen: an element
 * marked COVERS_TEXT, or the bottom of the window (a phone's keyboard shortens the visual viewport).
 * Only the focused editor's: a page of several editors scrolls to the writer's caret alone.
 */
export function uncoverCaret(view: EditorView): void {
  if (view.isDestroyed || !view.hasFocus()) return;
  let caret: { top: number; bottom: number; left: number };
  try {
    caret = view.coordsAtPos(view.state.selection.head);
  } catch {
    return; // Not laid out (e.g. hidden).
  }
  let foot = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
  for (const bar of document.querySelectorAll<HTMLElement>(`[${COVERS_TEXT}]`)) {
    const r = bar.getBoundingClientRect();
    // A bar beside the caret's column, or above the caret, doesn't hide it.
    if (r.height === 0 || r.left > caret.left || r.right < caret.left || r.bottom <= caret.top) continue;
    foot = Math.min(foot, r.top);
  }
  const under = caret.bottom + CLEAR - foot;
  if (under > 0) scrollBy(view, Math.min(under, caret.top - CLEAR));
}

/** The caret line's vertical middle in the window, or undefined when the editor isn't laid out. */
function caretLine(view: EditorView): number | undefined {
  try {
    const caret = view.coordsAtPos(view.state.selection.head);
    return (caret.top + caret.bottom) / 2;
  } catch {
    return undefined; // Not laid out (e.g. hidden).
  }
}

/** Scroll the editor's scrolling area, or the page, down by `delta` pixels. */
function scrollBy(view: EditorView, delta: number): void {
  if (Math.abs(delta) < 1) return;
  (scrollParent(view.dom) ?? window).scrollBy({ top: delta, behavior: "instant" });
}

/** The nearest scrolling ancestor, or null for the page itself. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}
