import { fileURLToPath } from "node:url";
import { backlinks, compileBook, entriesOf, graphTypes, kindByKey, layoutOf, loadBook, PLAIN_LAYOUT, statusWord, typePlural, validate, vocabulary, withModules } from "@writer/core";
import { snapshots } from "@writer/core/snapshots";
import { nodeSource } from "@writer/core/node";
import { render } from "@writer/export";
import { boardsOf } from "@writer/module-mood-board/core";
import { strFromU8, unzipSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { KINDS, recipes } from "../src/index.ts";

/** The Recipe book (#493): chapters of recipes, an index of ingredients and sources. */

const SAMPLE = fileURLToPath(new URL("../../../examples/sample-recipes", import.meta.url));
const DATE = new Date("2026-12-30T12:00:00Z");

describe("the Recipe book", () => {
  it("is registered with presence, cooking and boards, and none of the Novel's story modules", () => {
    const kind = kindByKey("recipes");
    expect(kind).toBe(withModules(recipes));
    expect(kind.modules).toEqual(["presence", "cooking", "mood-board"]);
    expect(kind.fields.map((f) => f.key)).toEqual(["makes", "takes", "ingredients", "sources", "entities"]);
    expect(kind.statuses.map((s) => s.label)).toEqual(["To try", "Adjusting", "Keeper"]);
    expect(layoutOf(kind)).toBe(PLAIN_LAYOUT);
  });

  it("says a cook's words", () => {
    const w = vocabulary(kindByKey("recipes"));
    expect([w.book.a, w.piece.count(3), w.level("chapter").a, w.codex.One, w.entity.count(2), w.map.One]).toEqual(["a recipe book", "3 recipes", "a chapter", "Index", "2 entries", "Recipe map"]);
    expect(recipes.entityTypes.map(typePlural)).toEqual(["Ingredients", "Sources"]);
  });

  it("says a status by its label, not the key its file holds, as every other kind's already read", () => {
    expect(recipes.statuses.map((s) => statusWord(recipes, s.key))).toEqual(["to try", "adjusting", "keeper"]);
    for (const kind of KINDS.filter((k) => k !== recipes)) for (const s of kind.statuses) expect(statusWord(kind, s.key), kind.key).toBe(s.key);
  });

  it("has a prefix of its own for the book, the chapter, the recipe and each type", () => {
    const own = [recipes.prefix, ...recipes.levels.map((l) => l.prefix), recipes.piece.prefix, ...recipes.entityTypes.map((t) => t.prefix)];
    expect(new Set(own).size).toBe(own.length);
    expect([recipes.prefix, recipes.piece.prefix]).toEqual(["rb", "rcp"]);
  });

  it("reads the sample book clean: its recipes, what they make and what they use", async () => {
    const r = await validate(nodeSource(SAMPLE));
    expect(r.diagnostics).toEqual([]);
    const book = r.novel;
    expect(book.pieces.map((p) => [p.title, p.status, p.fields["makes"], p.fields["takes"]])).toEqual([
      ["Lemon chickpea stew", "keeper", "4 servings", "40 minutes"],
      ["Warm barley salad", "adjusting", "2 servings", "45 minutes"],
      ["Oat soda bread", "keeper", "1 loaf", "1 hour"],
      ["Pear and ginger traybake", "to-try", "12 squares", "1 hour 10 minutes"],
    ]);
    expect(entriesOf(book, book.pieces[2]!, "source")).toEqual(["src_te0car"]);
    expect(backlinks(book, "ing_1em0n0").scenes.map((s) => s.scene.title)).toEqual(["Lemon chickpea stew", "Warm barley salad"]);
    expect(graphTypes(book)).toEqual(["ingredient", "source"]);
  });

  it("has a board of a meal: its recipes, a note and an ingredient, all in the book", async () => {
    const book = await loadBook(nodeSource(SAMPLE));
    const [supper, ...others] = boardsOf(book);
    expect(others).toEqual([]);
    expect(supper!.title).toBe("Supper for six");
    expect(supper!.cards.map((c) => c.kind)).toEqual(["piece", "note", "piece", "piece", "piece", "entry"]);
  });

  it("has Boards under Kitchen, and its own words for what one's for; the other kinds keep theirs", () => {
    expect(recipes.sidebar![0]!.pages).toContain("boards");
    expect(KINDS.filter((k) => k.words.board).map((k) => k.key)).toEqual(["recipes"]);
  });

  it("draws which recipes use each ingredient, and what swaps for what", async () => {
    const files = snapshots(await loadBook(nodeSource(SAMPLE)));
    expect([...files.keys()]).toEqual(["diagrams/relationships.svg", "diagrams/presence-ingredients.svg", "diagrams/README.md"]);
    expect(files.get("diagrams/README.md")).toContain('ing_bvtter ---|"Swap for"| ing_y0gh0r');
  });

  it("compiles to DOCX, EPUB and PDF, each recipe headed by its title", async () => {
    const compiled = await compileBook(await loadBook(nodeSource(SAMPLE)), nodeSource(SAMPLE));
    expect(compiled.chapters.map((c) => c.heading)).toEqual(["Weeknights", "From the Oven"]);
    const headings = compiled.chapters[0]!.blocks.flatMap((b) => (b.kind === "heading" ? [[b.level, b.runs.map((r) => r.text).join("")]] : []));
    expect(headings.filter(([level]) => level === 1)).toEqual([[1, "Lemon chickpea stew"], [1, "Warm barley salad"]]);
    expect(headings.map(([, text]) => text)).toEqual(["Lemon chickpea stew", "Ingredients", "Method", "Warm barley salad", "Ingredients", "For the dressing", "Method", "To serve"]);

    const line = "Crush a few chickpeas against the side of the pan";
    const docx = unzipSync((await render(compiled, "docx", { date: DATE })).bytes);
    expect(strFromU8(docx["word/document.xml"]!)).toContain(line);
    const epub = unzipSync((await render(compiled, "epub", { date: DATE })).bytes);
    expect(Object.entries(epub).some(([path, bytes]) => path.endsWith(".xhtml") && strFromU8(bytes).includes(line))).toBe(true);
    const pdf = await getDocument({ data: new Uint8Array((await render(compiled, "pdf", { date: DATE })).bytes) }).promise;
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) text += (await (await pdf.getPage(i)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ") + " ";
    for (const said of ["Oat soda bread", "Pear and ginger traybake", "For the dressing"]) expect(text.replace(/\s+/g, " ")).toContain(said);
  });
});
