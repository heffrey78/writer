import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { countText, countWords, firstWords, loadBook, proseText, UNTITLED_NOTE, untitledNote } from "../src/index.ts";
import { nodeSource } from "../src/node.ts";

describe("countText", () => {
  test.each([
    ["", 0],
    ["One two three.", 3],
    ["  spaced   out  ", 2],
    ["A well-known, re-entrant idea", 4],
    ["word--word and word—word and word – word", 8],
    ["Don’t, can't, won't", 3],
    ["1,000 people paid $3.50 each, 50% more", 7],
    ["café naïve Ærøskøbing", 3],
    ["“Quoted,” she said… “again!”", 4],
    ["e.g. the U.S.A.", 3],
    ["東京は大きい都市です", 5],
  ])("%j has %i words", (text, words) => {
    expect(countText(text)).toBe(words);
  });
});

describe("countWords", () => {
  test.each([
    ["*Emphasis* and **strong** and _under_ __scores__", 6],
    ["[Ada](#char_7f3k2q) met [Ben Varn](#char_b3n0vs).", 4],
    ["See [the site](https://example.com/a-long/path?q=1 \"Title\").", 3],
    ["A ![map of the river](map.png) here.", 2],
    ["See [the plans][plans].\n\n[plans]: https://example.com/plans", 3],
    ["A claim.[^1]\n\n[^1]: The source.", 4],
    ["<span class=\"x\">raw</span> and <https://example.com>", 2],
    ["5 \\* 3 &amp; caf&eacute; &mdash; done", 4],
    // An escaped mark is text, not the start or end of a link, a footnote or a tag.
    ["\\[](q)", 1],
    ["\\[Awell-known, x[Ada](#char_7f3k2q)", 2],
    ["\\[a](b c)", 3],
    ["x[Ada\\]b](#char_7f3k2q)", 2],
    ["a\\[^b]c", 3],
    ["a \\<b c> d", 4],
    ["\\&amp; so on", 3],
    ["\\\\[Ada](#char_7f3k2q) met Ben", 3], // an escaped backslash, then a mention
    ["> Quoted\n> text.\n\n***\n\n- one\n- two", 4],
    ["Roses are red,\\\nviolets are blue.", 6],
    ["| Day | Event |\n|-----|-------|\n| 1 | Arrival |", 4],
    // D10: numbered lists' numbers aren't words; pictures' captions are, their alt text isn't.
    ["1. Milk\n2. Eggs\n10) Flour", 3],
    ["- Bread\n  1. Rye", 2],
    // A checklist item's tick isn't a word (#273); brackets elsewhere are what they say.
    ["- [x] Milk\n- [ ] Eggs\n  * [X] Brown\n1) [ ] Flour\n> - [x] Quoted", 5],
    ["[x] marks the spot", 4],
    ["![A map of Varn](/images/varn-map.jpg \"The valley, as Tomas drew it\")", 6],
    ["![A map of Varn](/images/varn-map.jpg 'Varn')", 1],
    ["## The Letter\n\nDear Ada,", 4],
    ["In 1984 it rained.", 4],
  ])("%j has %i words", (md, words) => {
    expect(countWords(md)).toBe(words);
  });

  test("proseText drops targets but keeps what a reader sees", () => {
    expect(proseText("[Ada](#char_7f3k2q) &mdash; *yes* \\_x\\_")).toBe("Ada — *yes* _x_");
  });

  test("the sample novel's scenes have the expected counts", async () => {
    const root = join(import.meta.dirname, "../../../examples/sample-novel");
    const novel = await loadBook(nodeSource(root));
    // The sample's prose is plain: a naive whitespace count, ignoring mention targets, agrees.
    const naive = (body: string) => body.replace(/\]\(#[^)]+\)/g, "]").split(/\s+/).filter((w) => /\p{L}|\d/u.test(w)).length;
    for (const scene of novel.pieces) expect(countWords(scene.body), scene.file).toBe(naive(scene.body));
    const station = novel.pieces.find((s) => s.id === "sc_5tat1n")!;
    // Front matter is never part of a body.
    expect(station.body).not.toContain("title:");
    expect(readFileSync(join(root, station.file), "utf8")).toContain("title:");
  });
});

describe("an untitled note's title, from its first words (as Keep's)", () => {
  test("up to six words of the first line with words, as a reader sees them, “…” where it goes on", () => {
    expect(firstWords("Nine flags, one missing.")).toBe("Nine flags, one missing.");
    expect(firstWords("Count the flags on the bridge, all nine of them.")).toBe("Count the flags on the bridge…");
    expect(firstWords("\n\n## *Ask* [Tomas](#char_t0ma5h) about the toll\n\nAnd more.")).toBe("Ask Tomas about the toll");
    expect(firstWords('![The plans](images/plans.jpg "Ben\'s copy")\n\nThe plans, again.')).toBe("Ben's copy");
    expect(firstWords("Supercalifragilisticexpialidocious-and-then-some-more-words-run-together-past-sixty x")).toMatch(/^Supercalifragilisticexpialidocious-and-then-some-more-words…$/);
    expect(firstWords("")).toBe("");
    expect(firstWords("![](images/a.jpg)\n\n---\n")).toBe("");
  });

  test("a note is untitled without a title, or a blank one", () => {
    expect(untitledNote(undefined)).toBe(true);
    expect(untitledNote("  ")).toBe(true);
    // Named so by the writer: their title.
    expect(untitledNote(UNTITLED_NOTE)).toBe(false);
    expect(untitledNote("Flags")).toBe(false);
  });
});
