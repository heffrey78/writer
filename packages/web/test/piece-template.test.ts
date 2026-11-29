import { kindByKey } from "@writer/core";
import { parseProse, serializeProse } from "@writer/editor";
import { describe, expect, it } from "vitest";

/** A kind's piece template (#42) is written as the editor writes it, so a new piece opened and left alone is saved byte for byte. */

describe("a kind's piece template", () => {
  it.each(["campaign"])("of the %s comes back from the editor as it went in", (key) => {
    // A campaign's is its session's first scene's, Prep (D23); before scenes, its session's.
    const kind = kindByKey(key);
    const template = kind.levels.at(-1)?.firstPiece?.template ?? kind.piece.template!;
    expect(kind.before?.piece.template).toBe(template);
    expect(template).toBeTruthy();
    expect(serializeProse(parseProse(template))).toBe(template);
  });
});
