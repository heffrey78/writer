import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fieldsAt, linksAt, loadBook, memorySource, relationshipsMove, validateBook, type Book } from "@writer/core";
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
  const sample = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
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

/*
 * #442: a book's own kind of relationship called what a default field is called says the same thing:
 * the sample novel's Allied with (allies) and the novel's default Allied with (ally). The move folds
 * them into one, under the book's own key unless the writer picks the default's, or keeps them apart
 * when asked to; it adds no default nothing folds into.
 */
describe("a novel's own kind of relationship called what a default is", () => {
  const sample = fileURLToPath(new URL("../../core/test/fixtures/format-3/sample-novel", import.meta.url));
  const filesOf = (dir: string, at = ""): Record<string, string> =>
    Object.assign(
      {},
      ...readdirSync(join(dir, at)).map((name) => {
        const path = at ? `${at}/${name}` : name;
        return statSync(join(dir, path)).isDirectory() ? filesOf(dir, path) : /\.(md|ya?ml)$/.test(name) ? { [path]: readFileSync(join(dir, path), "utf8") } : {};
      }),
    );
  const applied = (files: Record<string, string>, writes: readonly { path: string; content: string | null }[]) => {
    const out = { ...files };
    for (const w of writes) if (w.content === null) delete out[w.path];
    else out[w.path] = w.content;
    return out;
  };
  const pairs = (book: Book) => [...new Set(linksAt(book, { end: true }).map((l) => [l.from, l.to].sort().join(" ~ ")))].sort();
  const labelled = (book: Book, label: string) => book.entityTypes.flatMap((t) => (t.fields ?? []).filter((f) => (f.label ?? f.key) === label).map((f) => `${t.key}.${f.key}`));

  for (const [fold, keys] of [
    [undefined, ["character.allies"]],
    ["own", ["character.allies"]],
    ["default", ["character.ally"]],
  ] as const)
    it(`folds Allied with into one field${fold ? ` (${fold})` : ", the book's key when unchosen"}, and adds no other default`, async () => {
      const files = filesOf(sample);
      const before = await loadBook(memorySource(files));
      const moved = await relationshipsMove(memorySource(files), fold ? { labels: { allies: fold } } : {});
      if (!moved.moved) throw new Error(JSON.stringify(moved));
      expect(moved.sameLabel).toEqual([{ relationship: "allies", label: "Allied with", own: "allies", default: "ally", fold: fold ?? "own" }]);
      const book = await loadBook(memorySource(applied(files, moved.writes)));
      expect(labelled(book, "Allied with")).toEqual(keys);
      // The book had none of the kind's other defaults, and nothing folds into them.
      const keys_ = book.entityTypes.flatMap((t) => (t.fields ?? []).map((f) => f.key));
      for (const key of ["family", "partner", "friend", "rival", "parent", "loves", "explores", ...(fold === "default" ? [] : ["ally"])]) expect(keys_, key).not.toContain(key);
      expect(pairs(book)).toEqual(pairs(before));
      expect(validateBook(book).filter((d) => d.severity === "error")).toEqual([]);
    });

  it("keeps them apart when the writer says to, two kinds of the same name", async () => {
    const files = filesOf(sample);
    const moved = await relationshipsMove(memorySource(files), { labels: { allies: "apart" } });
    if (!moved.moved) throw new Error(JSON.stringify(moved));
    expect(moved.sameLabel[0]!.fold).toBe("apart");
    const book = await loadBook(memorySource(applied(files, moved.writes)));
    expect(labelled(book, "Allied with")).toEqual(["character.allies"]);
  });
});
