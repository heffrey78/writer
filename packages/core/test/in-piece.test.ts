import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { entriesInPiece, loadBook, type Book, type Piece } from "../src/index.ts";
import { nodeSource } from "../src/node.ts";

const sample = (name: string) => loadBook(nodeSource(fileURLToPath(new URL(`../../../examples/sample-${name}/`, import.meta.url))));
const novel = await sample("novel");
const campaign = await sample("campaign");
/** The novel with its off-page events not moved into its entries. */
const inFiles = await loadBook(nodeSource(fileURLToPath(new URL("./fixtures/format-3/sample-novel/", import.meta.url))));

/** A piece's entries by name, with their roles. */
const inPiece = (book: Book, title: string) => {
  const piece = book.pieces.find((p) => p.title === title)!;
  return entriesInPiece(book, piece.id).map((x) => [book.entities.find((e) => e.id === x.id)?.name ?? book.moduleRecords.find((r) => r.id === x.id)?.title, x.role]);
};

describe("entriesInPiece", () => {
  it("lists everyone and everything in a scene once, with its role, in the bible's type order", () => {
    expect(inPiece(novel, "The Station")).toEqual([
      ["Ada Varn", "point of view"],
      ["Varn Station", "set here"],
      ["The Sale", "plotline"],
      ["Inheritance", "theme"],
    ]);
    // Ada is the point of view and among the characters, and mentioned: once, as the point of view.
    expect(inPiece(novel, "Walking the Span")).toEqual([
      ["Ada Varn", "point of view"],
      ["Ben Varn", "present"],
      ["The Varn Bridge", "set here"],
      ["The Sale", "plotline"],
      ["Ben's Debt", "plotline"],
      ["Trust", "theme"],
    ]);
  });

  it("adds what the prose only mentions, an off-page event among them, after the entries", () => {
    const piece = novel.pieces[0]!;
    const event = inFiles.moduleRecords.find((r) => r.type === "event")!;
    const changed = { ...piece, body: `[Tomas](#char_t0ma5h) and [the flood](#${event.id}) and [nobody](#char_n0b0dy).\n` } as Piece;
    const book: Book = { ...inFiles, pieces: [changed, ...inFiles.pieces.slice(1)], allPieces: inFiles.allPieces.map((p) => (p.id === piece.id ? changed : p)) };
    const listed = inPiece(book, piece.title);
    expect(listed).toContainEqual(["Tomas Hale", "mentioned"]);
    expect(listed.at(-1)).toEqual([event.title, "mentioned"]);
    // A link to an ID the book doesn't have names nothing.
    expect(listed.map(([name]) => name)).not.toContain(undefined);
  });

  it("says a scene's people in a campaign's words, the party its session's", () => {
    expect(inPiece(campaign, "Prep")).toEqual([
      ["Marta Hollin", "in it"],
      ["Kith", "playing, from the session"],
      ["Aya", "playing, from the session"],
      ["Saltmere", "visited"],
      ["Why the Bell Rings", "advanced"],
    ]);
  });

  it("is empty for a piece the book doesn't have", () => {
    expect(entriesInPiece(novel, "sc_n0ne00")).toEqual([]);
  });
});
