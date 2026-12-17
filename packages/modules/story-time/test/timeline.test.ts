import { fileURLToPath } from "node:url";
import { loadBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { describe, expect, it } from "vitest";
import { filteredTimeline, itemTitle, jump, lanesOf, laneType, timeline, timelineMermaid, timelineSvg, when } from "../src/core/index.ts";

const novel = await loadBook(nodeSource(fileURLToPath(new URL("../../../../examples/sample-novel/", import.meta.url))));
const H = 3_600_000;

describe("the timeline", () => {
  it("marks The Flood as a flashback: first in story time, sixth in the book", () => {
    const t = timeline(novel, "carrier");
    expect([...t.flashbacks]).toEqual(["sc_f100d0"]);
    expect(t.storyRank.get("sc_f100d0")).toBe(1);
    expect(novel.pieces.findIndex((s) => s.id === "sc_f100d0")).toBe(5);
  });

  it("puts items in lanes by their carrier, the point of view (events off page), plotline or location", () => {
    expect(timeline(novel, "carrier").lanes.map((l) => l.name)).toEqual(["Ben Varn", "Ada Varn", "Off page"]);
    const byPlace = timeline(novel, "location");
    expect(byPlace.lanes[0]!.name).toBe("The Varn Bridge");
    const flood = byPlace.items.find((i) => itemTitle(i) === "The flood of '09")!;
    expect(lanesOf(novel, flood, "location")).toEqual(["loc_br1dg3"]);
    expect(lanesOf(novel, flood, "carrier")).toEqual(["(off page)"]);
  });

  it("says how far apart things are, and when they happen", () => {
    const at = (start: number) => ({ start, end: start, dated: true });
    expect(jump(at(0), at(0))).toBe("same time");
    expect(jump(at(0), at(3 * H))).toBe("3 hours later");
    expect(jump(at(0), at(96 * H))).toBe("4 days later");
    expect(jump(at(0), at(14 * 365.25 * 24 * H))).toBe("14 years later");
    expect(jump(at(0), { start: 5, end: 5, dated: false })).toBe("");
    const t = timeline(novel, "carrier");
    expect(when(t.items.find((i) => itemTitle(i) === "The Betrayal")!)).toBe("Day 3, 18:30 (3 Mar 2024)");
    expect(when(t.items.find((i) => itemTitle(i) === "The Flood")!)).toBe("2 Nov 2009, 23:00");
  });
});

describe("the timeline filtered by its lanes' fields (#365)", () => {
  it("keeps only the lanes of entries whose field holds the value, and the items in them", () => {
    expect(laneType(novel, "carrier")).toBe("character");
    expect(laneType(novel, "location")).toBe("location");
    expect(laneType(novel, "nonsense")).toBeUndefined();
    const all = timeline(novel, "carrier");
    const ben = filteredTimeline(novel, all, "carrier", [{ key: "occupation", value: "Toll keeper" }]);
    expect(ben.lanes.map((l) => l.name)).toEqual(["Ben Varn"]);
    expect(ben.items.length).toBeGreaterThan(0);
    expect(ben.items.every((i) => lanesOf(novel, i, "carrier").includes("char_b3n0vs"))).toBe(true);
    // In story time as before, ranked afresh.
    expect(ben.items).toEqual(all.items.filter((i) => ben.items.includes(i)));
    expect([...ben.storyRank.values()]).toEqual(ben.items.map((_, k) => k));
    expect(filteredTimeline(novel, all, "carrier", [])).toBe(all);
    expect(filteredTimeline(novel, all, "carrier", [{ key: "occupation", value: "nobody's" }]).items).toEqual([]);

    expect(timelineSvg(novel, "carrier", [{ key: "occupation", value: "Toll keeper" }])).toContain("(Occupation: Toll keeper)");
    expect(timelineMermaid(novel, "carrier", [{ key: "occupation", value: "Toll keeper" }])).toMatch(/^timeline\n {2}title .* \(Occupation: Toll keeper\)\n/);
    // Unfiltered, the book's own diagram and Mermaid, byte for byte.
    expect(timelineSvg(novel, "carrier", [])).toBe(timelineSvg(novel));
    expect(timelineMermaid(novel, "location", [])).toBe(timelineMermaid(novel));
  });
});
