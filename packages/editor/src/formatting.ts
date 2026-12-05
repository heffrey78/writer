import type { Editor } from "@tiptap/core";
import type { Node as ProseNode, ResolvedPos } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { setHeading } from "./structure.ts";

/*
 * The formatting bar's commands (#274): what each of its buttons does to the selection or the caret,
 * and what's under the caret, for their pressed state. They're the commands the keys and the palette
 * already run (Mod-b, Mod-Alt-1, Mod-Shift-8…), so the bar writes the same Markdown they do.
 */

export type Format = "heading" | "bold" | "italic" | "bullet" | "numbered" | "checklist" | "quote";

/** What's under the caret: a heading's level (0 for none), and whether each of the others is on. */
export interface Formats {
  heading: 0 | 1 | 2 | 3;
  bold: boolean;
  italic: boolean;
  bullet: boolean;
  numbered: boolean;
  checklist: boolean;
  quote: boolean;
}

/** The list item nearest `$pos` and the list holding it, if it's in one. */
function listAt($pos: ResolvedPos): { item: ProseNode; list: ProseNode; depth: number } | undefined {
  for (let d = $pos.depth; d > 1; d--) {
    const node = $pos.node(d);
    const list = $pos.node(d - 1);
    if (node.type.name === "list_item") return { item: node, list, depth: d };
  }
  return undefined;
}

/** Whether `mark` is on at the caret (or across the whole selection). */
function markOn(state: EditorState, mark: string): boolean {
  const type = state.schema.marks[mark];
  if (!type) return false;
  const { empty, $from, from, to } = state.selection;
  if (empty) return !!type.isInSet(state.storedMarks ?? $from.marks());
  return state.doc.rangeHasMark(from, to, type) && allMarked(state, from, to, mark);
}

/** Whether every piece of text from `from` to `to` has `mark`: a selection half in bold isn't bold. */
function allMarked(state: EditorState, from: number, to: number, mark: string): boolean {
  let all = true;
  state.doc.nodesBetween(from, to, (node) => {
    if (node.isText && !node.marks.some((m) => m.type.name === mark)) all = false;
    return all;
  });
  return all;
}

export function formatsAt(state: EditorState): Formats {
  const { $from } = state.selection;
  const parent = $from.parent;
  const level = parent.type.name === "heading" ? (Number(parent.attrs.level) as 1 | 2 | 3) : 0;
  const list = listAt($from);
  const checklist = !!list && list.item.attrs.checked !== null;
  let quote = false;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "blockquote") quote = true;
  return {
    heading: level,
    bold: markOn(state, "strong"),
    italic: markOn(state, "em"),
    bullet: !!list && list.list.type.name === "bullet_list" && !checklist,
    numbered: !!list && list.list.type.name === "ordered_list",
    checklist,
    quote,
  };
}

/** The heading the Heading button makes next: text, then 1, 2, 3, then text again. */
export function nextHeading(level: 0 | 1 | 2 | 3): 0 | 1 | 2 | 3 {
  return level === 3 ? 0 : ((level + 1) as 1 | 2 | 3);
}

/** Set `checked` on every item of the innermost list the selection is in. */
function setItemsChecked(editor: Editor, checked: boolean | null): void {
  const { state } = editor;
  const { from, to, $from } = state.selection;
  const list = listAt($from);
  if (!list) return;
  const tr = state.tr;
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (node.type.name === "list_item" && parent === list.list && node.attrs.checked !== checked) tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked });
    return node.type.name !== "list_item" || parent !== list.list;
  });
  // The item at the caret, when the selection starts inside it (nodesBetween starts within it then).
  const itemPos = $from.before(list.depth);
  const item = tr.doc.nodeAt(itemPos);
  if (item && item.attrs.checked !== checked) tr.setNodeMarkup(itemPos, undefined, { ...item.attrs, checked });
  if (tr.docChanged) editor.view.dispatch(tr);
}

/** The selected items out of their list, as text. (TipTap's toggleList doesn't know these lists to lift them.) */
function outOfList(editor: Editor): boolean {
  return editor.chain().focus().liftListItem("list_item").run();
}

/**
 * A button pressed: Bold and Italic turn the mark on or off; Heading steps through the levels; the
 * lists and Quote turn on, or off where they're on. A plain list's item becomes a checklist item, and
 * a checklist item a plain one by Bulleted list.
 */
export function applyFormat(editor: Editor, format: Format): boolean {
  if (editor.isDestroyed) return false;
  const now = formatsAt(editor.state);
  switch (format) {
    case "heading":
      return setHeading(editor, nextHeading(now.heading));
    case "bold":
      return editor.chain().focus().toggleMark("strong").run();
    case "italic":
      return editor.chain().focus().toggleMark("em").run();
    case "quote":
      return editor.chain().focus().toggleWrap("blockquote").run();
    case "numbered":
      if (now.numbered) return outOfList(editor);
      if (now.checklist) setItemsChecked(editor, null);
      return editor.chain().focus().toggleList("ordered_list", "list_item").run();
    case "bullet":
      if (now.bullet) return outOfList(editor);
      if (now.checklist) {
        setItemsChecked(editor, null);
        editor.commands.focus();
        return true;
      }
      return editor.chain().focus().toggleList("bullet_list", "list_item").run();
    case "checklist": {
      if (now.checklist) {
        // Off: out of the list, as Bulleted list is from a bulleted list.
        setItemsChecked(editor, null);
        return outOfList(editor);
      }
      // Into a bulleted list first (from text, or from a numbered list), then each item unticked.
      if (!now.bullet && !editor.chain().focus().toggleList("bullet_list", "list_item").run()) return false;
      setItemsChecked(editor, false);
      editor.commands.focus();
      return true;
    }
  }
}
