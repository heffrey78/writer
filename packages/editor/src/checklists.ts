import { Extension, InputRule, type Editor, type NodeViewRenderer } from "@tiptap/core";
import type { Node as ProseNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";

/*
 * Checklists (#273): a list item written `- [ ]` or `- [x]` is a checklist item, its `checked` attribute
 * true or false (null for a plain item). It shows a real checkbox, named by the item's words. A click,
 * a tap or Space on the box ticks it; Mod+Enter ticks the item at the caret and says so. Saved, a tick
 * changes the one character between the brackets (markdown.ts, `tickedSource`).
 */

/** The checklist item holding `pos`, or the caret, nearest first: its position and node. */
function checklistItemAt(view: EditorView, pos?: number): { pos: number; node: ProseNode } | undefined {
  const $pos = pos === undefined ? view.state.selection.$from : view.state.doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name === "list_item" && node.attrs.checked !== null) return { pos: $pos.before(d), node };
  }
  // At an item's own position (a node view's getPos), the item is after it.
  const after = $pos.nodeAfter;
  if (after?.type.name === "list_item" && after.attrs.checked !== null) return { pos: $pos.pos, node: after };
  return undefined;
}

/** An item's words, for its checkbox's name and what's announced: its first paragraph, mentions by name. */
export function checklistItemWords(item: ProseNode): string {
  const first = item.firstChild;
  if (!first) return "";
  return first.textBetween(0, first.content.size, " ", (leaf) => (typeof leaf.attrs.label === "string" ? leaf.attrs.label : "")).replace(/\s+/g, " ").trim();
}

/**
 * Tick or untick a checklist item: the one at `pos` (an item's position), else the one the caret is in.
 * `to` sets it rather than turning it over. Returns whether there was an item.
 */
export function setChecklistItem(view: EditorView, pos?: number, to?: boolean): boolean {
  const found = checklistItemAt(view, pos);
  if (!found) return false;
  const checked = to ?? !found.node.attrs.checked;
  if (checked !== found.node.attrs.checked) view.dispatch(view.state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, checked }));
  return true;
}

/** Tick the item at the caret, and say so: no checkbox has focus to say it itself. */
export function toggleChecklistItem(editor: Editor): boolean {
  const found = checklistItemAt(editor.view);
  if (!found || !setChecklistItem(editor.view)) return false;
  const words = checklistItemWords(found.node);
  announce(editor.view, `${found.node.attrs.checked ? "Not ticked" : "Ticked"}${words ? `: ${words}` : ""}`);
  return true;
}

const announcers = new WeakMap<EditorView, HTMLElement>();

/** Say something through a polite live region beside the text, made the first time it's needed. */
function announce(view: EditorView, message: string): void {
  let region = announcers.get(view);
  if (!region || !region.isConnected) {
    const host = view.dom.parentElement;
    if (!host) return;
    region = document.createElement("span");
    region.className = "ghw-sr-only";
    region.setAttribute("role", "status");
    host.append(region);
    announcers.set(view, region);
  }
  // The same words twice still change the region, so they're said again.
  region.textContent = region.textContent === message ? `${message} ` : message;
}

/** A list item: a plain `<li>`, or for a checklist item, its checkbox then its blocks. */
export const listItemView: NodeViewRenderer = ({ node: initial, view, getPos }) => {
  let node = initial;
  const dom = document.createElement("li");
  if (node.attrs.checked === null) return { dom, contentDOM: dom, update: (next) => next.type === node.type && next.attrs.checked === null };

  dom.className = "ghw-check-item";
  // Outside the text: the caret never lands in it, and its events are the box's own.
  // A label, so the whole of its square ticks the box: a bigger target for a finger.
  const holder = document.createElement("label");
  holder.className = "ghw-check";
  holder.contentEditable = "false";
  const box = document.createElement("input");
  box.type = "checkbox";
  holder.append(box);
  const contentDOM = document.createElement("div");
  contentDOM.className = "ghw-check-text";
  dom.append(holder, contentDOM);

  const show = () => {
    box.checked = !!node.attrs.checked;
    dom.dataset.checked = String(!!node.attrs.checked);
    box.setAttribute("aria-label", checklistItemWords(node) || "Checklist item");
    box.disabled = !view.editable;
  };
  show();
  // A click or a tap ticks the box but leaves the focus where it was, so the caret (and a phone's keyboard)
  // stay in the words. Space ticks a box that has the focus.
  holder.addEventListener("mousedown", (event) => event.preventDefault());
  // The box ticks itself (click, tap or Space); the document follows. Focused, the box says its own state.
  box.addEventListener("change", () => {
    const pos = getPos();
    if (typeof pos !== "number" || !setChecklistItem(view, pos, box.checked)) show();
  });

  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== node.type || next.attrs.checked === null) return false;
      node = next;
      show();
      return true;
    },
    stopEvent: (event) => holder.contains(event.target as globalThis.Node),
    ignoreMutation: (mutation) => holder.contains(mutation.target),
  };
};

/**
 * Typing `[ ] ` or `[x] ` at the start of a list item makes it a checklist item. Mod+Enter ticks the
 * item at the caret. Backspace at the start of its words makes it a plain item again. Above other
 * extensions, so Mod+Enter in a checklist item ticks it rather than breaking the section.
 */
export const ChecklistExtension = Extension.create({
  name: "checklists",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => toggleChecklistItem(this.editor),
      Backspace: () => {
        const { selection } = this.editor.state;
        const { $from } = selection;
        if (!selection.empty || $from.parentOffset !== 0 || $from.depth < 2 || $from.index(-1) !== 0) return false;
        const item = $from.node(-1);
        if (item.type.name !== "list_item" || item.attrs.checked === null) return false;
        this.editor.view.dispatch(this.editor.state.tr.setNodeMarkup($from.before(-1), undefined, { ...item.attrs, checked: null }));
        return true;
      },
    };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^\[([ xX])\]\s$/,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from);
          if ($from.depth < 2 || $from.index(-1) !== 0) return null;
          const item = $from.node(-1);
          if (item.type.name !== "list_item" || item.attrs.checked !== null) return null;
          state.tr.delete(range.from, range.to).setNodeMarkup($from.before(-1), undefined, { ...item.attrs, checked: match[1] !== " " });
        },
      }),
    ];
  },
});
