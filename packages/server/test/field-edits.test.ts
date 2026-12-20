import { editFrontMatter, readFrontMatter } from "@writer/core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fieldEdits } from "../src/bible.ts";

const apply = (text: string, after: Record<string, unknown>) => editFrontMatter(text, fieldEdits((readFrontMatter(text)!["fields"] ?? {}) as Record<string, unknown>, after));

describe("a list in an entry's fields, saved (#392)", () => {
  const text = "---\nid: fac_a00001\nfields:\n  members: # all of them\n    # the boss\n    - id: npc_one001\n      role: leader # for now\n    - npc_two001 # quiet\n  goal: x\n---\nNotes.\n";

  it("keeps the comments and layout of the items that stay", () => {
    expect(apply(text, { members: [{ id: "npc_one001", role: "leader" }, "npc_two001", "npc_tre001"], goal: "x" })).toBe(text.replace("# quiet\n", "# quiet\n    - npc_tre001\n"));
    expect(apply(text, { members: [{ id: "npc_one001", role: "spy" }, "npc_two001"], goal: "x" })).toBe(text.replace("leader #", "spy #"));
    expect(apply(text, { members: [{ id: "npc_one001", role: "leader" }], goal: "x" })).toBe(text.replace("    - npc_two001 # quiet\n", ""));
    expect(apply(text, { members: [{ id: "npc_one001", role: "leader" }, { id: "npc_two001", role: "spy" }], goal: "x" })).toContain("role: leader # for now\n    - id: npc_two001\n      role: spy\n");
  });

  it("is what was asked for, whatever was added, taken out, moved or given details", () => {
    const item = fc.oneof(
      fc.constantFrom("npc_aaaaaa", "npc_bbbbbb", "npc_cccccc", "Red Ada", "#1: the Widow", "-"),
      fc.integer({ min: 0, max: 5 }),
      fc.record({ id: fc.constantFrom("npc_aaaaaa", "npc_bbbbbb", "npc_dddddd"), role: fc.constantFrom("leader", "spy: double"), since: fc.constantFrom("1490-03-12", "22:00") }, { requiredKeys: ["id"] }),
    );
    const list = fc.array(item, { maxLength: 5 });
    fc.assert(
      fc.property(list, list, fc.boolean(), (before, after, flow) => {
        const start = editFrontMatter(flow ? "---\nid: x\nfields:\n  list: [a]\n  goal: y\n---\n" : "---\nid: x\nfields:\n  goal: y\n---\n", [{ path: ["fields", "list"], value: before }]);
        const fields = { ...(readFrontMatter(start)!["fields"] as object), list: after };
        expect(readFrontMatter(apply(start, fields))!["fields"]).toEqual(fields);
      }),
      { numRuns: 1000 },
    );
  });
});
