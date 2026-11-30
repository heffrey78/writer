import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { parseProse } from "./markdown.ts";

/*
 * Placing words where the writer chooses (#260): a dictation's Markdown, put in at the caret as
 * paragraphs of their own, in one change that one undo takes back. Inside a paragraph, the paragraph
 * is split at the caret and the words go between its halves; in an empty one, they take its place.
 * While the writer chooses, a marker at the caret shows where they'll go.
 */

/** The transaction that puts `markdown` at the selection of `state`: undefined for no words. */
export function placeWordsTr(state: EditorState, markdown: string): Transaction | undefined {
  const words = parseProse(markdown.trim(), state.schema);
  if (!words.childCount || !words.textContent.trim()) return undefined;
  const tr = closeHistory(state.tr.deleteSelection());
  const $at = tr.doc.resolve(tr.selection.from);
  let end: number;
  if (!$at.parent.isTextblock) {
    tr.insert($at.pos, words.content);
    end = $at.pos + words.content.size;
  } else if ($at.parent.content.size === 0) {
    tr.replaceWith($at.before(), $at.after(), words.content);
    end = $at.before() + words.content.size;
  } else if ($at.parentOffset === 0) {
    tr.insert($at.before(), words.content);
    end = $at.before() + words.content.size;
  } else if ($at.parentOffset === $at.parent.content.size) {
    tr.insert($at.after(), words.content);
    end = $at.after() + words.content.size;
  } else {
    // The spaces at the caret go: neither half starts or ends with one.
    const text = $at.parent.textBetween(0, $at.parent.content.size, undefined, "\ufffc");
    const after = /^ */.exec(text.slice($at.parentOffset))![0].length;
    const before = / *$/.exec(text.slice(0, $at.parentOffset))![0].length;
    const from = $at.pos - before;
    if (before + after) tr.delete(from, $at.pos + after);
    tr.split(from);
    // Between the two halves, after the split's close of the first.
    const between = from + 1;
    tr.insert(between, words.content);
    end = between + words.content.size;
  }
  // The caret at the end of the words' last paragraph.
  return tr.setSelection(TextSelection.near(tr.doc.resolve(end - 1), -1)).scrollIntoView();
}

/** Put `markdown` at the caret of `editor`, as one change. Whether there were words to put. */
export function placeWords(editor: Editor, markdown: string): boolean {
  if (editor.isDestroyed) return false;
  const tr = placeWordsTr(editor.state, markdown);
  if (!tr) return false;
  editor.view.dispatch(tr);
  return true;
}

const markerKey = new PluginKey("ghwPlaceMarker");

/** Show where placed words would go, at the caret, until the returned function takes it away. */
export function showPlaceMarker(editor: Editor, label: string): () => void {
  if (editor.isDestroyed) return () => {};
  const plugin = new Plugin({
    key: markerKey,
    props: {
      decorations: (state) => {
        const marker = document.createElement("span");
        marker.className = "ghw-place-marker";
        marker.setAttribute("aria-hidden", "true");
        marker.textContent = label;
        return DecorationSet.create(state.doc, [Decoration.widget(state.selection.from, marker, { side: -1, key: `place:${label}` })]);
      },
    },
  });
  editor.registerPlugin(plugin);
  return () => {
    if (!editor.isDestroyed) editor.unregisterPlugin(markerKey);
  };
}

/** The caret to the start of the next paragraph (or the end of the text): a finger's way between them. */
export function nextParagraphBreak(editor: Editor): void {
  const { state } = editor;
  const $from = state.selection.$from;
  let target: number | undefined;
  state.doc.descendants((node, pos) => {
    if (target !== undefined) return false;
    if (node.isTextblock && pos > $from.pos - $from.parentOffset - 1) target = pos + 1;
    return !node.isTextblock;
  });
  const at = target ?? state.doc.content.size - 1;
  editor.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(at))).scrollIntoView());
}
