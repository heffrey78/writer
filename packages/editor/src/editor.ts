import type { Content, Editor } from "@tiptap/core";
import { EditorState, Selection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { parseProse, serializeProse } from "./markdown.ts";

/**
 * Load a scene body into an editor as a fresh document with its own undo history.
 *
 * The parsed document goes in as is, not through setContent or JSON: that keeps its attributes
 * and the node identity serializeProse uses to write unchanged blocks back byte for byte.
 */
export function loadMarkdown(editor: Editor, markdown: string): void {
  const doc = parseProse(markdown, editor.schema);
  editor.view.updateState(EditorState.create({ doc, plugins: editor.state.plugins, selection: Selection.atStart(doc) }));
}

/**
 * Start an editor with a scene body: call from `onBeforeCreate`, when the schema exists but the
 * document doesn't yet. TipTap takes a ProseMirror node as is, so like loadMarkdown this keeps
 * the parsed document whole, and it is in place for the first render.
 */
export function setInitialMarkdown(editor: Editor, markdown: string): void {
  editor.options.content = parseProse(markdown, editor.schema) as unknown as Content;
}

/** The editor's document as a scene body. */
export function getMarkdown(editor: Editor): string {
  return serializeProse(editor.state.doc);
}

/**
 * Dispatch what came on its own, not from the writer (spelling checked in a worker, issues or
 * judgements loaded), after a caret the browser has just put down is taken in. ProseMirror reads
 * a tap's caret on the selectionchange that follows it; a redraw in between puts the old selection
 * back in the page, and the caret jumps to where it was (a link tapped as its note opened, its bar
 * not shown, #318). Reading it first is what ProseMirror's own event handlers do.
 */
export function dispatchAside(view: EditorView, make: (state: EditorState) => Transaction): void {
  if (view.isDestroyed) return;
  // Not in ProseMirror's types, but there in every version: it reads what changed in the page.
  (view as unknown as { domObserver?: { flush(): void } }).domObserver?.flush();
  view.dispatch(make(view.state));
}
