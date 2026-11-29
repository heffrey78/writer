// @vitest-environment jsdom
import "./dom.ts";
import { Editor } from "@tiptap/core";
import { UndoRedo } from "@tiptap/extensions";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, test } from "vitest";
import { getMarkdown, loadMarkdown, nextParagraphBreak, placeWords, proseContent, showPlaceMarker } from "../src/index.ts";

/** A dictation placed at the caret (#260): split there, the words between, one undo takes them out. */

let editor: Editor;
afterEach(() => editor?.destroy());

function open(markdown: string): Editor {
  editor = new Editor({ element: document.createElement("div"), extensions: [...proseContent, UndoRedo] });
  loadMarkdown(editor, markdown);
  return editor;
}

/** The caret after the first `before` in the text. */
function caretAfter(before: string): void {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(before)) at = pos + node.text!.indexOf(before) + before.length;
  });
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)));
}

describe("placeWords", () => {
  const scene = "Ada left the cart at the ford. She walked the last mile.\n\nAt the gatehouse a boy asked her name.\n";

  test("inside a paragraph: split at the caret, the words' paragraphs between, the rest as it was; one undo", () => {
    open(scene);
    caretAfter("at the ford.");
    expect(placeWords(editor, "The bridge looked smaller.\n\nVarn sent no one.")).toBe(true);
    expect(getMarkdown(editor)).toBe("Ada left the cart at the ford.\n\nThe bridge looked smaller.\n\nVarn sent no one.\n\nShe walked the last mile.\n\nAt the gatehouse a boy asked her name.\n");
    editor.commands.undo();
    expect(getMarkdown(editor)).toBe(scene);
    // At a space between sentences, too.
    caretAfter("at the ford. ");
    placeWords(editor, "Rain.");
    expect(getMarkdown(editor)).toContain("at the ford.\n\nRain.\n\nShe walked");
  });

  test("at a paragraph's start or end, a paragraph before or after it; in an empty text, the text", () => {
    open(scene);
    caretAfter("asked her name.");
    placeWords(editor, "Nobody answered.");
    expect(getMarkdown(editor)).toBe(`${scene.trimEnd()}\n\nNobody answered.\n`);
    // The caret ends after the words: placed again, they follow.
    placeWords(editor, "Then rain.");
    expect(getMarkdown(editor)).toBe(`${scene.trimEnd()}\n\nNobody answered.\n\nThen rain.\n`);

    open(scene);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc)));
    placeWords(editor, "At dawn.");
    expect(getMarkdown(editor)).toBe(`At dawn.\n\n${scene}`);

    open("");
    placeWords(editor, "First words.");
    expect(getMarkdown(editor)).toBe("First words.");
  });

  test("no words, no change", () => {
    open(scene);
    expect(placeWords(editor, "  \n ")).toBe(false);
    expect(getMarkdown(editor)).toBe(scene);
  });

  test("the marker shows at the caret and goes; Between paragraphs steps the caret to the next one", () => {
    open(scene);
    caretAfter("Ada left");
    const off = showPlaceMarker(editor, "The words go here");
    expect(editor.view.dom.querySelector(".ghw-place-marker")?.textContent).toBe("The words go here");
    nextParagraphBreak(editor);
    expect(editor.state.selection.$from.parent.textContent).toBe("At the gatehouse a boy asked her name.");
    expect(editor.state.selection.$from.parentOffset).toBe(0);
    off();
    expect(editor.view.dom.querySelector(".ghw-place-marker")).toBeNull();
    expect(getMarkdown(editor)).toBe(scene);
  });
});
