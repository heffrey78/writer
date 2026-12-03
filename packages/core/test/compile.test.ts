import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bookImages, compileBook, countWords, flatBlocks, loadBook, memorySource, pieceSections, type CompiledBook, type FileSource } from "../src/index.ts";

const ROOT = fileURLToPath(new URL("../../../examples/sample-novel/", import.meta.url));
const sample: Record<string, string> = Object.fromEntries(
  readdirSync(ROOT, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => [relative(ROOT, join(e.parentPath, e.name)), readFileSync(join(e.parentPath, e.name), "utf8")]),
);
const STATION = "manuscript/01-return/01-arrival/01-the-station.md";

async function open(overrides: Record<string, string> = {}) {
  const source: FileSource = memorySource({ ...sample, ...overrides });
  const novel = await loadBook(source);
  return { novel, source };
}
const text = (book: CompiledBook) => JSON.stringify(book);
const words = (b: CompiledBook["chapters"][number]) => b.blocks.flatMap((x) => (x.kind === "paragraph" ? x.runs.map((r) => r.text) : ["#"])).join(" ");

describe("compiling the manuscript", () => {
  it("keeps a checklist item's tick beside its words (#273)", async () => {
    const body = "- [ ] Eggs\n- [x] *Milk*\n- Bread\n-\n  - [x] under nothing\n\n1. [X] Pack\n";
    const station = sample[STATION]!.replace(/\n---\n[\s\S]*$/, `\n---\n${body}`);
    const { novel, source } = await open({ [STATION]: station });
    const [list, numbered] = (await compileBook(novel, source)).chapters[0]!.blocks;
    expect(list).toMatchObject({ kind: "list", ordered: false, checks: [false, true, null, null] });
    expect(numbered).toMatchObject({ kind: "list", ordered: true, checks: [true] });
    // The item that starts with a list has no words to tick; the list under it has its own.
    expect(list?.kind === "list" && list.items[3]![0]).toMatchObject({ kind: "list", checks: [true] });
    // Formats that flatten lists write the tick as Markdown does.
    expect(flatBlocks([list!, numbered!]).map((b) => (b.kind === "paragraph" ? b.runs.map((r) => r.text).join("") : "#"))).toEqual(["[ ] Eggs", "[x] Milk", "Bread", "[x] under nothing", "[x] Pack"]);
  });

  it("keeps a scene's headings, lists, tables and pictures as blocks of their own (D10)", async () => {
    const body = [
      "## The letter",
      "Dear [Ada](#char_7f3k2q),",
      "1. Sell the *workshop*.\n2. Pay Ben:\n   - the rent\n   - the debt",
      "| Day | Miles |\n|:---|---:|\n| Monday | **12** |",
      "![A map of Varn](/images/varn-map.jpg \"The valley, as Tomas drew it\")",
      "![On the web](https://example.com/x.png)",
      "#### Too deep",
    ].join("\n\n");
    const station = sample[STATION]!.replace(/\n---\n[\s\S]*$/, `\n---\n${body}\n`);
    const { novel, source } = await open({ [STATION]: station });
    const book = await compileBook(novel, source);
    expect(book.chapters[0]!.blocks.slice(0, 6)).toEqual([
      { kind: "heading", level: 2, runs: [{ text: "The letter" }] },
      { kind: "paragraph", runs: [{ text: "Dear Ada," }] },
      {
        kind: "list",
        ordered: true,
        start: 1,
        items: [
          [{ kind: "paragraph", runs: [{ text: "Sell the " }, { text: "workshop", em: true }, { text: "." }] }],
          [
            { kind: "paragraph", runs: [{ text: "Pay Ben:" }] },
            { kind: "list", ordered: false, start: 1, items: [[{ kind: "paragraph", runs: [{ text: "the rent" }] }], [{ kind: "paragraph", runs: [{ text: "the debt" }] }]] },
          ],
        ],
      },
      { kind: "table", align: ["left", "right"], header: [[{ text: "Day" }], [{ text: "Miles" }]], rows: [[[{ text: "Monday" }], [{ text: "12", strong: true }]]] },
      { kind: "image", path: "images/varn-map.jpg", alt: "A map of Varn", caption: "The valley, as Tomas drew it" },
      // A picture from the web isn't the novel's: left out, as before. A heading too deep reads as level 3.
      { kind: "heading", level: 3, runs: [{ text: "Too deep" }] },
    ]);
    expect(bookImages(book)).toEqual(["images/varn-map.jpg"]);
    expect(flatBlocks(book.chapters[0]!.blocks.slice(0, 5)).map((b) => (b.kind === "paragraph" ? b.runs.map((r) => r.text).join("") : "#"))).toEqual([
      "The letter",
      "Dear Ada,",
      "Sell the workshop.",
      "Pay Ben:",
      "the rent",
      "the debt",
      "Day   Miles",
      "Monday   12",
      "The valley, as Tomas drew it",
    ]);
  });

  it("puts the chapters and their scenes in reading order, parts marked, scenes set apart by breaks", async () => {
    const { novel, source } = await open();
    const book = await compileBook(novel, source);
    expect(book).toMatchObject({ title: "The Bridge at Varn", author: "Writer sample", language: "en", sceneBreak: "#", runningHead: "sample / BRIDGE AT VARN / ", end: "THE END", spacing: 2 });
    expect(book.chapters.map((c) => [c.number, c.heading, c.part?.title])).toEqual([
      [1, "Chapter One: Arrival", "Return"],
      [2, "Chapter Two: Old Debts", undefined],
      [3, "Chapter Three: Night Crossing", "The Sale"],
      [4, "Chapter Four: Varn Holds", undefined],
    ]);
    for (const [i, chapter] of pieceSections(novel).entries()) {
      const scenes = chapter.childIds.filter((id) => novel.allPieces.find((s) => s.id === id)?.body.trim());
      expect(book.chapters[i]!.blocks.filter((b) => b.kind === "break").length, chapter.id).toBeGreaterThanOrEqual(scenes.length - 1);
      expect(book.chapters[i]!.blocks[0]?.kind).toBe("paragraph");
      expect(book.chapters[i]!.blocks.at(-1)?.kind).toBe("paragraph");
    }
    expect(book.words).toBe(novel.pieces.reduce((n, s) => n + countWords(s.body), 0));
    expect(book.titlePage.wordCount).toBe(`about ${(Math.round(book.words / 100) * 100).toLocaleString("en-US")} words`);
  });

  it("takes footnotes as the chapter's notes, numbered as they're first referred to, their text out of the page (#58)", async () => {
    const BRIDGE = "manuscript/01-return/01-arrival/02-the-bridge.md";
    const withBody = (path: string, body: string) => sample[path]!.replace(/\n---\n[\s\S]*$/, `\n---\n${body}`);
    const { novel, source } = await open({
      // Each file's labels are its own: both say [^1].
      [STATION]: withBody(STATION, "The clock ran fast.[^1] It always had.[^1] *Twelve* years.[^n]\n\n[^1]: Four minutes, by the station master's watch.\n\n[^n]: See also[^1].\n"),
      [BRIDGE]: withBody(BRIDGE, "Nine piers.[^1]\n\n[^1]: Counted from the town side.\n\n    Twice.\n"),
    });
    const book = await compileBook(novel, source);
    const [first, ...rest] = book.chapters;
    expect(first!.blocks.slice(0, 1)).toEqual([
      { kind: "paragraph", runs: [{ text: "The clock ran fast." }, { text: "1", note: 1 }, { text: " It always had." }, { text: "1", note: 1 }, { text: " " }, { text: "Twelve", em: true }, { text: " years." }, { text: "2", note: 2 }] },
    ]);
    expect(first!.notes).toEqual([
      { number: 1, blocks: [{ kind: "paragraph", runs: [{ text: "Four minutes, by the station master's watch." }] }] },
      { number: 2, blocks: [{ kind: "paragraph", runs: [{ text: "See also" }, { text: "1", note: 1 }, { text: "." }] }] },
      { number: 3, blocks: [{ kind: "paragraph", runs: [{ text: "Counted from the town side." }] }, { kind: "paragraph", runs: [{ text: "Twice." }] }] },
    ]);
    // The notes' text isn't the page's; chapters without footnotes have no notes.
    expect(JSON.stringify(first!.blocks)).not.toContain("Four minutes");
    expect(JSON.stringify(first!.blocks)).not.toContain("[^");
    expect(rest.every((c) => c.notes === undefined)).toBe(true);
  });

  it("keeps only the story's words: mentions as their words, no IDs, front matter or hidden notes", async () => {
    const { novel, source } = await open();
    const book = await compileBook(novel, source);
    expect(text(book)).not.toMatch(/#char_|#loc_|\]\(|<!--|^---|synopsis/);
    expect(words(book.chapters[1]!)).toContain(`Tomas did not look up from the lathe when she came in.`);
  });

  it("sets a mention of an off-page event as its words, like an entry's", async () => {
    const station = sample[STATION]!;
    const { novel, source } = await open({ [STATION]: `${station.trimEnd()}\n\nShe thought of [the flood](#evt_9ab3kd) again.\n` });
    const book = await compileBook(novel, source);
    expect(text(book)).not.toContain("#evt_");
    expect(words(book.chapters[0]!)).toContain("She thought of the flood again.");
  });

  it("keeps italic and bold, line breaks, quotes and breaks written in a scene", async () => {
    const station = sample[STATION]!.replace(/\n---\n[\s\S]*$/, "\n---\n");
    const { novel, source } = await open({
      [STATION]: `${station}She said it _twice_, **loudly**, and _**both**_.\n\nA line\\\nbroken.\n\n<!-- a note for later -->\n\n***\n\n> A letter, quoted.\n`,
    });
    const book = await compileBook(novel, source, { to: pieceSections(novel)[0]!.id });
    const blocks = book.chapters[0]!.blocks;
    expect(blocks[0]).toEqual({ kind: "paragraph", runs: [{ text: "She said it " }, { text: "twice", em: true }, { text: ", " }, { text: "loudly", strong: true }, { text: ", and " }, { text: "both", em: true, strong: true }, { text: "." }] });
    expect(blocks[1]).toEqual({ kind: "paragraph", runs: [{ text: "A line\nbroken." }] });
    expect(blocks[2]).toEqual({ kind: "break" });
    expect(blocks[3]).toEqual({ kind: "paragraph", runs: [{ text: "A letter, quoted." }], quote: true });
    // Then the next scene, after one break.
    expect(blocks[4]).toEqual({ kind: "break" });
  });

  it("compiles a range of chapters, keeping their numbers", async () => {
    const { novel, source } = await open();
    const book = await compileBook(novel, source, { from: pieceSections(novel)[1]!.id, to: pieceSections(novel)[2]!.id });
    expect(book.chapters.map((c) => [c.number, c.heading, c.part?.title])).toEqual([
      [2, "Chapter Two: Old Debts", undefined],
      [3, "Chapter Three: Night Crossing", "The Sale"],
    ]);
    expect(book.words).toBeLessThan((await compileBook(novel, source)).words);
    await expect(compileBook(novel, source, { from: pieceSections(novel)[2]!.id, to: pieceSections(novel)[1]!.id })).rejects.toThrow("ends before it starts");
    await expect(compileBook(novel, source, { from: "ch_nope00" })).rejects.toThrow("isn't in the book");
  });

  it("follows a preset: title page, header, scene break, headings, word count, front and back matter", async () => {
    const { novel, source } = await open({
      "compile.yaml": [
        "presets:",
        "  submission:",
        "    title_page:",
        "      author: Ada Writer",
        "      contact: [Ada Writer, 1 Bridge Street, ada@example.com]",
        "      short_title: Varn",
        "    scene_break: '* * *'",
        "    chapter_heading: number",
        "    word_count: exact",
        "    front: [front/dedication.md]",
        "    back: [back/thanks.md]",
        "  ebook:",
        "    chapter_heading: title",
        "    word_count: none",
        "",
      ].join("\n"),
      "front/dedication.md": "# For my father\n\nWho set the clock four minutes fast.\n",
      "back/thanks.md": "Thank you, _Varn_.\n",
    });
    expect(novel.diagnostics.filter((d) => d.file === "compile.yaml")).toEqual([]);
    const book = await compileBook(novel, source);
    expect(book.runningHead).toBe("Writer / VARN / ");
    expect(book.titlePage).toEqual({ contact: ["Ada Writer", "1 Bridge Street", "ada@example.com"], wordCount: `${book.words.toLocaleString("en-US")} words` });
    expect(book.sceneBreak).toBe("* * *");
    expect(book.chapters[0]!.heading).toBe("Chapter One");
    expect(book.front).toEqual([{ title: "For my father", blocks: [{ kind: "paragraph", runs: [{ text: "Who set the clock four minutes fast." }] }] }]);
    expect(book.back).toEqual([{ title: "thanks", blocks: [{ kind: "paragraph", runs: [{ text: "Thank you, " }, { text: "Varn", em: true }, { text: "." }] }] }]);
    const ebook = await compileBook(novel, source, { preset: "ebook" });
    expect(ebook.chapters[0]!.heading).toBe("Arrival");
    expect(ebook.titlePage.wordCount).toBeUndefined();
    await expect(compileBook(novel, source, { preset: "nope" })).rejects.toThrow("no preset “nope”");
  });

  it("reports a preset naming a missing file, or a setting it doesn't know", async () => {
    const { novel } = await open({ "compile.yaml": "presets:\n  draft:\n    front: [front/missing.md]\n    chapter_heading: fancy\n" });
    expect(novel.diagnostics.filter((d) => d.file === "compile.yaml").map((d) => d.code).sort()).toEqual(["E_MISSING_FILE", "E_SCHEMA"]);
  });
});
