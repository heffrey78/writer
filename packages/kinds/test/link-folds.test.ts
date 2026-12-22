import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fieldsAt, loadBook, memorySource, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { campaign, journal, nonfiction, novel } from "../src/index.ts";

/** A kind's default link fields (#442's fold table) are its template's, as a new book reads them. */
describe("each kind's default link fields", () => {
  for (const kind of [campaign, journal, novel, nonfiction]) {
    it(`${kind.key}: as its template declares them`, async () => {
      const book = await loadBook(nodeSource(fileURLToPath(new URL(`../../../templates/${kind.key}`, import.meta.url))));
      for (const [type, fields] of Object.entries(kind.linkFolds!.fields)) {
        const declared = book.entityTypes.find((t) => t.key === type)!.fields ?? [];
        for (const f of fields) expect(declared.find((d) => d.key === f.key), `${type}.${f.key}`).toEqual(f);
      }
      // Each fold names a default field.
      for (const f of kind.linkFolds!.folds) expect(Object.values(kind.linkFolds!.fields).some((list) => list.some((d) => d.key === f.into)), f.into).toBe(true);
    });
  }
});

/*
 * Option A (#440): the fold table is only what the move folds into. A book not moved reads its fields
 * as it always did, from its kind's types: a campaign's NPC still has her faction, and her changes.
 */
describe("a campaign not moved", () => {
  const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
  const filesOf = (dir: string, at = ""): Record<string, string> =>
    Object.assign(
      {},
      ...readdirSync(join(dir, at)).map((name) => {
        const path = at ? `${at}/${name}` : name;
        return statSync(join(dir, path)).isDirectory() ? filesOf(dir, path) : /\.(md|ya?ml)$/.test(name) ? { [path]: readFileSync(join(dir, path), "utf8") } : {};
      }),
    );

  it("reads an NPC's faction, with its changes, from the kind's fields, at format 3 and with nothing unknown", async () => {
    const files = filesOf(sample);
    // The sample declares no NPC fields of its own: an NPC's are the kind's.
    expect(files["book.yaml"]).not.toMatch(/^ {2}npc:/m);
    expect(files["book.yaml"]).not.toMatch(/^schema_version: 4/m);
    files["codex/npcs/marta.md"] = files["codex/npcs/marta.md"]!.replace("name: Marta Hollin\n", "name: Marta Hollin\nfields:\n  faction: fac_watch0\nchanges:\n  - field: faction\n    value: fac_t1de00\n    since: scn_tw0002\n");
    files["codex/factions/watch.md"] = files["codex/factions/watch.md"]!.replace("name: The Watch\n", "name: The Watch\nfields:\n  leader: npc_ma7ra1\n");
    const book = await loadBook(memorySource(files));
    const npc = book.entityTypes.find((t) => t.key === "npc")!;
    expect(npc.fields!.map((f) => f.key)).toEqual(campaign.entityTypes.find((t) => t.key === "npc")!.fields!.map((f) => f.key));
    expect(npc.fields!.find((f) => f.key === "faction")).toMatchObject({ holds: "entry", type: "faction", changes: true });
    expect(npc.fields!.some((f) => f.key === "factions")).toBe(false);
    expect(book.entityTypes.find((t) => t.key === "faction")!.fields!.some((f) => f.key === "leader")).toBe(true);
    const marta = book.entities.find((e) => e.id === "npc_ma7ra1")!;
    expect(marta.fields["faction"]).toBe("fac_watch0");
    expect(fieldsAt(book, marta, "scn_tw0002").fields["faction"]).toBe("fac_t1de00");
    const found = validateBook(book);
    expect(found.filter((d) => d.code === "W_UNKNOWN_KEY")).toEqual([]);
    expect(found.filter((d) => d.severity === "error" || d.severity === "warning")).toEqual([]);
  });
});
