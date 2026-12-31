// @vitest-environment jsdom
import { api } from "@writer/web/api.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Board, BoardCard, Pair } from "../../src/core/index.ts";
import { putCards } from "../../src/web/put-on-board.tsx";

/** A piece's card is one a book's older tools don't read (D35): they're brought up to date before it's written. */

const board: Board = { id: "board_be1fry", title: "B", file: "boards/b.yaml", cards: [] };
const piece = (at: Pair): BoardCard[] => [{ kind: "piece", piece: "rcp_aaaaaa", at, size: [252, 300] }];

function book() {
  const done: string[] = [];
  vi.spyOn(api, "readFile").mockResolvedValue({ content: "id: board_be1fry\ntitle: B\ncards: []\n", hash: "h" } as Awaited<ReturnType<typeof api.readFile>>);
  vi.spyOn(api, "writeFile").mockImplementation((_id, _path, content) => (done.push(content), Promise.resolve({ ok: true, hash: "h2" } as Awaited<ReturnType<typeof api.writeFile>>)));
  const tools = vi.spyOn(api.bible, "updateTools").mockImplementation(() => (done.push("tools"), Promise.resolve({} as Awaited<ReturnType<typeof api.bible.updateTools>>)));
  return { done, tools };
}
afterEach(() => void vi.restoreAllMocks());

describe("putting a piece on a board", () => {
  it("updates the book's tools, then writes the card", async () => {
    const { done } = book();
    await putCards("rb", board, piece);
    expect(done).toEqual(["tools", "id: board_be1fry\ntitle: B\ncards:\n  - { piece: rcp_aaaaaa, at: [ 0, 0 ], size: [ 252, 300 ] }\n"]);
  });

  it("writes nothing when the tools can't be updated, and leaves them alone for any other card", async () => {
    const { done, tools } = book();
    tools.mockRejectedValueOnce(new Error("no"));
    await expect(putCards("rb", board, piece)).rejects.toThrow("no");
    expect(done).toEqual([]);
    await putCards("rb", board, (at) => [{ kind: "entry", entry: "ing_aaaaaa", at, size: [1, 1] }]);
    expect(done).toHaveLength(1);
    expect(done).not.toContain("tools");
  });
});
