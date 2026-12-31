import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBook, validate, readPictureDescriptions } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { BibleOperations, hashText } from "@writer/server";
import { PictureOperations } from "@writer/server/engine";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { gitIn, novelRepo, scratch } from "../../../server/test/fixtures.ts";
import { boardsOf } from "../src/core/index.ts";
import { BoardOperations } from "../src/server/index.ts";

/** Boards made, renamed and deleted through the module's server half (#207), each one commit. */

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let boards: BoardOperations;

beforeAll(() => ({ fresh, cleanUp } = scratch("boards")));
afterAll(() => cleanUp());

beforeEach(() => {
  dir = novelRepo(fresh("novel"));
  boards = new BoardOperations(new BibleOperations(dir, (fn) => fn()));
});

const read = (path: string) => readFileSync(join(dir, path), "utf8");
const lastCommit = () => gitIn(dir, "log", "-1", "--format=%s").trim();
const clean = () => expect(gitIn(dir, "status", "--porcelain")).toBe("");

describe("boards", () => {
  it("are made with no cards, a file each named from the title, one commit", async () => {
    const made = await boards.create("The Belfry");
    expect(made.file).toBe("boards/the-belfry.yaml");
    expect(read(made.file)).toBe(`# A mood board. Kept by Writer.\nid: ${made.id}\ntitle: The Belfry\ncards: []\n`);
    expect(lastCommit()).toBe("Boards: add “The Belfry”");
    clean();
    expect((await boards.create("The Belfry")).file).toBe("boards/the-belfry-2.yaml");
    const { diagnostics } = await validate(nodeSource(dir));
    expect(diagnostics).toEqual([]);
    await expect(boards.create("  ")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("are renamed in place, comments kept, the file keeping its name; refused when it changed since it was read", async () => {
    const { id, file } = await boards.create("The Belfry");
    writeFileSync(join(dir, file), read(file).replace("cards: []", "# Mine.\ncards: []"));
    gitIn(dir, "commit", "-qam", "A comment");
    await expect(boards.rename(id, "Belfry", { base: "stale" })).rejects.toMatchObject({ code: "STALE" });
    await boards.rename(id, "The Drowned Belfry", { base: hashText(read(file)) });
    expect(read(file)).toBe(`# A mood board. Kept by Writer.\nid: ${id}\ntitle: The Drowned Belfry\n# Mine.\ncards: []\n`);
    expect(lastCommit()).toBe("Boards: rename “The Belfry” to “The Drowned Belfry”");
    await expect(boards.rename("board_zzzzzz", "x")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("are deleted without their pictures, which stay in the book with the descriptions nothing else gives them (D36)", async () => {
    const { id, file } = await boards.create("The Belfry");
    const other = await boards.create("Saltmere");
    mkdirSync(join(dir, "images"), { recursive: true });
    for (const name of ["alone.jpg", "shared.jpg", "in-note.jpg"]) writeFileSync(join(dir, "images", name), "jpeg");
    const note = (await loadBook(nodeSource(dir))).notes[0]!;
    writeFileSync(join(dir, note.file), `${read(note.file)}\n![In a note](/images/in-note.jpg)\n`);
    const cards = (pictures: string[]) => `cards:\n${pictures.map((p, i) => `  - { picture: images/${p}, description: "On ${p}", at: [ ${i * 100}, 0 ], size: [ 90, 90 ] }\n`).join("")}`;
    writeFileSync(join(dir, file), read(file).replace("cards: []\n", cards(["alone.jpg", "shared.jpg", "in-note.jpg"])));
    writeFileSync(join(dir, other.file), read(other.file).replace("cards: []\n", cards(["shared.jpg"])));
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-qm", "Pictures");
    await boards.delete(id);
    expect(existsSync(join(dir, file))).toBe(false);
    expect(["alone.jpg", "shared.jpg", "in-note.jpg"].map((p) => existsSync(join(dir, "images", p)))).toEqual([true, true, true]);
    expect(readPictureDescriptions(read("images/_descriptions.yaml")).items.map((d) => [d.picture, d.description])).toEqual([["images/alone.jpg", "On alone.jpg"]]);
    expect(lastCommit()).toBe("Boards: remove “The Belfry”");
    clean();
    expect(boardsOf(await loadBook(nodeSource(dir))).map((b) => b.title)).toEqual(["Saltmere"]);
  });
});

describe("the picture menu on boards (#372)", () => {
  it("copies a picture to a board as a card beside the rest, and Delete from the book takes it off with the note's line, one commit each", async () => {
    const { id, file } = await boards.create("The Belfry");
    mkdirSync(join(dir, "images"), { recursive: true });
    writeFileSync(join(dir, "images/plans.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    const note = (await loadBook(nodeSource(dir))).notes[0]!;
    writeFileSync(join(dir, note.file), `${read(note.file)}\n![Ben's plans](/images/plans.jpg)\n`);
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-qm", "A picture");
    const pictures = new PictureOperations(new BibleOperations(dir, (fn) => fn()));
    const board = read(file);
    await pictures.copy("images/plans.jpg", "Ben's plans", { kind: "file", id }, { width: 1600, height: 900 });
    expect(read(file)).toBe(board.replace("cards: []\n", "cards:\n  - { picture: images/plans.jpg, description: Ben's plans, at: [ 0, 0 ], size: [ 280, 158 ] }\n"));
    expect(lastCommit()).toBe("Copy the picture “Ben's plans” to “The Belfry”");
    clean();
    const done = await pictures.delete("images/plans.jpg");
    expect(done.uses.map((u) => u.kind)).toEqual(["note", "file"]);
    expect(read(file)).toBe(board);
    expect(read(note.file)).not.toContain("plans.jpg");
    expect(existsSync(join(dir, "images/plans.jpg"))).toBe(false);
    clean();
  });
});
