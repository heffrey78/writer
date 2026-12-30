import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook, validate } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { BibleOperations } from "@writer/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookRepo, gitIn, scratch } from "../../../server/test/fixtures.ts";
import { COOKED, cookingsOf } from "../src/core/index.ts";
import { keepCooking } from "../src/server/index.ts";

/** A finished cooking kept through the module's server half (#495): its line, note and status, one commit. */

const SAMPLE = fileURLToPath(new URL("../../../../examples/sample-recipes", import.meta.url));
const STEW = "recipes/01-weeknights/01-lemon-chickpea-stew.md";
const NOTE = "notes/cooked-lemon-chickpea-stew.md";

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let bible: BibleOperations;

beforeAll(() => ({ fresh, cleanUp } = scratch("cooking")));
afterAll(() => cleanUp());
beforeEach(() => {
  dir = bookRepo(fresh("recipes"), SAMPLE);
  bible = new BibleOperations(dir, (fn) => fn());
});

const read = (path: string, at = dir) => readFileSync(join(at, path), "utf8");
const commits = (at = dir) => Number(gitIn(at, "rev-list", "--count", "HEAD"));
const clean = () => expect(gitIn(dir, "status", "--porcelain")).toBe("");
const stew = { recipe: "rcp_st3w01", on: "2026-12-30", made: "6 servings" };

describe("a finished cooking", () => {
  it("is a line, a note on the recipe and its status in one commit, which Undo takes back byte for byte", async () => {
    const before = { log: read(COOKED.file), recipe: read(STEW) };
    const { commit, files, note } = await keepCooking(bible, { ...stew, words: "  Needed more lemon.\n\nAnd bread. ", status: "adjusting" });
    expect(commits()).toBe(2);
    expect(gitIn(dir, "log", "-1", "--format=%s").trim()).toBe("Cooked “Lemon chickpea stew”");
    expect(files.toSorted()).toEqual([COOKED.file, NOTE, STEW].toSorted());
    expect(read(COOKED.file)).toBe(`${before.log}- { recipe: rcp_st3w01, on: 2026-12-30, made: 6 servings, note: ${note} }\n`);
    expect(read(NOTE)).toMatch(new RegExp(`^---\\nid: ${note}\\ntitle: "Cooked: Lemon chickpea stew"\\nscenes:\\n  - rcp_st3w01\\ncreated: .*\\n---\\n\\nNeeded more lemon\\.\\n\\nAnd bread\\.\\n$`));
    expect(read(STEW)).toBe(before.recipe.replace("status: keeper", "status: adjusting"));
    clean();
    const { novel, diagnostics } = await validate(nodeSource(dir));
    expect(diagnostics).toEqual([]);
    expect(cookingsOf(novel, "rcp_st3w01")).toMatchObject([{ on: "2026-12-30", about: { id: note, scenes: ["rcp_st3w01"] } }]);

    await bible.undo(commit!, files);
    expect(read(COOKED.file)).toBe(before.log);
    expect(read(STEW)).toBe(before.recipe);
    expect(existsSync(join(dir, NOTE))).toBe(false);
    clean();
  });

  it("with nothing written makes no note, and leaves a status that's the same or not given", async () => {
    const recipe = read(STEW);
    expect(await keepCooking(bible, { ...stew, words: " \n" })).toMatchObject({ note: null, files: [COOKED.file] });
    expect(await keepCooking(bible, { ...stew, status: "keeper" })).toMatchObject({ note: null, files: [COOKED.file] });
    expect(read(STEW)).toBe(recipe);
    expect(cookingsOf(await loadBook(nodeSource(dir)), "rcp_st3w01")).toHaveLength(2);
  });

  it("starts the log in a book without one, and has git merge it line by line from then on", async () => {
    rmSync(join(dir, COOKED.file));
    writeFileSync(join(dir, ".gitattributes"), "*.jpg binary");
    gitIn(dir, "commit", "-qam", "An older book");
    const { commit, files } = await keepCooking(bible, stew);
    expect(read(COOKED.file)).toBe(`${COOKED.header}\n- { recipe: rcp_st3w01, on: 2026-12-30, made: 6 servings }\n`);
    expect(read(".gitattributes")).toBe("*.jpg binary\ncooked.yaml merge=union\n");
    clean();
    await bible.undo(commit!, files);
    expect(existsSync(join(dir, COOKED.file))).toBe(false);
    expect(read(".gitattributes")).toContain("cooked.yaml merge=union");
  });

  it("is refused for a recipe that isn't there, a day that isn't one and a status that isn't a recipe's", async () => {
    await expect(keepCooking(bible, { ...stew, recipe: "rcp_g0ne00" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(keepCooking(bible, { ...stew, on: "2026-02-30" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(keepCooking(bible, { ...stew, status: "drafted" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(commits()).toBe(1);
  });

  it("is kept, and isn't an error, once its recipe or its note is deleted", async () => {
    const { note } = await keepCooking(bible, { ...stew, words: "Good." });
    rmSync(join(dir, NOTE));
    expect(await validate(nodeSource(dir))).toMatchObject({ diagnostics: [] });
    expect(cookingsOf(await loadBook(nodeSource(dir)), "rcp_st3w01")).toEqual([{ ...stew, note }]);
    writeFileSync(join(dir, COOKED.file), `${read(COOKED.file)}- { recipe: rcp_g0ne00, on: 2026-12-01 }\n`);
    expect(await validate(nodeSource(dir))).toMatchObject({ diagnostics: [] });
  });

  it.each([true, false])("on each of two copies comes together with both lines and both notes (a log there before: %s)", async (logged) => {
    if (!logged) {
      gitIn(dir, "rm", "-q", COOKED.file);
      gitIn(dir, "commit", "-qm", "No log yet");
    }
    const other = fresh("phone");
    gitIn(dir, "clone", "-q", dir, other);
    const here = await keepCooking(bible, { ...stew, words: "More lemon." });
    const there = await keepCooking(new BibleOperations(other, (fn) => fn()), { recipe: "rcp_sa1ad0", on: "2026-12-29", words: "Less honey." });
    gitIn(dir, "fetch", "-q", other, "HEAD");
    gitIn(dir, "merge", "-q", "--no-edit", "FETCH_HEAD");
    const { novel, diagnostics } = await validate(nodeSource(dir));
    expect(diagnostics).toEqual([]);
    expect(cookingsOf(novel, "rcp_st3w01")).toMatchObject([{ note: here.note, about: { body: expect.stringContaining("More lemon.") } }]);
    expect(cookingsOf(novel, "rcp_sa1ad0")[0]).toMatchObject({ note: there.note, about: { body: expect.stringContaining("Less honey.") } });
    expect(read(COOKED.file).match(/^#/gm)).toHaveLength(1);
  });
});
