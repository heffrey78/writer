import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { linksAt, loadBook, memorySource, relationshipsMove, validateBook, type Book, type LinksAt } from "../src/index.ts";

/*
 * #442: the move folds what says the same thing twice into the kind's default field: a campaign's
 * Member of and an NPC's faction into Factions, a faction's leader into her own Factions as its leader.
 * Where the field and the relationships disagree at some piece, the writer chooses; the move never does.
 */

const sample = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
function filesOf(dir: string, at = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(dir, at))) {
    if (name === ".git") continue;
    const path = at ? `${at}/${name}` : name;
    if (statSync(join(dir, path)).isDirectory()) Object.assign(out, filesOf(dir, path));
    else if (/\.(md|ya?ml)$/.test(name)) out[path] = readFileSync(join(dir, path), "utf8");
  }
  return out;
}
const applied = (files: Record<string, string>, writes: readonly { path: string; content: string | null }[]) => {
  const out = { ...files };
  for (const w of writes) if (w.content === null) delete out[w.path];
  else out[w.path] = w.content;
  return out;
};

/** Who's in which faction at every piece, and at the start and end, as `npc > faction`, whatever says so. */
async function membership(book: Book, folded: boolean): Promise<Record<string, string[]>> {
  const ats: [string, LinksAt][] = [["start", { start: true }], ...book.pieces.map((p): [string, LinksAt] => [p.id, p.id]), ["end", { end: true }]];
  const { fieldsAt } = await import("../src/entry-fields.ts");
  return Object.fromEntries(
    ats.map(([name, at]) => {
      const pairs = new Set<string>();
      for (const l of linksAt(book, at)) if (folded ? l.kind === "npc.factions" || l.kind === "pc.factions" : l.kind === "member-of") pairs.add(`${l.from} > ${l.to}`);
      if (!folded)
        for (const e of book.entities) {
          const f = typeof at === "string" ? fieldsAt(book, e, at).fields : "start" in at ? e.fields : fieldsAt(book, e).fields;
          if (e.type === "npc" && typeof f["faction"] === "string") pairs.add(`${e.id} > ${f["faction"]}`);
          if (e.type === "faction" && typeof f["leader"] === "string") pairs.add(`${f["leader"]} > ${e.id}`);
        }
      return [name, [...pairs].sort()];
    }),
  );
}

const MARTA = "codex/npcs/marta.md";
const VOSS = "codex/npcs/voss.md";
const WATCH = "codex/factions/watch.md";

/** The sample, its NPCs' faction fields saying what Member of says. */
function agreeing(): Record<string, string> {
  const files = filesOf(sample);
  files[MARTA] = files[MARTA]!.replace("name: Marta Hollin\n", "name: Marta Hollin\nfields:\n  faction: fac_watch0\nchanges:\n  - field: faction\n    value: fac_t1de00\n    since: scn_tw0002\n");
  files[VOSS] = files[VOSS]!.replace("name: Voss\n", "name: Voss\nfields:\n  faction: fac_t1de00\n");
  return files;
}

describe("the fold (#442)", () => {
  it("folds Marta's and Voss's factions, field and Member of alike, with no disagreement", async () => {
    const files = agreeing();
    const before = await loadBook(memorySource(files));
    const moved = await relationshipsMove(memorySource(files));
    if (!moved.moved) throw new Error(JSON.stringify(moved));
    expect(moved.disagreements).toEqual([]);
    const after = applied(files, moved.writes);
    expect(after[MARTA]).toBe("---\nid: npc_ma7ra1\nname: Marta Hollin\nfields:\n  factions:\n    - id: fac_watch0\n      until: scn_tw0002\n    - id: fac_t1de00\n      since: scn_tw0002\n" + filesOf(sample)[MARTA]!.slice(filesOf(sample)[MARTA]!.indexOf("aliases:")));
    expect(after[VOSS]).toContain("fields:\n  factions:\n    - fac_t1de00\n");
    const book = await loadBook(memorySource(after));
    expect(await membership(book, true)).toEqual(await membership(before, false));
    expect(validateBook(book).filter((d) => d.severity === "error")).toEqual([]);
    // The NPC's faction is gone from its declaration; Factions is the kind's default.
    expect(book.entityTypes.find((t) => t.key === "npc")!.fields!.map((f) => f.key)).toEqual(["status", "factions", "disposition", "location", "voice", "allied"]);
    // Serves and Rival of, which nothing folds into, aren't added: the book didn't have them.
  });

  it("adds no default field nothing folds into", async () => {
    const moved = await relationshipsMove(memorySource(agreeing()));
    if (!moved.moved) throw new Error(JSON.stringify(moved));
    const book = await loadBook(memorySource(applied(agreeing(), moved.writes)));
    for (const t of book.entityTypes) expect(t.fields?.map((f) => f.key) ?? [], t.key).not.toContain("serves");
  });

  it("gives a faction's leader who isn't a member a Factions item, role leader, and takes the leader from the faction's file, byte for byte", async () => {
    const files = agreeing();
    files[WATCH] = files[WATCH]!.replace("name: The Watch\n", "name: The Watch\nfields:\n  leader: npc_v0ss01 # since the flood\n");
    const before = await loadBook(memorySource(files));
    const moved = await relationshipsMove(memorySource(files));
    if (!moved.moved) throw new Error(JSON.stringify(moved));
    const after = applied(files, moved.writes);
    expect(after[VOSS]).toContain("fields:\n  factions:\n    - fac_t1de00\n    - id: fac_watch0\n      role: leader\n");
    expect(after[WATCH]).toBe(filesOf(sample)[WATCH]!.replace("name: The Watch\n", "name: The Watch\n"));
    expect(await membership(await loadBook(memorySource(after)), true)).toEqual(await membership(before, false));
  });

  it("lists where Marta's field and her Member of disagree, writes nothing until each is chosen, then writes what was chosen", async () => {
    const files = filesOf(sample);
    // Her field says the Tide Choir throughout; Member of says the Watch until Session 2.
    files[MARTA] = files[MARTA]!.replace("name: Marta Hollin\n", "name: Marta Hollin\nfields:\n  faction: fac_t1de00\n");
    const waiting = await relationshipsMove(memorySource(files));
    expect(waiting).toEqual({
      moved: false,
      disagreements: [{ entry: "npc_ma7ra1", field: "factions", until: "scn_tw0002", fieldSays: ["fac_t1de00"], linksSay: ["fac_watch0"], choice: "npc_ma7ra1.factions@start" }],
    });
    const field = await relationshipsMove(memorySource(files), { choices: { "npc_ma7ra1.factions@start": "field" } });
    const links = await relationshipsMove(memorySource(files), { choices: { "npc_ma7ra1.factions@start": "links" } });
    if (!field.moved || !links.moved) throw new Error("not moved");
    expect(applied(files, field.writes)[MARTA]).toContain("  factions:\n    - fac_t1de00\n");
    expect(applied(files, links.writes)[MARTA]).toContain("  factions:\n    - id: fac_watch0\n      until: scn_tw0002\n    - id: fac_t1de00\n      since: scn_tw0002\n");
  });

  it("on generated campaigns whose fields and Member of agree: no disagreement, and the same members at every piece", async () => {
    const base = await loadBook(memorySource(filesOf(sample)));
    const pieces = base.pieces.map((p) => p.id);
    const npcs = base.entities.filter((e) => e.type === "npc");
    const factions = base.entities.filter((e) => e.type === "faction").map((e) => e.id);
    // Each NPC's faction at the start and at each piece (or none): the field with its changes, and Member of in runs.
    const plan = fc.array(fc.array(fc.option(fc.constantFrom(...factions), { nil: undefined }), { minLength: pieces.length + 1, maxLength: pieces.length + 1 }), { minLength: npcs.length, maxLength: npcs.length });
    await fc.assert(
      fc.asyncProperty(plan, fc.boolean(), async (timelines, written) => {
        const files = filesOf(sample);
        const rels: string[] = [];
        timelines.forEach((at, i) => {
          const npc = npcs[i]!;
          const lines = [`fields:`, ...(at[0] ? [`  faction: ${at[0]}`] : [])];
          const changes = at.slice(1).flatMap((v, s) => (v !== at[s] ? [`  - field: faction`, `    value: ${v ?? "null"}`, `    since: ${pieces[s]}`] : []));
          files[npc.file] = files[npc.file]!.replace(`name: ${npc.name}\n`, `name: ${npc.name}\n${lines.join("\n")}${lines.length > 1 ? "" : " {}"}\n${changes.length ? `changes:\n${changes.join("\n")}\n` : ""}`);
          // Member of over the same runs, or (half the time) not written, so the field alone says it.
          if (!written) return;
          let s = 0;
          while (s < at.length) {
            let e = s;
            while (e + 1 < at.length && at[e + 1] === at[s]) e++;
            if (at[s]) rels.push(`  - {id: rel_${String(rels.length).padStart(6, "0")}, from: ${npc.id}, to: ${at[s]}, type: member-of${s ? `, since: ${pieces[s - 1]}` : ""}${e + 1 < at.length ? `, until: ${pieces[e]}` : ""}}`);
            s = e + 1;
          }
        });
        files["codex/relationships.yaml"] = rels.length ? `relationships:\n${rels.join("\n")}\n` : "relationships: []\n";
        const before = await loadBook(memorySource(files));
        const moved = await relationshipsMove(memorySource(files));
        if (!moved.moved) throw new Error(JSON.stringify(moved));
        expect(moved.disagreements).toEqual([]);
        const after = await loadBook(memorySource(applied(files, moved.writes)));
        expect(await membership(after, true)).toEqual(await membership(before, false));
        expect(validateBook(after).filter((d) => d.severity === "error")).toEqual([]);
      }),
      { numRuns: Number(process.env.RUNS ?? 40) },
    );
  });
});
