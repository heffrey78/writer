import { appendLogLine, readModuleLog, type Note } from "@writer/core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { COOKED, cookingLine, cookingsOf, type Cooking } from "../src/core/index.ts";

/** cooked.yaml (D34, #495): each time a recipe was cooked, a line. */

const items = (text: string) => readModuleLog(COOKED, text).lines.map((l) => l.item);
const STEW: Cooking = { recipe: "rcp_st3w01", on: "2026-12-30", made: "6 servings", note: "note_4k8h2c" };

describe("a cooking's line", () => {
  it("is one a person reads, words quoted only where YAML needs it", () => {
    expect(cookingLine(STEW)).toBe("- { recipe: rcp_st3w01, on: 2026-12-30, made: 6 servings, note: note_4k8h2c }");
    expect(cookingLine({ recipe: "rcp_st3w01", on: "2026-12-30" })).toBe("- { recipe: rcp_st3w01, on: 2026-12-30 }");
    expect(cookingLine({ ...STEW, made: "2 × 1 loaf" })).toContain("made: 2 × 1 loaf,");
    expect(cookingLine({ ...STEW, made: "6" })).toContain('made: "6"');
    expect(cookingLine({ ...STEW, made: "1 loaf, sliced: big" })).toContain('made: "1 loaf, sliced: big"');
  });

  it("reads back as it was, whatever was made", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ minLength: 1 }), fc.string({ unit: "grapheme", minLength: 1 }), fc.constantFrom("2 × 1 loaf", "½ tray", "4-6 buns", "1 2", "true", "null", "6", "6 # not", "a: b", "- x", "x\ny")).filter((s) => s.trim() === s), (made) => {
        expect(items(appendLogLine(COOKED, "", cookingLine({ ...STEW, made })))).toEqual([{ ...STEW, made }]);
      }),
    );
  });
});

describe("the log", () => {
  it("starts with its header, and is added to with every byte before kept, comments and all", () => {
    const first = appendLogLine(COOKED, "", cookingLine(STEW));
    expect(first).toBe(`${COOKED.header}\n${cookingLine(STEW)}\n`);
    const byHand = `# My own words.\n\n- {recipe: rcp_st3w01, on: "2026-01-02",   made: 6}  # with Ines\n- nonsense`;
    expect(appendLogLine(COOKED, byHand, cookingLine(STEW))).toBe(`${byHand}\n${cookingLine(STEW)}\n`);
    expect(items(byHand)).toEqual([{ recipe: "rcp_st3w01", on: "2026-01-02", made: "6" }]);
  });

  it("leaves out a line that isn't a cooking, with a warning", () => {
    const lines = ["- { recipe: rcp_st3w01, on: 2026-02-30 }", "- { recipe: nobody, on: 2026-02-03 }", "- { on: 2026-02-03 }", "- [", "words", "- { recipe: rcp_st3w01, on: 2026-02-03, note: 7 }"];
    const { lines: read, diagnostics } = readModuleLog(COOKED, lines.join("\r\n"));
    expect(read).toEqual([{ item: { recipe: "rcp_st3w01", on: "2026-02-03" }, line: 6 }]);
    expect(diagnostics.map((d) => [d.severity, d.code, d.file, d.line])).toEqual([1, 2, 3, 4, 5].map((n) => ["warning", "W_COOKED", "cooked.yaml", n]));
  });

  it("gives a recipe's times the latest first, each with its note while there is one", () => {
    const note = { id: "note_4k8h2c", body: "Needed more lemon." } as Note;
    const log = [STEW, { recipe: "rcp_st3w01", on: "2026-11-02", note: "note_g0ne00" }, { recipe: "rcp_bread0", on: "2026-12-31" }, { recipe: "rcp_st3w01", on: "2026-12-30" }];
    const book = { logs: { cooked: log.map((item, line) => ({ item, line })) }, notes: [note] };
    expect(cookingsOf(book, "rcp_st3w01")).toEqual([log[3], { ...STEW, about: note }, log[1]]);
    expect(cookingsOf({ logs: {}, notes: [] }, "rcp_st3w01")).toEqual([]);
  });
});
