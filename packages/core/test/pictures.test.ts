import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { appendPicture, bookPictures, loadBook, pictureUses, picturesShown, removePictureFromText, replacePictureInText, shownPictures, type Book } from "../src/index.ts";
import { nodeSource } from "../src/node.ts";

/** Reading the pictures a book shows (#200, #202). */

describe("shownPictures", () => {
  it("reads a note's pictures under images/, in order, with their descriptions and captions", () => {
    const body = ["Words first.", '![The ford](/images/ford.jpg "Drawn by Hale")', "Then ![a small one](/images/inline.png) in a line.", "![Elsewhere](https://example.com/x.jpg)", "![Outside](/map.png)", "![The bank](/images/bank%20north.jpg)"].join("\n\n");
    expect(shownPictures(body)).toEqual([
      { path: "images/ford.jpg", alt: "The ford", caption: "Drawn by Hale" },
      { path: "images/inline.png", alt: "a small one" },
      { path: "images/bank north.jpg", alt: "The bank" },
    ]);
    expect(shownPictures("No pictures.")).toEqual([]);
  });
});

describe("picturesShown", () => {
  it("is every picture the book shows: its cover, entries', and those in pieces, notes and records", async () => {
    const book = await loadBook(nodeSource(join(import.meta.dirname, "../../../examples/sample-novel")));
    const note = book.notes[0]!;
    const withNote = { ...book, notes: [{ ...note, body: `${note.body}\n\n![The plans](/images/plans.jpg)\n` }, ...book.notes.slice(1)] };
    expect(picturesShown(withNote).has("images/plans.jpg")).toBe(true);
    expect(picturesShown(book).has("images/plans.jpg")).toBe(false);
    const entry = { ...book.entities[0]!, image: "images/ada.jpg" };
    const withEntry = { ...book, entities: [entry, ...book.entities.slice(1)] };
    expect(picturesShown(withEntry).has("images/ada.jpg")).toBe(true);
    expect(picturesShown(withEntry, { except: entry.id }).has("images/ada.jpg")).toBe(false);
  });
});

describe("bookPictures and pictureUses (#372, #374)", () => {
  it("lists each picture once, with every use: pieces, notes, entries (prose and portrait), the cover, in reading order", async () => {
    const book = await loadBook(nodeSource(join(import.meta.dirname, "../../../examples/sample-novel")));
    const [piece] = book.allPieces;
    const [note] = book.notes;
    const entry = book.entities[0]!;
    const withUses: Book = {
      ...book,
      config: { ...book.config!, cover: "images/cover.jpg" },
      allPieces: [{ ...piece!, body: `${piece!.body}\n\n![The plans](/images/plans.jpg "Ben's copy")\n` }, ...book.allPieces.slice(1)],
      notes: [{ ...note!, body: `![Ben's plans](/images/plans.jpg)\n\nAgain: ![](/images/plans.jpg)\n` }, ...book.notes.slice(1)],
      entities: [{ ...entry, image: "images/plans.jpg", body: "![A map](/images/map.jpg)\n" }, ...book.entities.slice(1)],
    };
    const plans = bookPictures(withUses).find((p) => p.path === "images/plans.jpg")!;
    expect(plans.alt).toBe("The plans");
    expect(plans.caption).toBe("Ben's copy");
    expect(plans.uses.map((u) => [u.kind, u.id, u.portrait ?? false])).toEqual([
      ["piece", piece!.id, false],
      ["note", note!.id, false],
      ["entry", entry.id, true],
    ]);
    expect(pictureUses(withUses, "images/map.jpg")).toEqual([{ kind: "entry", id: entry.id, title: entry.name, file: entry.file, alt: "A map" }]);
    expect(pictureUses(withUses, "images/cover.jpg").map((u) => u.kind)).toEqual(["cover"]);
    expect(pictureUses(withUses, "images/nothing.jpg")).toEqual([]);
  });
});

describe("removePictureFromText", () => {
  const front = "---\nid: note_w1fben\ntitle: Plans\n---\n";
  it("takes a picture's line and the blank line after it, leaving the rest byte for byte", () => {
    expect(removePictureFromText(`${front}One.\n\n![Plans](/images/plans.jpg)\n\nTwo  \n`, "images/plans.jpg")).toBe(`${front}One.\n\nTwo  \n`);
    expect(removePictureFromText(`${front}One.\n\n![Plans](/images/plans.jpg "A caption")\n`, "images/plans.jpg")).toBe(`${front}One.\n`);
    expect(removePictureFromText(`${front}![Plans](/images/plans.jpg)\n\nOne.\n`, "images/plans.jpg")).toBe(`${front}One.\n`);
    expect(removePictureFromText("One.\n\n![Plans](/images/plans.jpg)", "images/plans.jpg")).toBe("One.");
  });

  it("cuts one out of a line with words, and leaves other pictures alone", () => {
    expect(removePictureFromText("See ![x](/images/plans.jpg) here.\n\n![Map](/images/map.jpg)\n", "images/plans.jpg")).toBe("See  here.\n\n![Map](/images/map.jpg)\n");
    expect(removePictureFromText("![Map](/images/map.jpg)\n", "images/plans.jpg")).toBe("![Map](/images/map.jpg)\n");
  });

  it("reads an address as the editor writes it, encoded", () => {
    expect(removePictureFromText("A\n\n![B](/images/bank%20north.jpg)\n\nC\n", "images/bank north.jpg")).toBe("A\n\nC\n");
  });

  it("leaves the text as it would be written without the picture's paragraphs, whatever the paragraphs (fast-check)", () => {
    const words = fc.stringMatching(/^[A-Za-z][A-Za-z ,.']{0,20}$/);
    const block = fc.oneof(
      words.map((w) => ({ text: w, target: false })),
      fc.constantFrom("images/plans.jpg", "images/map.jpg").map((path) => ({ text: `![A picture](/${path})`, target: path === "images/plans.jpg" })),
    );
    fc.assert(
      fc.property(fc.array(block, { minLength: 1, maxLength: 8 }), fc.boolean(), (blocks, newline) => {
        const write = (bs: typeof blocks) => (bs.length ? bs.map((b) => b.text).join("\n\n") + (newline ? "\n" : "") : "");
        const kept = blocks.filter((b) => !b.target);
        expect(removePictureFromText(write(blocks), "images/plans.jpg")).toBe(kept.length ? write(kept) : "");
      }),
    );
  });
});

describe("replacePictureInText and appendPicture", () => {
  it("swap one picture's address for another's, all else kept", () => {
    expect(replacePictureInText('![A](/images/a.jpg "cap")\n\n![B](/images/b.jpg)\n', "images/a.jpg", "images/a-2.png")).toBe('![A](/images/a-2.png "cap")\n\n![B](/images/b.jpg)\n');
  });

  it("add a picture as a paragraph of its own at the end, after front matter or words", () => {
    const pic = { path: "images/plans.jpg", alt: "Ben's [plans]" };
    expect(appendPicture("One.\n", pic)).toBe("One.\n\n![Ben's \\[plans\\]](/images/plans.jpg)\n");
    expect(appendPicture("One.", pic)).toBe("One.\n\n![Ben's \\[plans\\]](/images/plans.jpg)\n");
    expect(appendPicture("One.\n\n", pic)).toBe("One.\n\n![Ben's \\[plans\\]](/images/plans.jpg)\n");
    expect(appendPicture("---\nid: x\n---\n", pic)).toBe("---\nid: x\n---\n![Ben's \\[plans\\]](/images/plans.jpg)\n");
  });
});
