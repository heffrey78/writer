import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBook, readPictureDescriptions } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BibleOperations } from "../src/bible.ts";
import { PictureOperations } from "../src/picture-operations.ts";
import { gitIn, novelRepo, scratch } from "./fixtures.ts";

/** The picture menu's changes to the book (#372): Copy to…, Delete from the book and Replace… everywhere, each one commit, undone as one. */

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let bible: BibleOperations;
let pictures: PictureOperations;

beforeAll(() => ({ fresh, cleanUp } = scratch("pictures")));
afterAll(() => cleanUp());

// A JPEG's and a PNG's first bytes: enough for the book to take them as pictures.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const read = (path: string) => readFileSync(join(dir, path), "utf8");
const own = () => readPictureDescriptions(read("images/_descriptions.yaml")).items.map((d) => [d.picture, d.description]);
const lastCommit = () => gitIn(dir, "log", "-1", "--format=%s").trim();
const clean = () => expect(gitIn(dir, "status", "--porcelain")).toBe("");

/** The plans in a piece, a note and as an entry's portrait: three uses, all committed. */
let piece: { id: string; file: string };
let note: { id: string; file: string };
let entry: { id: string; file: string };
beforeEach(async () => {
  dir = novelRepo(fresh("novel"));
  bible = new BibleOperations(dir, (fn) => fn());
  pictures = new PictureOperations(bible);
  const book = await loadBook(nodeSource(dir));
  piece = book.allPieces[0]!;
  note = book.notes[0]!;
  entry = book.entities[0]!;
  mkdirSync(join(dir, "images"), { recursive: true });
  writeFileSync(join(dir, "images/plans.jpg"), JPEG);
  writeFileSync(join(dir, piece.file), `${read(piece.file)}\n![Ben's plans](/images/plans.jpg)\n\nAfter.\n`);
  writeFileSync(join(dir, note.file), `${read(note.file)}\n![Ben's plans](/images/plans.jpg)\n`);
  writeFileSync(join(dir, entry.file), read(entry.file).replace(/^---\n/, "---\nimage: images/plans.jpg\n"));
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-qm", "Pictures");
});

describe("Delete from the book", () => {
  it("takes every use away and the file, in one commit that undoes byte for byte", async () => {
    const before = { piece: read(piece.file), note: read(note.file), entry: read(entry.file) };
    const done = await pictures.delete("images/plans.jpg");
    expect(done.uses.map((u) => u.kind)).toEqual(["piece", "note", "entry"]);
    expect(read(piece.file)).toBe(before.piece.replace("\n![Ben's plans](/images/plans.jpg)\n", ""));
    expect(read(note.file)).toBe(before.note.replace("\n![Ben's plans](/images/plans.jpg)\n", "").replace(/\n$/, "\n"));
    expect(read(entry.file)).toBe(before.entry.replace("image: images/plans.jpg\n", ""));
    expect(existsSync(join(dir, "images/plans.jpg"))).toBe(false);
    expect(lastCommit()).toBe("Delete the picture “Ben's plans” from the novel");
    expect(gitIn(dir, "rev-list", "--count", "HEAD")).toBe("3\n");
    clean();

    await bible.undo(done.commit!, done.files);
    expect(read(piece.file)).toBe(before.piece);
    expect(read(note.file)).toBe(before.note);
    expect(read(entry.file)).toBe(before.entry);
    expect(readFileSync(join(dir, "images/plans.jpg"))).toEqual(JPEG);
    clean();
  });

  it("keeps saved work not yet committed first, a picture or words, so Undo brings it back", async () => {
    writeFileSync(join(dir, "images/sketch.png"), PNG);
    writeFileSync(join(dir, note.file), `${read(note.file)}\n![A sketch](/images/sketch.png)\n`);
    const before = read(note.file);
    const done = await pictures.delete("images/sketch.png");
    expect(existsSync(join(dir, "images/sketch.png"))).toBe(false);
    expect(gitIn(dir, "log", "-2", "--format=%s").trim().split("\n")).toEqual(["Delete the picture “A sketch” from the novel", "Saved before: Delete the picture “A sketch” from the novel"]);
    await bible.undo(done.commit!, done.files);
    expect(readFileSync(join(dir, "images/sketch.png"))).toEqual(PNG);
    expect(read(note.file)).toBe(before);
  });

  it("is refused for a path outside images/, and for a picture that's gone", async () => {
    await expect(pictures.delete("../book.yaml")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(pictures.delete("images/nothing.jpg")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("Copy to…", () => {
  it("adds the picture at the end of another note's words, its description with it, the file shared", async () => {
    const book = await loadBook(nodeSource(dir));
    const other = book.notes[1]!;
    const before = read(other.file);
    const done = await pictures.copy("images/plans.jpg", "Ben's plans", { kind: "note", id: other.id });
    expect(done.file).toBe(other.file);
    expect(read(other.file)).toBe(`${before}${before.endsWith("\n\n") ? "" : "\n"}![Ben's plans](/images/plans.jpg)\n`);
    expect(lastCommit()).toBe(`Copy the picture “Ben's plans” to “${other.title}”`);
    expect(gitIn(dir, "ls-files", "images")).toBe("images/plans.jpg\n");
    clean();
  });

  it("is refused for a picture that isn't there, or a place that isn't", async () => {
    await expect(pictures.copy("images/nothing.jpg", "", { kind: "note", id: note.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(pictures.copy("images/plans.jpg", "", { kind: "note", id: "note_zzzzzz" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("Replace… everywhere", () => {
  it("has every use show the new picture, the old one kept with its description, in one commit", async () => {
    writeFileSync(join(dir, "images/plans-2.png"), PNG);
    await pictures.replace("images/plans.jpg", "images/plans-2.png");
    expect(read(piece.file)).toContain("![Ben's plans](/images/plans-2.png)\n\nAfter.");
    expect(read(note.file)).toContain("![Ben's plans](/images/plans-2.png)");
    expect(read(entry.file)).toContain("image: images/plans-2.png\n");
    expect(readFileSync(join(dir, "images/plans.jpg"))).toEqual(JPEG);
    expect(own()).toEqual([["images/plans.jpg", "Ben's plans"]]);
    expect(lastCommit()).toBe("Replace the picture “Ben's plans” everywhere it's used");
    clean();
  });
});

describe("a picture nothing shows yet (#530)", () => {
  it("is saved under a name from its description, with the description, in one commit; a name taken gets a suffix", async () => {
    const { path } = await pictures.add(JPEG, { description: " A map\nof  “Varn” ", name: "IMG_1.jpg" });
    expect(path).toBe("images/a-map-of-varn.jpg");
    expect(own()).toEqual([[path, "A map of “Varn”"]]);
    expect(lastCommit()).toBe("Add the picture “A map of “Varn””");
    clean();
    expect((await pictures.add(PNG, { name: "Old Mill.png" })).path).toBe("images/old-mill.png");
    expect((await pictures.add(JPEG, { description: "A map of Varn" })).path).toBe("images/a-map-of-varn-2.jpg");
    expect((await pictures.add(JPEG)).path).toBe("images/picture.jpg");
    expect(own().map(([p]) => p), "one with no description has no line").toEqual([path, "images/a-map-of-varn-2.jpg"]);
    clean();
    await expect(pictures.add(Buffer.from("GIF89a"))).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("added on two devices, both are kept with their descriptions when the two merge", async () => {
    await pictures.add(JPEG, { description: "The mill" });
    gitIn(dir, "checkout", "-qb", "phone");
    await pictures.add(JPEG, { description: "The ford" });
    gitIn(dir, "checkout", "-q", "-");
    await pictures.add(PNG, { description: "The weir" });
    gitIn(dir, "merge", "-q", "--no-edit", "phone");
    expect(own().map(([, d]) => d).sort()).toEqual(["The ford", "The mill", "The weir"]);
    clean();
  });

  it("is described, described again and cleared, one commit each; one a text describes is refused", async () => {
    const { path } = await pictures.add(JPEG, { name: "mill.jpg" });
    await pictures.describe(path, "The mill");
    await pictures.describe(path, "The old mill");
    expect(own()).toEqual([[path, "The old mill"]]);
    expect((await pictures.describe(path, "The old mill")).commit).toBeNull();
    await pictures.describe(path, "");
    expect(own()).toEqual([]);
    clean();
    await expect(pictures.describe("images/plans.jpg", "Other")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(pictures.describe("images/nothing.jpg", "Other")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("copied to a note, its description goes with it, and back when that's undone; deleted, its line goes, and Undo brings both", async () => {
    const { path } = await pictures.add(JPEG, { description: "The mill" });
    const copied = await pictures.copy(path, "The mill", { kind: "note", id: note.id });
    expect(own()).toEqual([]);
    await bible.undo(copied.commit!, copied.files);
    expect(own()).toEqual([[path, "The mill"]]);
    const deleted = await pictures.delete(path);
    expect(own()).toEqual([]);
    expect(existsSync(join(dir, path))).toBe(false);
    await bible.undo(deleted.commit!, deleted.files);
    expect(own()).toEqual([[path, "The mill"]]);
    expect(readFileSync(join(dir, path))).toEqual(JPEG);
    clean();
  });
});
