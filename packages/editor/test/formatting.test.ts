// @vitest-environment jsdom
import "./dom.ts";
import { Editor } from "@tiptap/core";
import { UndoRedo } from "@tiptap/extensions";
import { afterEach, describe, expect, test } from "vitest";
import { applyFormat, formatsAt, getMarkdown, loadMarkdown, nextHeading, proseContent, type Format } from "../src/index.ts";

let editor: Editor;
afterEach(() => {
  editor?.destroy();
  document.body.replaceChildren();
});

function open(markdown: string): Editor {
  const element = document.createElement("div");
  document.body.append(element);
  editor = new Editor({ element, extensions: [...proseContent, UndoRedo] });
  loadMarkdown(editor, markdown);
  return editor;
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

/** The Markdown after pressing `format` with the caret in `word` (or `word` selected). */
function press(markdown: string, word: string, format: Format, select = false): string {
  open(markdown);
  editor.commands.setTextSelection(select ? { from: at(word), to: at(word, true) } : at(word) + 1);
  applyFormat(editor, format);
  return getMarkdown(editor);
}

describe("the formatting bar's commands (#274)", () => {
  test("what's under the caret", () => {
    open("# Title\n\nSome **bold** and _soft_ words.\n\n- one\n\n1. first\n\n- [ ] eggs\n\n> said\n");
    const here = (word: string) => {
      editor.commands.setTextSelection(at(word) + 1);
      return formatsAt(editor.state);
    };
    expect(here("Title")).toMatchObject({ heading: 1, bold: false, bullet: false });
    expect(here("bold")).toMatchObject({ heading: 0, bold: true, italic: false });
    expect(here("soft")).toMatchObject({ italic: true, bold: false });
    expect(here("one")).toMatchObject({ bullet: true, numbered: false, checklist: false });
    expect(here("first")).toMatchObject({ numbered: true, bullet: false });
    expect(here("eggs")).toMatchObject({ checklist: true, bullet: false });
    expect(here("said")).toMatchObject({ quote: true });
  });

  test("a selection half in bold isn't bold", () => {
    open("Some **bold** words.\n");
    editor.commands.setTextSelection({ from: at("Some"), to: at("bold", true) });
    expect(formatsAt(editor.state).bold).toBe(false);
    editor.commands.setTextSelection({ from: at("bold"), to: at("bold", true) });
    expect(formatsAt(editor.state).bold).toBe(true);
  });

  test("bold and italic on the selection, on and off", () => {
    expect(press("Some words.\n", "words", "bold", true)).toBe("Some **words**.\n");
    expect(press("Some words.\n", "words", "italic", true)).toBe("Some *words*.\n");
    expect(press("Some **words**.\n", "words", "bold", true)).toBe("Some words.\n");
  });

  test("Heading steps through the levels and back to text", () => {
    expect([0, 1, 2, 3].map((l) => nextHeading(l as 0 | 1 | 2 | 3))).toEqual([1, 2, 3, 0]);
    open("A line.\n");
    editor.commands.setTextSelection(at("line"));
    const seen = [1, 2, 3, 4].map(() => {
      applyFormat(editor, "heading");
      return getMarkdown(editor);
    });
    expect(seen).toEqual(["# A line.\n", "## A line.\n", "### A line.\n", "A line.\n"]);
  });

  test("the lists and quote, on and off", () => {
    expect(press("A line.\n", "line", "bullet")).toBe("- A line.\n");
    expect(press("- A line.\n", "line", "bullet")).toBe("A line.\n");
    expect(press("A line.\n", "line", "numbered")).toBe("1. A line.\n");
    expect(press("A line.\n", "line", "quote")).toBe("> A line.\n");
    expect(press("> A line.\n", "line", "quote")).toBe("A line.\n");
  });

  test("Checklist makes a checklist item from text, a bulleted item or a numbered one, and back", () => {
    expect(press("A line.\n", "line", "checklist")).toBe("- [ ] A line.\n");
    expect(press("- A line.\n- Two.\n", "line", "checklist")).toBe("- [ ] A line.\n- Two.\n");
    expect(press("1. A line.\n", "line", "checklist")).toBe("- [ ] A line.\n");
    expect(press("- [x] A line.\n", "line", "checklist")).toBe("A line.\n");
    // Bulleted list on a checklist item: a plain item again.
    expect(press("- [ ] A line.\n", "line", "bullet")).toBe("- A line.\n");
  });

  test("Checklist on a selection across items ticks none, and boxes them all", () => {
    open("- one\n- two\n- three\n");
    editor.commands.setTextSelection({ from: at("one"), to: at("two", true) });
    applyFormat(editor, "checklist");
    expect(getMarkdown(editor)).toBe("- [ ] one\n- [ ] two\n- three\n");
  });

  test("the rest of the text is saved as it was, byte for byte", () => {
    const rest = "Before *this*,\nwith a soft break.\n\n* starred\n* items\n\nAfter.\n";
    expect(press(`${rest}\nA line.\n`, "A line", "checklist")).toBe(`${rest}\n- [ ] A line.\n`);
  });
});
