import { kindByKey } from "@writer/core";
import { parseProse, serializeProse } from "@writer/editor";
import { describe, expect, it } from "vitest";

/** A kind's piece template (#42) is written as the editor writes it, so a new piece opened and left alone is saved byte for byte. */

describe("a kind's piece template", () => {
  it.each(["campaign"])("of the %s comes back from the editor as it went in", (key) => {
    // A campaign's session before scenes (D23); a session's first scene, Prep, starts empty now.
    const kind = kindByKey(key);
    const template = kind.before!.piece.template!;
    expect(kind.levels.at(-1)?.firstPiece?.template).toBeUndefined();
    expect(template).toBeTruthy();
    expect(serializeProse(parseProse(template))).toBe(template);
  });

  it("of a recipe comes back as it went in: its two headings", () => {
    const template = kindByKey("recipes").piece.template!;
    expect(template).toBe("## Ingredients\n\n## Method\n");
    expect(serializeProse(parseProse(template))).toBe(template);
  });
});
