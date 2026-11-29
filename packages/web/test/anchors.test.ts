import { fileURLToPath } from "node:url";
import { loadBook, writeAnchor } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { describe, expect, it } from "vitest";
import { passageOf } from "../src/issues/anchors.ts";

/** An issue's passage, wherever it is now: one anchored to a session before scenes opens at the session's first scene (D23). */

const SAMPLE = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));

describe("an issue's passage", () => {
  it("is in the scene it names", async () => {
    const book = await loadBook(nodeSource(SAMPLE));
    const p = passageOf({ body: writeAnchor({ scene: "scn_tw0002", quote: "waits with the clapper" }) }, book);
    expect([p?.scene?.id, p?.found]).toEqual(["scn_tw0002", true]);
  });

  it("is in a session's first scene, where the issue names the session from before scenes", async () => {
    const book = await loadBook(nodeSource(SAMPLE));
    const p = passageOf({ body: `Who has it?\n\n${writeAnchor({ scene: "ses_tw0002", quote: "waits with the clapper" })}` }, book);
    expect([p?.scene?.id, p?.scene?.title, p?.found]).toEqual(["scn_tw0002", "Prep", true]);
  });
});
