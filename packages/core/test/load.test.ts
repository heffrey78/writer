import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadBook, memorySource, mentions, notesMentioning, notesOfScene, relationshipsAt, sectionsAt, type Book } from "../src/index.ts";
import { nodeSource } from "../src/node.ts";

const SAMPLE = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-novel", import.meta.url));

describe("loading the sample novel", () => {
  let novel: Book;

  it("loads without diagnostics", async () => {
    novel = await loadBook(nodeSource(SAMPLE));
    expect(novel.diagnostics).toEqual([]);
  });

  it("builds the structure in reading order", () => {
    expect(novel.config?.title).toBe("The Bridge at Varn");
    expect(novel.levels).toEqual(["part", "chapter"]);
    expect(sectionsAt(novel, "part").map((p) => p.title)).toEqual(["Return", "The Sale"]);
    expect(sectionsAt(novel, "chapter").map((c) => c.title)).toEqual(["Arrival", "Old Debts", "Night Crossing", "Varn Holds"]);
    expect(novel.sections.map((s) => s.title)).toEqual(["Return", "Arrival", "Old Debts", "The Sale", "Night Crossing", "Varn Holds"]);
    expect(novel.pieces.map((s) => s.title)).toEqual([
      "The Station", "Walking the Span", "Tomas's Workshop", "Ben's Ledger",
      "The Betrayal", "The Flood", "Mirela's Offer", "The Last Rivet",
    ]);
    expect(novel.pieces.map((s) => s.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("loads the bible, including the custom entity type", () => {
    const count = (type: string) => novel.entities.filter((e) => e.type === type).length;
    expect([count("character"), count("location"), count("plotline"), count("theme"), count("artifact")]).toEqual([4, 4, 2, 2, 1]);
    expect(novel.relationships).toHaveLength(8);
    expect(novel.moduleRecords.map((r) => r.type)).toEqual(["event", "event", "event"]);
    expect(Object.keys(novel.layouts["relationship-graph"]!.nodes)).toHaveLength(5);
  });

  it("normalises scene references", () => {
    const betrayal = novel.pieces.find((s) => s.id === "sc_0d9wm4")!;
    // A module's field's value as written: its module reads it (plotlines: plotlinesOf).
    expect(betrayal.fields["plotlines"]).toEqual([
      { id: "plot_h315tz", beat: "The plans have been sold" },
      { id: "plot_gr1efa", beat: "Ben confesses the debt" },
    ]);
    expect(betrayal.fields["when"]).toEqual({ day: 3, time: "18:30" });
    expect(betrayal.body.startsWith("The wind came off the river")).toBe(true);
    expect(novel.pieces.find((s) => s.id === "sc_f100d0")!.fields["when"]).toEqual({ at: "2009-11-02T23:00" });
  });

  it("resolves time-scoped relationships", () => {
    const adaBen = (sceneId: string) =>
      relationshipsAt(novel, sceneId)
        .filter((r) => r.from === "char_7f3k2q" && r.to === "char_b3n0vs")
        .map((r) => r.type)
        .sort();
    expect(adaBen("sc_br1dg3")).toEqual(["allies", "sibling"]); // before the betrayal
    expect(adaBen("sc_0d9wm4")).toEqual(["rivals", "sibling"]); // since is inclusive, until exclusive
    expect(adaBen("sc_0ffer5")).toEqual(["rivals", "sibling"]);
    expect(adaBen("sc_r1vet8")).toEqual(["allies", "sibling"]); // reconciled
  });

  it("finds mentions in prose", () => {
    const betrayal = novel.pieces.find((s) => s.id === "sc_0d9wm4")!;
    expect(mentions(betrayal.body).map((m) => [m.id, m.line])).toEqual([["char_7f3k2q", 3], ["char_b3n0vs", 7]]);
  });
});

/** A minimal valid novel organised directly in chapters. */
function tiny(overrides: Record<string, string | undefined> = {}) {
  const files: Record<string, string | undefined> = {
    "book.yaml": "schema_version: 3\nkind: novel\nid: nv_4k8h2c\ntitle: Tiny\n",
    "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
    "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_aaaaaa, sc_bbbbbb]\n",
    "manuscript/01-one/01-a.md": "---\nid: sc_aaaaaa\ntitle: A\n---\nOne.\n",
    "manuscript/01-one/02-b.md": "---\nid: sc_bbbbbb\ntitle: B\n---\nTwo.\n",
    "bible/characters/ada.md": "---\nid: char_aaaaaa\nname: Ada\n---\n",
    ...overrides,
  };
  const defined = Object.fromEntries(Object.entries(files).filter((e): e is [string, string] => e[1] !== undefined));
  return loadBook(memorySource(defined));
}

const codes = (n: Book) => n.diagnostics.map((d) => d.code);

describe("loader structure checks", () => {
  it("loads a novel without parts", async () => {
    const n = await tiny();
    expect(n.diagnostics).toEqual([]);
    expect(n.levels).toEqual(["chapter"]);
    expect(n.pieces.map((s) => s.id)).toEqual(["sc_aaaaaa", "sc_bbbbbb"]);
  });

  it("reports missing required files", async () => {
    expect(codes(await tiny({ "book.yaml": undefined }))).toEqual(["E_MISSING_FILE"]);
    expect(codes(await tiny({ "manuscript/_order.yaml": undefined }))).toEqual(["E_MISSING_FILE"]);
  });

  it("reports YAML and front matter parse errors with a line number", async () => {
    const n = await tiny({ "manuscript/01-one/01-a.md": "---\nid: sc_aaaaaa\ntitle: [unclosed\n---\nOne.\n" });
    expect(n.diagnostics[0]).toMatchObject({ code: "E_PARSE", file: "manuscript/01-one/01-a.md" });
    expect(n.diagnostics[0]!.line).toBeGreaterThanOrEqual(3);
    expect(codes(await tiny({ "manuscript/01-one/01-a.md": "No front matter.\n" }))).toContain("E_PARSE");
  });

  it("stops at a newer schema version", async () => {
    expect(codes(await tiny({ "book.yaml": "schema_version: 5\nkind: novel\nid: nv_4k8h2c\ntitle: Tiny\n" }))).toEqual(["E_SCHEMA_VERSION"]);
  });

  it("reports order problems", async () => {
    const n = await tiny({ "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_aaaaaa, sc_aaaaaa, sc_cccccc]\n" });
    expect(codes(n).sort()).toEqual(["E_ORDER_DUPLICATE", "E_ORDER_MISSING", "E_ORDER_UNKNOWN"]);
    expect(n.pieces.map((s) => s.id)).toEqual(["sc_aaaaaa"]);
    expect(n.allPieces).toHaveLength(2);
  });

  it("reports misplaced files and folders", async () => {
    expect(codes(await tiny({ "manuscript/stray.md": "---\nid: sc_cccccc\ntitle: S\n---\n" }))).toEqual(["E_MISPLACED"]);
    expect(codes(await tiny({ "manuscript/notes/idea.txt": "x" }))).toEqual(["E_MISPLACED"]);
    expect(codes(await tiny({ "manuscript/01-one/sub/x.md": "x" }))).toEqual(["E_MISPLACED"]);
    expect(codes(await tiny({ "manuscript/02-act/_part.yaml": "id: pt_aaaaaa\ntitle: P\nchapters: []\n" }))).toEqual(["E_MISPLACED"]);
  });

  it("reports unknown bible folders that contain entries, but not asset folders", async () => {
    expect(codes(await tiny({ "bible/creatures/wolf.md": "---\nid: cr_aaaaaa\nname: Wolf\n---\n" }))).toEqual(["E_UNKNOWN_FOLDER"]);
    expect(codes(await tiny({ "bible/images/ada.jpg": "binary" }))).toEqual([]);
  });

  it("rejects custom entity types that clash with built-in ones", async () => {
    const n = await tiny({
      "book.yaml": "schema_version: 3\nkind: novel\nid: nv_4k8h2c\ntitle: T\nentity_types:\n  - {key: beast, prefix: char, folder: beasts}\n  - {key: ship, prefix: ship, folder: ships}\n",
    });
    expect(codes(n)).toEqual(["E_ENTITY_TYPE"]);
    expect(n.entityTypes.map((t) => t.key)).toContain("ship");
  });

  it("keeps renamed (re-slugged) entity files resolvable by ID", async () => {
    const n = await tiny({ "bible/characters/ada.md": undefined, "bible/characters/ada-varn-renamed.md": "---\nid: char_aaaaaa\nname: Ada Varn\n---\n" });
    expect(n.entities.map((e) => [e.id, e.file])).toEqual([["char_aaaaaa", "bible/characters/ada-varn-renamed.md"]]);
  });
});

describe("notes mentioning a record (heffrey78/gh-writer#205)", () => {
  it("finds the sample's note by the entries and events it mentions", async () => {
    const novel = await loadBook(nodeSource(SAMPLE));
    // Newest first: each entry's own, moved there from its file (D20), then the idea that names them.
    expect(notesMentioning(novel, "char_7f3k2q").map((n) => n.title)).toEqual(["Ada Varn", "What if Ben never sold the plans?"]);
    expect(notesMentioning(novel, "evt_9ab3kd").map((n) => n.id)).toEqual(["note_w1fben"]);
    expect(notesMentioning(novel, "char_b3n0vs").map((n) => n.title)).toEqual(["Ben Varn"]);
  });
});

describe("a scene's notes (heffrey78/gh-writer#222)", () => {
  it("lists the notes on a scene, the one pinned there first, then newest", async () => {
    const note = (id: string, title: string, front: string) => `---\nid: ${id}\ntitle: ${title}\n${front}---\n`;
    const files: Record<string, string> = {
      "book.yaml": "schema_version: 3\nkind: novel\nid: nv_4k8h2c\ntitle: Tiny\n",
      "notes/a.md": note("note_aaaaaa", "Older", "scenes: [sc_aaaaaa]\ncreated: 2026-01-01\n"),
      "notes/b.md": note("note_bbbbbb", "Newer", "scenes: [sc_aaaaaa, sc_bbbbbb]\ncreated: 2026-02-01\n"),
      "notes/c.md": note("note_cccccc", "Pinned", "scenes: [sc_aaaaaa]\npinned: [sc_aaaaaa]\ncreated: 2025-01-01\n"),
      "notes/d.md": note("note_dddddd", "Elsewhere", "scenes: [sc_bbbbbb]\npinned: [sc_bbbbbb]\n"),
    };
    const novel = await loadBook(memorySource(files));
    expect(notesOfScene(novel, "sc_aaaaaa").map((n) => n.title)).toEqual(["Pinned", "Newer", "Older"]);
    expect(notesOfScene(novel, "sc_bbbbbb").map((n) => n.title)).toEqual(["Elsewhere", "Newer"]);
  });
});
