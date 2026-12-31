import { join } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { appendPicture, bookPictures, loadBook, pictureUses, picturesShown, readPictureDescriptions, setPictureDescription, removePictureFromText, replacePictureInText, shownPictures, type Book } from "../src/index.ts";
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

describe("pictures' own descriptions (D36)", () => {
  const sample = () => loadBook(nodeSource(join(import.meta.dirname, "../../../examples/sample-novel")));
  const FILE = "images/_descriptions.yaml";

  it("are read a line at a time, one that isn't one reported and passed over", () => {
    const { items, diagnostics } = readPictureDescriptions('# Mine\n- { picture: images/a.jpg, description: "A: b" }\n- { picture: images/b.jpg }\nnonsense\n- { picture: images/c.jpg, description: See }\n');
    expect(items).toEqual([
      { picture: "images/a.jpg", description: "A: b", line: 2 },
      { picture: "images/c.jpg", description: "See", line: 5 },
    ]);
    expect(diagnostics.map((d) => [d.code, d.severity, d.file, d.line])).toEqual([["W_PICTURE_DESCRIPTION", "warning", FILE, 3], ["W_PICTURE_DESCRIPTION", "warning", FILE, 4]]);
  });

  it("any description is kept on one line and read back as it was, the rest of the file untouched", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), fc.string({ unit: "grapheme" }), (description, other) => {
        const said = description.trim();
        fc.pre(said !== "" && other.trim() !== "");
        const first = setPictureDescription(undefined, "images/o.jpg", other);
        const text = setPictureDescription(first, "images/a “b”.jpg", description);
        expect(text.startsWith(first)).toBe(true);
        expect(readPictureDescriptions(text).items.map((i) => [i.picture, i.description])).toEqual([["images/o.jpg", other.trim()], ["images/a “b”.jpg", said]]);
        expect(setPictureDescription(text, "images/a “b”.jpg", null)).toBe(first);
      }),
    );
  });

  it("name a picture no text describes, over the entry it's a portrait of; a text's own comes first", async () => {
    const book = await sample();
    const entry = { ...book.entities[0]!, image: "images/a.jpg" };
    const portrait: Book = { ...book, entities: [entry, ...book.entities.slice(1)] };
    const alt = (b: Book) => bookPictures(b).find((p) => p.path === "images/a.jpg")!.alt;
    expect(alt(portrait)).toBe(entry.name);
    const own: Book = { ...portrait, pictureDescriptions: [{ picture: "images/a.jpg", description: "Ada at the mill", line: 1 }] };
    expect(alt(own)).toBe("Ada at the mill");
    expect(alt({ ...own, notes: [{ ...book.notes[0]!, body: "![Ada](/images/a.jpg)" }] })).toBe("Ada");
  });
});
