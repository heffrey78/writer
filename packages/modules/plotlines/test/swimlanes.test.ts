import { fileURLToPath } from "node:url";
import { loadBook } from "@writer/core";
import { gaps } from "@writer/core/diagrams";
import { nodeSource } from "@writer/core/node";
import { describe, expect, it } from "vitest";
import { cellKey, filteredSwimlanes, plotlinesOf, plotlinesSvg, swimlanes } from "../src/core/index.ts";

const novel = await loadBook(nodeSource(fileURLToPath(new URL("../../../../examples/sample-novel/", import.meta.url))));

describe("a scene's plotlines", () => {
  it("read with a plain ID or no weight as a major beat", () => {
    const betrayal = novel.pieces.find((s) => s.id === "sc_0d9wm4")!;
    expect(plotlinesOf(betrayal)).toEqual([
      { id: "plot_h315tz", weight: "major", beat: "The plans have been sold" },
      { id: "plot_gr1efa", weight: "major", beat: "Ben confesses the debt" },
    ]);
  });
});

describe("swimlanes", () => {
  it("lays plotlines, by name, against every scene in reading order, grouped by chapter and part", () => {
    const s = swimlanes(novel);
    expect(s.lanes.map((l) => l.name)).toEqual(["Ben's Debt", "The Sale"]);
    expect(s.scenes.map((x) => x.id)).toEqual(novel.pieces.map((x) => x.id));
    expect(s.chapters.map((c) => [c.title, c.span])).toEqual([["Arrival", 2], ["Old Debts", 2], ["Night Crossing", 2], ["Varn Holds", 2]]);
    expect(s.parts.map((p) => [p.part.title, p.span])).toEqual([["Return", 4], ["The Sale", 4]]);
  });

  it("marks each scene's plotlines with their weight and beat, exactly as in the scenes", () => {
    const s = swimlanes(novel);
    expect(s.marks.get(cellKey("plot_h315tz", "sc_0d9wm4"))).toEqual({ weight: "major", beat: "The plans have been sold" });
    expect(s.marks.get(cellKey("plot_gr1efa", "sc_1edger"))).toEqual({ weight: "major" });
    expect(s.marks.has(cellKey("plot_gr1efa", "sc_5tat1n"))).toBe(false);
    const total = novel.pieces.reduce((n, scene) => n + plotlinesOf(scene).length, 0);
    expect(s.marks.size).toBe(total);
  });
});

describe("gaps", () => {
  const book = swimlanes(novel);
  it("finds stretches longer than the threshold between beats, and after the last one to the end", () => {
    // The Sale: The Station, Span, Workshop, Betrayal, Offer, Rivet; quiet only for Ben's Ledger (1) and The Flood (1).
    // Ben's Debt: Span, Ledger, Betrayal, Flood, Rivet; quiet for Workshop (1), Offer (1).
    expect(gaps(book, { scenes: 1 })).toEqual([]);
    expect(gaps(book, { scenes: 0 }).map((g) => [g.lane, g.from, g.to, g.scenes, g.open])).toEqual([
      ["plot_gr1efa", "sc_w0rk5h", "sc_w0rk5h", 1, false],
      ["plot_gr1efa", "sc_0ffer5", "sc_0ffer5", 1, false],
      ["plot_h315tz", "sc_1edger", "sc_1edger", 1, false],
      ["plot_h315tz", "sc_f100d0", "sc_f100d0", 1, false],
    ]);
  });

  it("counts words when asked, and reports a thread that's never picked up again", () => {
    const ledgerWords = gaps(book, { scenes: 0 }).find((g) => g.from === "sc_1edger")!.words;
    expect(gaps(book, { words: ledgerWords }).some((g) => g.from === "sc_1edger")).toBe(false);
    expect(gaps(book, { words: ledgerWords - 1 }).some((g) => g.from === "sc_1edger")).toBe(true);
    // The first four scenes alone: The Sale's last beat is Tomas's Workshop, and Ben's Ledger follows without it.
    const early = gaps(swimlanes(novel, novel.pieces.slice(0, 4)), { scenes: 0 });
    expect(early.find((g) => g.lane === "plot_h315tz")).toMatchObject({ from: "sc_1edger", to: "sc_1edger", scenes: 1, open: true });
  });

});

describe("swimlanes filtered by a plotline's field (#365)", () => {
  it("keeps only the plotlines whose field holds the value, named in the export", () => {
    const book = {
      ...novel,
      entityTypes: novel.entityTypes.map((t) => (t.key === "plotline" ? { ...t, fields: [{ key: "arc", holds: "choice" as const, options: ["main", "sub"] }] } : t)),
      entities: novel.entities.map((e) => (e.type === "plotline" ? { ...e, fields: { arc: e.id === "plot_h315tz" ? "main" : "sub" } } : e)),
    };
    const s = swimlanes(book);
    const main = filteredSwimlanes(book, s, [{ key: "arc", value: "main" }]);
    expect(main.lanes.map((l) => l.id)).toEqual(["plot_h315tz"]);
    expect(main.marks).toBe(s.marks);
    expect(filteredSwimlanes(book, s, [])).toBe(s);
    const svg = plotlinesSvg(book, [{ key: "arc", value: "main" }]);
    expect(svg).toContain("Plotlines by scene (Arc: main)");
    expect(plotlinesSvg(book, [])).toBe(plotlinesSvg(book));
  });
});
