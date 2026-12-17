import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBook } from "@writer/core";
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
  it("has every use show the new picture, and the old file goes, in one commit", async () => {
    writeFileSync(join(dir, "images/plans-2.png"), PNG);
    await pictures.replace("images/plans.jpg", "images/plans-2.png");
    expect(read(piece.file)).toContain("![Ben's plans](/images/plans-2.png)\n\nAfter.");
    expect(read(note.file)).toContain("![Ben's plans](/images/plans-2.png)");
    expect(read(entry.file)).toContain("image: images/plans-2.png\n");
    expect(existsSync(join(dir, "images/plans.jpg"))).toBe(false);
    expect(lastCommit()).toBe("Replace the picture “Ben's plans” everywhere it's used");
    clean();
  });
});
