import { fileURLToPath } from "node:url";
import { compileBook, loadBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { begun, currentStep, madeText, makesAndTakes, newSession, nextCount, readNumber, readRecipe, readSession, scaleLine, servingsOf, startedAgain, tick, ticked, underWay } from "../src/core/index.ts";

/** A recipe read from its text (D34, #494): its lines, its amounts scaled as they're shown, and what's ticked. */

const SAMPLE = fileURLToPath(new URL("../../../../examples/sample-recipes", import.meta.url));
const book = await loadBook(nodeSource(SAMPLE));
const recipe = (id: string) => book.pieces.find((p) => p.id === id)!;
const shown = (line: string, factor: number) => {
  const { amount, rest } = scaleLine(line, factor);
  return `[${amount}]${rest}`;
};

describe("an amount", () => {
  it("is a whole number, a decimal, a fraction or a range", () => {
    expect(["2", "1.5", "1,5", "0,125", "1,500", "1/2", "1 1/2", "½", "1½", "1 ½", "1⁄4"].map(readNumber)).toEqual([2, 1.5, 1.5, 0.125, 1500, 0.5, 1.5, 0.5, 1.5, 1.5, 0.25]);
    expect(["1/0", "1.2.3", "", "two"].map(readNumber)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it.each([
    ["2 tbsp olive oil", 1.5, "[3] tbsp olive oil"],
    ["2-3 cloves garlic", 2, "[4-6] cloves garlic"],
    ["2 to 3 carrots", 2, "[4 to 6] carrots"],
    ["1 1/2 tsp cumin", 2, "[3] tsp cumin"],
    ["1/2 lemon", 3, "[1½] lemon"],
    ["½ lemon", 0.5, "[¼] lemon"],
    ["1 egg", 1.25, "[1¼] egg"],
    ["1 cup milk", 1 / 3, "[⅓] cup milk"],
    ["1 tsp salt", 1 / 20, "[0.05] tsp salt"],
    ["800 g / 28 oz chickpeas", 2, "[1600 g / 56] oz chickpeas"],
    ["1 cup/240 ml milk", 0.5, "[½ cup/120] ml milk"],
    ["1 lb 4 oz beef", 2, "[2 lb 8] oz beef"],
    ["1.2 l stock", 1.5, "[1.8] l stock"],
    ["1,5 l stock", 1.5, "[2,25] l stock"],
    ["1,500 g flour", 2, "[3000] g flour"],
    ["150g barley", 1.25, "[188]g barley"],
    ["2-inch piece of ginger", 2, "[4]-inch piece of ginger"],
    // Only the number it starts with.
    ["1 tin (400 g) tomatoes", 2, "[2] tin (400 g) tomatoes"],
    ["2 x 400 g tins", 2, "[4] x 400 g tins"],
    // A name that starts with a number isn't an amount.
    ["00 flour", 2, "[]00 flour"],
    ["70% dark chocolate", 2, "[]70% dark chocolate"],
    ["5-spice powder", 2, "[]5-spice powder"],
    ["Salt and black pepper", 2, "[]Salt and black pepper"],
    ["about 200 g rice", 2, "[]about 200 g rice"],
  ])("%s × %d", (line, factor, said) => {
    expect(shown(line, factor)).toBe(said);
  });

  it("scaled by 1, is the line as written, whatever it is", () => {
    const parts = fc.constantFrom("1", "2-3", "1 1/2", "½", "800 g / 28 oz", "1,5", " / ", "-", " ", "g", "lb", " oz ", "/", "0", ".", "x", "é", "⅓", "\u00a0");
    fc.assert(fc.property(fc.oneof(fc.string(), fc.string({ unit: "grapheme" }), fc.array(parts).map((p) => p.join(""))), (line) => {
      const { amount, rest } = scaleLine(line, 1);
      expect(amount + rest).toBe(line);
    }));
  });

  it("scaled by anything, never throws, never says nothing or NaN, and only changes the amount", () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 5000 }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 1, max: 40 }), (n, to, from) => {
      const { amount, rest } = scaleLine(`${n} g flour, 2 sieves`, to / from);
      expect(rest).toBe(" g flour, 2 sieves");
      expect(Number(amount)).toBeGreaterThan(0);
      expect(Math.abs(Number(amount) - (n * to) / from)).toBeLessThanOrEqual(Math.max(0.5, ((n * to) / from) * 0.01));
    }));
    fc.assert(fc.property(fc.string({ unit: "grapheme" }), fc.double({ min: 0.01, max: 100, noNaN: true }), (line, factor) => {
      const { amount, rest } = scaleLine(line, factor);
      expect(line.endsWith(rest)).toBe(true);
      expect(amount).not.toMatch(/NaN|Infinity|undefined/);
    }));
  });
});

describe("what it makes", () => {
  it("scales from its first number, and by the recipe where it has none", () => {
    expect(servingsOf("4 servings")).toEqual({ count: 4, written: true });
    expect(servingsOf("Enough for 6")).toEqual({ count: 6, written: true });
    expect(servingsOf("a big pan")).toEqual({ count: 1, written: false });
    expect(servingsOf(undefined)).toEqual({ count: 1, written: false });
  });

  it("is said at another count", () => {
    expect(madeText("4 servings", 4)).toBe("4 servings");
    expect(madeText("4 servings", 6)).toBe("6 servings");
    expect(madeText("4 servings", 1)).toBe("1 serving");
    expect(madeText("4-6 servings", 8)).toBe("8-12 servings");
    expect(madeText("1 loaf", 2)).toBe("2 × 1 loaf");
    expect(madeText("1 loaf", 0.5)).toBe("½ × 1 loaf");
    expect(madeText(undefined, 2)).toBe("2 × the recipe");
  });

  it("goes up and down by one, to a half, never to none", () => {
    expect([nextCount(4, 1, 4), nextCount(4, -1, 4), nextCount(1, -1, 4), nextCount(999, 1, 4)]).toEqual([5, 3, 1, 999]);
    expect([nextCount(1, -1, 1), nextCount(0.5, -1, 1), nextCount(0.5, 1, 1), nextCount(2, -1, 1)]).toEqual([0.5, 0.5, 1, 1]);
    // Back through the amount as written, where it isn't a whole number.
    expect([nextCount(1.5, 1, 1.5), nextCount(2.5, -1, 1.5), nextCount(1, 1, 1.5), nextCount(2, -1, 1.5)]).toEqual([2.5, 1.5, 1.5, 1.5]);
  });
});

describe("a recipe's text", () => {
  it("reads as the ingredients under Ingredients and the steps under Method, mentions as their words", () => {
    const stew = readRecipe(recipe("rcp_st3w01").body);
    expect(stew.ingredients.map((l) => l.text)).toContain("800 g / 28 oz tinned chickpeas, drained");
    expect([stew.ingredients.length, stew.steps.length]).toEqual([10, 5]);
    expect(stew.steps[1]!.text).toBe("Stir in the garlic and cumin for 1 minute.");
  });

  it("groups lines by deeper headings", () => {
    const salad = readRecipe(recipe("rcp_sa1ad0").body);
    expect(salad.ingredients.map((l) => l.group)).toEqual([undefined, undefined, undefined, undefined, "For the dressing", "For the dressing", "For the dressing"]);
    expect(salad.steps.map((l) => l.group)).toEqual([undefined, undefined, "To serve", "To serve"]);
  });

  it("takes a paragraph as a step, and a pasted recipe's other headings", () => {
    expect(readRecipe(recipe("rcp_pear00").body).steps).toHaveLength(3);
    const pasted = readRecipe("# INGREDIENTS:\r\n\r\nFor two.\r\n\r\n* 1 egg\r\n* salt\r\n\r\n# Directions\r\n\r\nBoil it.\r\n\r\nPeel it.\r\n\r\n# Notes\r\n\r\nGood cold.");
    expect(pasted.ingredients.map((l) => l.text)).toEqual(["1 egg", "salt"]);
    expect(pasted.steps.map((l) => l.text)).toEqual(["Boil it.", "Peel it."]);
  });

  it("tells two lines of the same words apart, and lists what's in a list inside one", () => {
    expect(readRecipe("## Ingredients\n\n- 1 tsp salt\n- 1 tsp salt\n").ingredients.map((l) => l.key)).toEqual(["0:1 tsp salt", "1:1 tsp salt"]);
    expect(readRecipe("## Method\n\n1. Mix:\n   - flour\n   - salt\n2. Bake.\n").steps.map((l) => l.text)).toEqual(["Mix:", "flour", "salt", "Bake."]);
  });

  it("says which heading is missing", () => {
    expect(readRecipe("Just boil an egg.")).toEqual({ ingredients: [], steps: [], has: { ingredients: false, steps: false } });
    expect(readRecipe("## Ingredients\n\n## Method\n").has).toEqual({ ingredients: true, steps: true });
  });

  it("never throws, whatever the text", () => {
    const bits = fc.constantFrom("## Ingredients\n", "## Method\n", "### x\n", "- ", "1. ", "\n\n", "> ", "| a |\n|--|\n", "```\n", "[x](#ing_a)", "![](images/a.png)", "<!-- x -->", "[^1]", "[^1]: n\n", "½ cup", "    ", "\r\n");
    fc.assert(fc.property(fc.oneof(fc.string(), fc.array(bits, { maxLength: 30 }).map((b) => b.join(""))), (text) => {
      const r = readRecipe(text);
      for (const l of [...r.ingredients, ...r.steps]) expect(l.text.trim()).not.toBe("");
      for (const list of [r.ingredients, r.steps]) expect(new Set(list.map((l) => l.key)).size).toBe(list.length);
    }));
  });
});

describe("a session", () => {
  const before = readRecipe("## Method\n\n1. Chop.\n2. Fry.\n3. Eat.\n").steps;

  it("ticks a line and takes it back, and says the step to do now", () => {
    let s = newSession(new Date("2026-12-30T18:00:00Z"));
    expect(underWay(s)).toBe(false);
    s = tick(s, "steps", before[0]!.key, true);
    expect([underWay(s), ticked(before, s.steps), currentStep(before, s.steps)?.text]).toEqual([true, 1, "Fry."]);
    s = tick(s, "steps", before[0]!.key, false);
    expect(currentStep(before, s.steps)?.text).toBe("Chop.");
  });

  it("keeps its ticks on the lines still there when the recipe changes", () => {
    const keys = before.slice(0, 2).map((l) => l.key);
    const after = readRecipe("## Method\n\n1. Wash.\n2. Chop.\n3. Fry gently.\n4. Eat.\n").steps;
    expect(after.filter((l) => keys.includes(l.key)).map((l) => l.text)).toEqual(["Chop."]);
    expect(ticked(after, keys)).toBe(1);
  });

  it("started again, has nothing ticked or scaled and keeps the note written while cooking (#518)", () => {
    const now = new Date("2026-12-30T19:00:00Z");
    const was = { ...tick(newSession(new Date(0)), "steps", before[0]!.key, true), count: 6, words: "Less salt." };
    const again = startedAgain(was, now);
    expect(again).toEqual({ ...newSession(now), words: "Less salt." });
    expect([begun(was), begun(again), underWay(again)]).toEqual([true, false, true]);
    expect(underWay(startedAgain({ ...was, words: "" }, now))).toBe(false);
  });

  it("comes back as it was kept, and isn't one if what's kept can't be read", () => {
    const s = { ...tick(newSession(new Date(0)), "ingredients", "0:1 egg", true), count: 6 };
    expect(readSession(JSON.stringify(s))).toEqual(s);
    for (const kept of [null, "", "{", "[]", "null", '{"started":1}', '{"started":"no"}']) expect(readSession(kept)).toBeUndefined();
    expect(readSession('{"started":"2026-12-30T18:00:00Z","count":-1,"steps":[1,"0:a"]}')).toEqual({ started: "2026-12-30T18:00:00Z", ingredients: [], steps: ["0:a"] });
  });
});

describe("the compiled recipe", () => {
  it("says what it makes and takes under its title, and nothing where its card doesn't", async () => {
    const chapters = (await compileBook(book, nodeSource(SAMPLE))).chapters;
    expect(chapters[0]!.blocks.slice(0, 2)).toEqual([
      { kind: "heading", level: 1, runs: [{ text: "Lemon chickpea stew" }] },
      { kind: "paragraph", runs: [{ text: "Makes 4 servings · Takes 40 minutes", em: true }] },
    ]);
    expect(makesAndTakes({ ...recipe("rcp_bread0"), fields: { takes: "1 hour" } })).toBe("Takes 1 hour");
    expect(makesAndTakes({ ...recipe("rcp_bread0"), fields: {} })).toBe("");
  });
});
