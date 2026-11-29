import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { borrowedBy, kindByKey, lendersTo, loadBook, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BibleOperations, ManuscriptOperations } from "../src/index.ts";
import { hashText } from "../src/files.ts";
import { bookRepo, gitIn, novelRepo, scratch } from "./fixtures.ts";

/** A session's prep and its notes from the table (#42, D23): a new session's first scene, Prep, from the kind's template; a quick note pinned to the scene. */

const SAMPLE = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
/** The sample as it was before scenes (D23). */
const BEFORE = fileURLToPath(new URL("../../kinds/test/fixtures/campaign-before-scenes", import.meta.url));
const ARC = "arc_be11ab";
/** Session 2's first scene: where its notes from the table go. */
const SCENE_2 = "scn_tw0002";
const PREP = "## Strong start\n\n## Scenes\n\n## Secrets and clues\n\n## NPCs\n\n## Locations\n\n## Treasure\n\n## At the table\n";

let fresh: (name: string) => string;
let cleanUp: () => void;
beforeAll(() => ({ fresh, cleanUp } = scratch("campaign")));
afterAll(() => cleanUp());

/** The operations on a book of `kind`, which the workspace would tell them. */
const ops = (dir: string, kind = "campaign") => ({ manuscript: new ManuscriptOperations(dir, (fn) => fn(), () => kindByKey(kind)), bible: new BibleOperations(dir, (fn) => fn()) });
const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");

describe("a new session", () => {
  it("starts with one scene, Prep: the Campaign's prep, then the place for what happened at the table", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    const { id } = await ops(dir).manuscript.createSection("session", ARC, { title: "Session 3" });
    const folder = "sessions/01-the-drowned-bell/03-session-3";
    const book = await loadBook(nodeSource(dir));
    const [prep] = book.allPieces.filter((p) => p.sectionId === id);
    expect(read(dir, `${folder}/_session.yaml`)).toBe(`id: ${id}\ntitle: Session 3\nstatus: planned\nscenes:\n  - ${prep!.id}\n`);
    expect(read(dir, `${folder}/01-prep.md`)).toBe(`---\nid: ${prep!.id}\ntitle: Prep\nstatus: planned\n---\n${PREP}`);
    expect(gitIn(dir, "log", "-1", "--format=%s").trim()).toBe("Campaign: add session “Session 3”, with its first scene, Prep");
    expect(validateBook(book)).toEqual([]);
    // A scene added after it starts empty.
    const more = await ops(dir).manuscript.createScene(id, { title: "The ambush" });
    expect(read(dir, `${folder}/02-the-ambush.md`)).toBe(`---\nid: ${more.id}\ntitle: The ambush\nstatus: planned\n---\n`);
  });

  it("in a campaign not yet moved to scenes, is a piece with the prep, as it always was (D23)", async () => {
    const dir = bookRepo(fresh("campaign"), BEFORE);
    const { id } = await ops(dir).manuscript.createScene(ARC, { title: "Session 3" });
    expect(id).toMatch(/^ses_/);
    expect(read(dir, "sessions/01-the-drowned-bell/03-session-3.md")).toBe(`---\nid: ${id}\ntitle: Session 3\nstatus: planned\n---\n${PREP}`);
    const book = await loadBook(nodeSource(dir));
    expect([book.kind.shape, validateBook(book)]).toEqual(["sessions", []]);
  });

  it("while a novel's new scene starts empty, as it always has", async () => {
    const dir = novelRepo(fresh("novel"));
    const { id } = await ops(dir, "novel").manuscript.createScene("ch_arr1va", { title: "Dawn" });
    const book = await loadBook(nodeSource(dir));
    const scene = book.allPieces.find((p) => p.id === id)!;
    expect(read(dir, scene.file)).toMatch(/^---\n[\s\S]*\n---\n$/);
  });
});

describe("a note from the table", () => {
  it("is made on the scene and pinned there in one commit, taking the pin from the note pinned before", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    const { bible } = ops(dir);
    const first = await bible.createNote({ title: "At the table: Prep", scenes: [SCENE_2], pinned: [SCENE_2] });
    expect(read(dir, first.file)).toContain(`scenes:\n  - ${SCENE_2}\npinned:\n  - ${SCENE_2}\n`);
    const second = await bible.createNote({ title: "At the table: Prep", scenes: [SCENE_2], pinned: [SCENE_2] });
    expect(second.file).not.toBe(first.file);
    expect(gitIn(dir, "log", "-1", "--format=%s").trim()).toBe("Notes: add “At the table: Prep”");
    expect(gitIn(dir, "show", "--name-status", "--format=", "HEAD").trim().split("\n").sort()).toEqual([`A\t${second.file}`, `M\t${first.file}`].sort());
    expect(read(dir, first.file)).not.toContain("pinned");
    const book = await loadBook(nodeSource(dir));
    expect(book.notes.filter((n) => n.pinned.includes(SCENE_2)).map((n) => n.id)).toEqual([second.id]);
    expect(validateBook(book)).toEqual([]);
  });

  it("is pinned only where it is", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    await expect(ops(dir).bible.createNote({ title: "Stray", scenes: [], pinned: [SCENE_2] })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "A note is pinned only in scenes it's on." });
  });
});

describe("a set of types (#213)", () => {
  it("is offered with what it adds, keeps and writes differently", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    const [set] = await ops(dir).bible.sets();
    expect(set!.key).toBe("dnd-5e");
    const pc = set!.plan.types.find((t) => t.type === "pc")!;
    expect(pc.keeps.map((f) => f.key)).toEqual(["player", "class", "level"]);
    // The Campaign's class is text, the set's a choice; its level the set puts under Character.
    expect(pc.differs.map((d) => [d.key, d.yours.holds, d.theirs.holds, d.theirs.heading])).toEqual([
      ["class", "text", "choice", "Character"],
      ["level", "number", "number", "Character"],
    ]);
    expect(pc.adds.map((f) => f.key)).not.toContain("class");
    expect(set!.plan.types.find((t) => t.type === "monster")).toMatchObject({ added: true, label: "Monster" });
  });

  it("is added in one commit to book.yaml and the README, every entry's value kept, and undone as one", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    const { bible } = ops(dir);
    const before = await loadBook(nodeSource(dir));
    const values = before.entities.map((e) => [e.id, e.fields]);
    const manifest = read(dir, "book.yaml");
    const done = await bible.addSet("dnd-5e", ["pc.class"]);
    expect(gitIn(dir, "log", "-1", "--format=%s").trim()).toBe("Codex: add the D&D 5.5e set");
    const changed = gitIn(dir, "show", "--name-status", "--format=", "HEAD").trim().split("\n").filter((l) => !l.includes(".github/"));
    expect(changed.sort()).toEqual(["M\tREADME.md", "M\tbook.yaml"]);
    const after = await loadBook(nodeSource(dir));
    expect(validateBook(after)).toEqual([]);
    expect(after.entities.map((e) => [e.id, e.fields])).toEqual(values);
    // The book's own lines kept as written, the set's after them.
    expect(read(dir, "book.yaml").startsWith(manifest)).toBe(true);
    const pc = after.entityTypes.find((t) => t.key === "pc")!.fields!;
    expect(pc.slice(0, 3).map((f) => [f.key, f.holds])).toEqual([["player", "text"], ["class", "choice"], ["level", "number"]]);
    expect(after.entityTypes.find((t) => t.key === "monster")).toMatchObject({ builtin: false, prefix: "mon", folder: "monsters" });
    expect(read(dir, "README.md")).toContain("System Reference Document 5.2");

    await bible.undo(done.commit!, done.files.filter((f) => !f.startsWith(".github/")));
    expect(read(dir, "book.yaml")).toBe(manifest);
    expect(read(dir, "README.md")).not.toContain("System Reference Document 5.2");
  });

  it("is refused for a set of another kind's", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    await expect(ops(dir).bible.addSet("nothing-like-it")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("an NPC on a stat block (#214)", () => {
  it("keeps it when the monster is renamed, and when it's merged into another", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    const { bible } = ops(dir);
    await bible.addSet("dnd-5e");
    const one = await bible.createEntity("monster", { name: "Bandit Captain", fields: { hit_points: 52 } });
    const two = await bible.createEntity("monster", { name: "Captain of Bandits" });
    const voss = "codex/npcs/voss.md";
    const at = async () => (await loadBook(nodeSource(dir))).entities.find((e) => e.id === "npc_v0ss01")!;
    await bible.updateEntity("npc_v0ss01", hashText(read(dir, voss)), { fields: { ...(await at()).fields, stat_block: two.id } });
    await bible.updateEntity(two.id, hashText(read(dir, two.file)), { name: "The Captain" });
    let book = await loadBook(nodeSource(dir));
    expect(borrowedBy(book, await at())[0]?.from.name).toBe("The Captain");
    const renamed = book.entities.find((e) => e.id === two.id)!.file;
    await bible.mergeEntries(one.id, two.id, { keep: hashText(read(dir, one.file)), other: hashText(read(dir, renamed)) });
    book = await loadBook(nodeSource(dir));
    expect((await at()).fields["stat_block"]).toBe(one.id);
    expect(borrowedBy(book, await at())[0]?.fields.find((f) => f.def.key === "hit_points")?.value).toBe(52);
    expect(lendersTo(book, book.entities.find((e) => e.id === one.id)!)[0]?.entries.map((e) => e.name)).toEqual(["Voss"]);
    expect(validateBook(book)).toEqual([]);
  });
});

describe("a scene moved to another session (#218)", () => {
  it("keeps its ID and everything that names it, its file in the other session's folder and order", async () => {
    const dir = bookRepo(fresh("campaign"), SAMPLE);
    const { manuscript } = ops(dir);
    const { id: session3 } = await manuscript.createSection("session", ARC, { title: "Session 3" });
    // Session 2's Prep is where Marta changes sides and the note from the table is.
    await manuscript.move(SCENE_2, { to: session3, index: 0 });
    const book = await loadBook(nodeSource(dir));
    const scene = book.allPieces.find((p) => p.id === SCENE_2)!;
    expect(scene.file).toMatch(/^sessions\/01-the-drowned-bell\/03-session-3\/0\d-prep\.md$/);
    // First in Session 3's order, ahead of its own Prep.
    expect(book.allSections.find((s) => s.id === session3)!.childIds[0]).toBe(SCENE_2);
    expect(book.pieces.filter((p) => p.sectionId === session3).map((p) => p.id)[0]).toBe(SCENE_2);
    expect(book.allSections.find((s) => s.id === "ses_tw0002")!.childIds).toEqual([]);
    expect(book.relationships.filter((r) => r.since === SCENE_2 || r.until === SCENE_2).length).toBe(2);
    expect(validateBook(book).filter((d) => d.severity === "error")).toEqual([]);
  });
});
