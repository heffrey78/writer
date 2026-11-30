import { describe, expect, it, vi } from "vitest";

// The page's API isn't reached: only the joining of words and files is tested here.
vi.mock("../src/api.ts", () => ({ api: {} }));
const { withWords } = await import("../src/dictation/place.ts");

/** A dictation placed at the start or the end of a piece (#259): the rest of the file byte for byte. */

const front = "---\nid: sc_br1dg3\ntitle: Walking the Span   # kept as written\nstatus: drafted\n---\n";

describe("withWords", () => {
  it("adds at the end as a paragraph of its own, the file's own bytes before it", () => {
    const file = `${front}\nAda walked.\n\nBen waved.\n`;
    const out = withWords(file, "Ben did not wave back.\n", "end");
    expect(out).toBe(`${front}\nAda walked.\n\nBen waved.\n\nBen did not wave back.\n`);
  });

  it("adds at the start after the front matter's blank line, the rest untouched", () => {
    const file = `${front}\nAda walked.\n\nBen waved.`;
    const out = withWords(file, "  At dawn.  ", "start");
    expect(out).toBe(`${front}\nAt dawn.\n\nAda walked.\n\nBen waved.`);
  });

  it("fills a piece with no text yet, either way, and leaves a file alone for no words", () => {
    expect(withWords(front, "First words.", "end")).toBe(`${front}First words.\n`);
    expect(withWords(front, "First words.", "start")).toBe(`${front}First words.\n`);
    expect(withWords("", "Just these.", "end")).toBe("Just these.\n");
    expect(withWords(`${front}Text.\n`, "  \n", "end")).toBe(`${front}Text.\n`);
  });

  it("keeps paragraphs of a dictation of several", () => {
    expect(withWords(`${front}One.\n`, "Two.\n\nThree.", "end")).toBe(`${front}One.\n\nTwo.\n\nThree.\n`);
  });
});
