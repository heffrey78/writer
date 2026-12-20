import { describe, expect, it } from "vitest";
import { listRows, listValue, moved, withDetail } from "../src/bible/list-items.ts";

describe("a list field's items as edited (#391)", () => {
  it("move a place up or down, and not past either end", () => {
    expect(moved(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moved(["a", "b", "c"], 0, -1)).toBeUndefined();
    expect(moved(["a", "b", "c"], 2, 1)).toBeUndefined();
  });

  it("carry a detail as `{ id, … }`, and go back to a plain ID when it's taken off", () => {
    const leader = withDetail("npc_v0ss01", "role", "leader");
    expect(leader).toEqual({ id: "npc_v0ss01", role: "leader" });
    const since = withDetail(leader, "since", "1490-03-12");
    expect(Object.keys(since as object)).toEqual(["id", "role", "since"]);
    expect(withDetail(withDetail(since, "role", ""), "since", undefined)).toBe("npc_v0ss01");
    // A number names no entry: nothing to carry.
    expect(withDetail(3, "role", "leader")).toBe(3);
  });

  it("are saved in their order, two of the same text kept as two, and none as nothing", () => {
    const rows = listRows(["Red Ada", "Red Ada", 3]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(3);
    expect(listValue(rows)).toEqual(["Red Ada", "Red Ada", 3]);
    expect(listValue([])).toBeUndefined();
  });
});
