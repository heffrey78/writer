import { fileURLToPath } from "node:url";
import { loadBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { describe, expect, it } from "vitest";
import { linkRowsOf } from "../src/bible/link-rows.ts";
import { toggled } from "../src/graph/filters-dialog.tsx";
import { mostLinked } from "../src/graph/looked-at.ts";

const book = (path: string) => loadBook(nodeSource(fileURLToPath(new URL(`../../../${path}/`, import.meta.url))));

describe("an entry's links on the Relationships page (#542)", async () => {
  const [now, before] = [await book("examples/sample-novel"), await book("packages/core/test/fixtures/format-3/sample-novel")];
  const said = (b: typeof now, name: string, at: string) => {
    const id = b.entities.find((e) => e.name === name)!.id;
    return linkRowsOf(b, id, at, true).map((r) => [r.label, r.links.map((l) => b.entities.find((e) => e.id === l.other)!.name)]);
  };

  it("are the same whether the book keeps them in its entries or in relationships.yaml", () => {
    const people = (rows: ReturnType<typeof said>) => rows.filter(([label]) => ["Allied with", "Sibling of", "Mentee of", "Rivals with"].includes(label as string)).sort();
    expect(people(said(now, "Ada Varn", "sc_5tat1n"))).toEqual([["Allied with", ["Ben Varn"]], ["Mentee of", ["Tomas Hale"]], ["Sibling of", ["Ben Varn"]]]);
    expect(people(said(before, "Ada Varn", "sc_5tat1n"))).toEqual(people(said(now, "Ada Varn", "sc_5tat1n")));
  });

  it("begin with the entry that has the most", () => {
    expect(now.entities.find((e) => e.id === mostLinked(now))!.name).toBe("Ada Varn");
  });
});

describe("a filter's values in the address", () => {
  it("are left out at the default, and none is said", () => {
    expect(toggled(["a", "b"], ["a", "b"], "b", ["a", "b"])).toBe("a");
    expect(toggled(["a", "b"], ["a"], "b", ["a", "b"])).toBeUndefined();
    expect(toggled(["a", "b"], ["a"], "a", ["a", "b"])).toBe("none");
  });
});
