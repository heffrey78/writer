// @vitest-environment jsdom
import "./dom.ts";
import { Editor } from "@tiptap/core";
import { UndoRedo } from "@tiptap/extensions";
import { afterEach, describe, expect, test } from "vitest";
import { getMarkdown, loadMarkdown, proseContent } from "../src/index.ts";

let editor: Editor;
afterEach(() => {
  editor?.destroy();
  document.body.replaceChildren();
});

function open(markdown: string, editable = true): Editor {
  const element = document.createElement("div");
  document.body.append(element);
  editor = new Editor({ element, extensions: [...proseContent, UndoRedo], editable });
  loadMarkdown(editor, markdown);
  return editor;
}

/** Type text one character at a time, giving input rules the chance a real keyboard would. */
function type(text: string): void {
  for (const ch of text) {
    const { from, to } = editor.state.selection;
    const handled = editor.view.someProp("handleTextInput", (f) => f(editor.view, from, to, ch, () => editor.state.tr.insertText(ch, from, to)));
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch, from, to));
  }
}

function press(combo: string): boolean {
  const parts = combo.split("-");
  const key = parts.pop()!;
  const event = new KeyboardEvent("keydown", { key, ctrlKey: parts.includes("Mod"), bubbles: true });
  return !!editor.view.someProp("handleKeyDown", (f) => f(editor.view, event));
}

function at(text: string, end = false): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    const i = found < 0 && node.isText ? node.text!.indexOf(text) : -1;
    if (i >= 0) found = pos + i + (end ? text.length : 0);
    return found < 0;
  });
  if (found < 0) throw new Error(`"${text}" not in document`);
  return found;
}

const boxes = () => [...editor.view.dom.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
const status = () => editor.view.dom.parentElement!.querySelector("[role=status]")?.textContent?.trim();

describe("checklists", () => {
  test("each checklist item shows a checkbox named by its words; plain items don't", () => {
    open("- [ ] eggs\n- [x] milk from [Ada](#char_7f3k2q)\n- bread\n");
    expect(boxes().map((b) => [b.getAttribute("aria-label"), b.checked])).toEqual([
      ["eggs", false],
      ["milk from Ada", true],
    ]);
    expect(editor.view.dom.querySelectorAll("li")).toHaveLength(3);
    // Outside the text: the caret can't land in the box.
    expect(boxes()[0]!.parentElement!.contentEditable).toBe("false");
  });

  test("a click (or Space, or a tap) on the box ticks it, changing one character", () => {
    const md = "* [ ] eggs\n*  [X] milk\n";
    open(md);
    boxes()[0]!.click();
    expect(getMarkdown(editor)).toBe("* [x] eggs\n*  [X] milk\n");
    expect(boxes()[0]!.checked).toBe(true);
    boxes()[1]!.click();
    expect(getMarkdown(editor)).toBe("* [x] eggs\n*  [ ] milk\n");
    // One change each, undone in turn.
    editor.commands.undo();
    editor.commands.undo();
    expect(getMarkdown(editor)).toBe(md);
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
  });

  test("Mod+Enter ticks the item at the caret and says so", () => {
    open("- [ ] eggs\n- [ ] milk\n");
    editor.commands.setTextSelection(at("milk") + 2);
    expect(press("Mod-Enter")).toBe(true);
    expect(getMarkdown(editor)).toBe("- [ ] eggs\n- [x] milk\n");
    expect(status()).toBe("Ticked: milk");
    press("Mod-Enter");
    expect(getMarkdown(editor)).toBe("- [ ] eggs\n- [ ] milk\n");
    expect(status()).toBe("Not ticked: milk");
  });

  test("Mod+Enter outside a checklist still breaks the section", () => {
    open("- plain\n");
    editor.commands.setTextSelection(at("plain", true));
    press("Mod-Enter");
    expect(getMarkdown(editor)).toContain("***");
    expect(status()).toBeUndefined();
  });

  test("`[ ] ` or `[x] ` typed at the start of a list item makes a checklist item", () => {
    open("Start\n");
    editor.commands.setTextSelection(at("Start", true));
    editor.commands.splitBlock();
    type("- [ ] eggs");
    editor.commands.splitListItem("list_item");
    type("[x] milk");
    expect(getMarkdown(editor)).toBe("Start\n\n- [ ] eggs\n- [x] milk\n");
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
  });

  test("Enter after a checklist item starts an unticked one; after a plain item, a plain one", () => {
    open("- [x] eggs\n\n* plain\n");
    editor.commands.setTextSelection(at("eggs", true));
    press("Enter");
    type("milk");
    editor.commands.setTextSelection(at("plain", true));
    press("Enter");
    type("more");
    expect(getMarkdown(editor)).toBe("- [x] eggs\n- [ ] milk\n\n* plain\n* more\n");
  });

  test("Backspace at the start of an item's words takes its box away", () => {
    open("- [ ] eggs\n");
    editor.commands.setTextSelection(at("eggs"));
    expect(press("Backspace")).toBe(true);
    expect(boxes()).toHaveLength(0);
    expect(getMarkdown(editor)).toBe("- eggs\n");
  });

  test("a read-only text's boxes can't be ticked", () => {
    open("- [ ] eggs\n", false);
    expect(boxes()[0]!.disabled).toBe(true);
  });
});
