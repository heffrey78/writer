import { describe, expect, it } from "vitest";
import { rebased, relinked } from "../src/bible/reverse-links.ts";

const ADA = "npc_ada001", BEN = "npc_ben001", CAT = "npc_cat001";
const entries = { holds: "entries" } as const, entry = { holds: "entry" } as const;

describe("a link edited from its other end (#392)", () => {
  it("is added last, with its details, and taken off, leaving no empty field", () => {
    expect(relinked(undefined, entries, ADA, undefined, "fac_a")).toEqual([ADA]);
    expect(relinked([BEN], entries, ADA, undefined, { id: "fac_a", role: "spy" })).toEqual([BEN, { id: ADA, role: "spy" }]);
    expect(relinked([BEN, { id: ADA, role: "spy" }], entries, ADA, { id: "fac_a", role: "spy" }, undefined)).toEqual([BEN]);
    expect(relinked([ADA], entries, ADA, "fac_a", undefined)).toBeUndefined();
  });

  it("changes only the details changed here, on the list as it is now", () => {
    // Meanwhile Ben was put first, and Ada given a since.
    const now = [BEN, { id: ADA, role: "spy", since: "1490" }];
    expect(relinked(now, entries, ADA, { id: "fac_a", role: "spy" }, { id: "fac_a", role: "leader" })).toEqual([BEN, { id: ADA, role: "leader", since: "1490" }]);
    expect(relinked(now, entries, ADA, { id: "fac_a", role: "spy" }, "fac_a")).toEqual([BEN, { id: ADA, since: "1490" }]);
    // Added there too: still once.
    expect(relinked([ADA], entries, ADA, undefined, { id: "fac_a", role: "spy" })).toEqual([{ id: ADA, role: "spy" }]);
  });

  it("of a field holding one entry takes its place, and is taken off only where it's still the one", () => {
    expect(relinked(BEN, entry, ADA, undefined, "npc_x")).toBe(ADA);
    expect(relinked(ADA, entry, ADA, "npc_x", undefined)).toBeUndefined();
    expect(relinked(CAT, entry, ADA, "npc_x", undefined)).toBe(CAT);
  });

  it("shown again after a file changed, is as it is now with what was changed here on top", () => {
    const was = ["fac_a", { id: "fac_b", role: "spy" }];
    const mine = [{ id: "fac_b", role: "leader" }, "fac_c"];
    const theirs = ["fac_a", { id: "fac_b", role: "spy", since: "1490" }, "fac_d"];
    expect(rebased(was, mine, theirs)).toEqual([{ id: "fac_b", role: "leader", since: "1490" }, "fac_d", "fac_c"]);
  });
});
