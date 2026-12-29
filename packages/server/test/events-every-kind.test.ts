import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook, validate } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BibleOperations, ManuscriptOperations } from "../src/index.ts";
import { bookRepo, gitIn, novelRepo, scratch } from "./fixtures.ts";

/** Events as entries in every kind that has them (D31, #474), on disk: moved, first used, written as pieces, made of notes; each one commit. */

const example = (name: string) => fileURLToPath(new URL(`../../../examples/sample-${name}`, import.meta.url));
const FLOOD = "bible/events/the-flood-of-09.md";
const IDEA = "notes/what-if-ben-never-sold.md";

let fresh: (name: string) => string;
let cleanUp: () => void;
beforeAll(() => ({ fresh, cleanUp } = scratch("every-kind")));
afterAll(() => cleanUp());

const on = (dir: string) => {
  const bible = new BibleOperations(dir, (fn) => fn());
  return {
    dir,
    bible,
    manuscript: new ManuscriptOperations(dir, (fn) => fn()),
    read: (path: string) => readFileSync(join(dir, path), "utf8"),
    book: () => loadBook(nodeSource(dir)),
    commits: () => Number(gitIn(dir, "rev-list", "--count", "HEAD")),
    subject: () => gitIn(dir, "log", "-1", "--format=%s").trim(),
    valid: async () => {
      const { novel, diagnostics } = await validate(nodeSource(dir));
      expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      expect(gitIn(dir, "status", "--porcelain")).toBe("");
      return novel;
    },
  };
};

describe("moving a novel's off-page events", () => {
  it("is one commit, which Undo takes back whole", async () => {
    const t = on(novelRepo(fresh("move")));
    const was = [FLOOD, "book.yaml"].map(t.read);
    const done = await t.bible.migrate({ shape: true });
    expect(done.migrated).toBe(true);
    expect(t.commits()).toBe(2);
    expect(t.subject()).toBe("Bible: 3 off-page events moved into the entries");
    expect((await t.valid()).entities.filter((e) => e.type === "event")).toHaveLength(3);
    await t.bible.undo(done.commit!, done.files);
    expect([FLOOD, "book.yaml"].map(t.read)).toEqual(was);
    expect((await t.valid()).moduleRecords).toHaveLength(3);
    // Changed since, it isn't undone: what was written after stays.
    const again = await t.bible.migrate({ shape: true });
    writeFileSync(join(t.dir, FLOOD), t.read(FLOOD).replace("name: The flood of '09", "name: The great flood"));
    await expect(t.bible.undo(again.commit!, again.files)).rejects.toMatchObject({ code: "STALE" });
    expect(t.read(FLOOD)).toContain("The great flood");
  });

  it("isn't done with the rest of a move that doesn't ask for it", async () => {
    const t = on(novelRepo(fresh("unasked")));
    await t.bible.migrate({ links: true });
    expect((await t.valid()).moduleRecords).toHaveLength(3);
  });
});

describe("an event written as a piece", () => {
  it("has the event's name, summary, time and those it names; the event is kept, naming it", async () => {
    const t = on(bookRepo(fresh("write"), example("novel")));
    const chapter = (await t.book()).allSections.at(-1)!.id;
    const { piece, file } = await t.bible.writeEvent("evt_9ab3kd", { section: chapter, keep: true }, t.manuscript);
    expect(t.commits()).toBe(2);
    const book = await t.valid();
    expect(book.pieces.find((p) => p.id === piece)).toMatchObject({
      title: "The flood of '09",
      synopsis: "The father holds the seventh pier through the night and dies of pneumonia a week later.",
      fields: { when: { at: "2009-11-02" }, characters: ["char_7f3k2q", "char_b3n0vs", "char_t0ma5h"], locations: ["loc_br1dg3"] },
    });
    expect(existsSync(join(t.dir, file))).toBe(true);
    expect(book.entities.find((e) => e.id === "evt_9ab3kd")!.fields["scene"]).toBe(piece);
  });

  it("can take its place, but not while anything refers to it", async () => {
    const t = on(bookRepo(fresh("take"), example("novel")));
    const chapter = (await t.book()).allSections.at(-1)!.id;
    await expect(t.bible.writeEvent("evt_9ab3kd", { section: chapter, keep: false }, t.manuscript)).rejects.toMatchObject({ code: "REFERENCED" });
    expect(t.commits()).toBe(1);
    await t.bible.writeEvent("evt_p1an5t", { section: chapter, keep: false }, t.manuscript);
    const book = await t.valid();
    expect(book.entities.some((e) => e.id === "evt_p1an5t")).toBe(false);
    expect(book.pieces.at(-1)).toMatchObject({ title: "The plans are stolen", fields: { plotlines: ["plot_h315tz", "plot_gr1efa"] } });
    await expect(t.bible.writeEvent("char_7f3k2q", { section: chapter, keep: true }, t.manuscript)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("is a campaign's scene and a journal's entry too", async () => {
    const campaign = on(bookRepo(fresh("campaign"), example("campaign")));
    const session = (await campaign.book()).allSections.at(-1)!.id;
    const scene = await campaign.bible.writeEvent("evt_be11hd", { section: session, keep: true }, campaign.manuscript);
    const world = await campaign.valid();
    expect(world.pieces.find((p) => p.id === scene.piece)).toMatchObject({ title: "The bell is heard in Saltmere", synopsis: "Three nights running, at low water.", fields: { npcs: ["npc_ma7ra1"], locations: ["loc_tw0wn1"] } });
    expect(world.entities.find((e) => e.id === "evt_be11hd")!.fields["scene"]).toBe(scene.piece);

    const journal = on(bookRepo(fresh("journal"), example("journal")));
    const month = (await journal.book()).allSections.at(-1)!.id;
    const entry = await journal.bible.writeEvent("ev_c0nt01", { section: month, keep: true }, journal.manuscript);
    const diary = await journal.valid();
    expect(diary.pieces.find((p) => p.id === entry.piece)).toMatchObject({ title: "The first count of the season", fields: { when: { at: "2026-10-01" } } });
    // Its type had no field to say so with: it's declared in the book.
    expect(diary.entities.find((e) => e.id === "ev_c0nt01")!.fields["written_as"]).toBe(entry.piece);
  });
});

describe("a note made into an event", () => {
  it("is its summary when it's a plain line, and is kept as a note about it when it's more", async () => {
    const t = on(bookRepo(fresh("note"), example("novel")));
    writeFileSync(join(t.dir, "notes/thaw.md"), "---\nid: note_thaw00\ntitle: The thaw\n---\nThe ice went out in a night.\n");
    gitIn(t.dir, "add", "-A");
    gitIn(t.dir, "commit", "-qm", "A note");
    const thaw = await t.bible.eventFromNote("note_thaw00", { type: "event", keep: false });
    let book = await t.valid();
    expect(book.entities.find((e) => e.id === thaw.id)).toMatchObject({ type: "event", name: "The thaw", summary: "The ice went out in a night." });
    expect(existsSync(join(t.dir, "notes/thaw.md"))).toBe(false);

    const said = t.read(IDEA).split("---\n").at(-1)!.trim();
    const ben = await t.bible.eventFromNote("note_w1fben", { type: "event", keep: true });
    book = await t.valid();
    expect(book.entities.find((e) => e.id === ben.id)!.summary).toBeUndefined();
    const note = book.notes.find((n) => n.id === "note_w1fben")!;
    expect(note.became).toBe(ben.id);
    expect(note.body).toContain(`(#${ben.id})`);
    expect(note.body.trimEnd().endsWith(said)).toBe(true);
    expect(t.commits()).toBe(4);
  });
});

describe("a book written before its kind had events", () => {
  const campaign = (name: string) => {
    const dir = bookRepo(fresh(name), fileURLToPath(new URL("../../core/test/fixtures/format-3/sample-campaign", import.meta.url)));
    return on(dir);
  };

  it("is as it was until its first one, which declares the type in book.yaml", async () => {
    const t = campaign("first");
    expect((await t.book()).entityTypes.some((x) => x.key === "event")).toBe(true);
    const manifest = t.read("book.yaml");
    await t.bible.createEntity("npc", { name: "Old Hob" });
    expect(t.read("book.yaml")).toBe(manifest);
    await t.bible.createEntity("event", { name: "The drowning" });
    expect(t.read("book.yaml").startsWith(manifest.trimEnd())).toBe(true);
    expect((await t.valid()).config?.entity_fields?.["event"]?.map((f) => f.key)).toEqual(["who", "where", "scene"]);
    const declared = t.read("book.yaml");
    await t.bible.createEntity("event", { name: "The thaw" });
    expect(t.read("book.yaml")).toBe(declared);
  });

  it("keeps a type of its own with the same key, prefix or folder: the kind's steps aside", async () => {
    for (const own of ["{key: event, prefix: own, folder: own-events, label: Festival}", "{key: feast, prefix: evt, folder: feasts, label: Feast}", "{key: feast, prefix: fst, folder: events, label: Feast}"]) {
      const t = campaign("own");
      const text = t.read("book.yaml");
      writeFileSync(join(t.dir, "book.yaml"), /^entity_types:/m.test(text) ? text.replace(/^entity_types:.*\n/m, (l) => `${l}  - ${own}\n`) : `${text.trimEnd()}\nentity_types:\n  - ${own}\n`);
      const { novel, diagnostics } = await validate(nodeSource(t.dir));
      expect(diagnostics.filter((d) => d.severity === "error"), own).toEqual([]);
      expect(novel.entityTypes.filter((x) => x.is === "happening"), own).toEqual([]);
    }
  });
});
