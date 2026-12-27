import fc from "fast-check";
import { fileURLToPath } from "node:url";
import { nodeSource } from "@writer/core/node";
import { describe, expect, it } from "vitest";
import { directlyWithin, facetValues, fieldFiltersText, filterEntries, filterValueText, idsWithin, linkWhere, loadBook, memorySource, nestingCycles, nestingField, nestingPath, nestingProblem, nestingTree, passagesOf, passagesOfAny, validate, writtenField, type Book } from "../src/index.ts";
import "./kinds.ts";

/* D30 (#406, #463): entries within entries, by a type's field that says it nests. */

const WITHIN = "{ key: within, holds: entry, type: location, reverse: Contains, nests: true }";
const place = (id: string, name: string, within?: string) => ({ [`codex/locations/${id.slice(4)}.md`]: `---\nid: ${id}\nname: ${name}\n${within ? `fields:\n  within: ${within}\n` : ""}---\n` });
const files = (fields: string, ...places: Record<string, string>[]): Record<string, string> => ({
  "book.yaml": `schema_version: 3\nkind: campaign\nid: cmp_te5t01\ntitle: Test\nauthor: ""\nentity_fields:\n  location:\n${fields.split("\n").map((f) => `    - ${f}\n`).join("")}`,
  ...Object.assign({}, ...places),
});
const COAST = "loc_c0a5t0", TOWN = "loc_t0wn00", TOWER = "loc_t0wer0", ROOM = "loc_r00m00";
const world = files(WITHIN, place(COAST, "The Coast"), place(TOWN, "Saltmere", COAST), place(TOWER, "The Belfry", TOWN), place(ROOM, "The Bell Room", TOWER));
const load = (f: Record<string, string>) => loadBook(memorySource(f));
const problems = async (f: Record<string, string>) => (await validate(memorySource(f))).diagnostics.filter((d) => ["E_NESTING_CYCLE", "E_SCHEMA", "W_UNKNOWN_KEY"].includes(d.code));

describe("a field that nests", () => {
  it("is read, and written back as read", async () => {
    const f = nestingField(await load(world), "location")!;
    expect(f).toEqual({ key: "within", holds: "entry", type: "location", reverse: "Contains", nests: true });
    expect(writtenField(f)).toEqual({ key: "within", holds: "entry", type: "location", reverse: "Contains", nests: true });
    expect(await problems(world)).toEqual([]);
  });

  it.each([
    ["several entries", "{ key: within, holds: entries, type: location, nests: true }"],
    ["another type", "{ key: within, holds: entry, type: npc, nests: true }"],
    ["any type", "{ key: within, holds: entry, nests: true }"],
    ["a value that changes", "{ key: within, holds: entry, type: location, changes: true, nests: true }"],
    ["text", "{ key: within, holds: text, nests: true }"],
  ])("isn't read, and says so, on one that holds %s", async (_, field) => {
    const f = files(field, place(TOWN, "Saltmere"));
    expect(nestingField(await load(f), "location")).toBeUndefined();
    expect(await problems(f)).toMatchObject([{ code: "E_SCHEMA", pointer: "/entity_fields/location/0/nests" }]);
  });

  it("is one to a type: the first is read, the second reported", async () => {
    const f = files(`${WITHIN}\n{ key: under, holds: entry, type: location, nests: true }`);
    expect(nestingField(await load(f), "location")!.key).toBe("within");
    const [d, ...more] = await problems(f);
    expect(more).toEqual([]);
    expect(d).toMatchObject({ code: "E_SCHEMA", pointer: "/entity_fields/location/1/nests" });
    expect(d!.message).toContain("has “within” for that already");
  });

  it("nests one of the book's own types too", async () => {
    const own = { "book.yaml": `schema_version: 3\nkind: campaign\nid: cmp_te5t01\ntitle: Test\nauthor: ""\nentity_types:\n  - key: god\n    prefix: god\n    folder: gods\n    label: God\n    fields:\n      - { key: under, holds: entry, type: god, nests: true }\n` };
    expect(nestingField(await load(own), "god")!.key).toBe("under");
    expect(await problems(own)).toEqual([]);
  });
});

describe("what's within what", () => {
  it("is a path from the outermost, what's directly within, and everything within", async () => {
    const b = await load(world);
    expect(nestingPath(b, ROOM).map((e) => e.name)).toEqual(["The Coast", "Saltmere", "The Belfry", "The Bell Room"]);
    expect(nestingPath(b, COAST).map((e) => e.name)).toEqual(["The Coast"]);
    expect(directlyWithin(b, TOWN).map((e) => e.name)).toEqual(["The Belfry"]);
    expect([...idsWithin(b, TOWN)].sort()).toEqual([ROOM, TOWER].sort());
    expect(idsWithin(b, ROOM).size).toBe(0);
  });

  it("is nothing in a book whose type doesn't nest, whatever its entries' fields say", async () => {
    const b = await load(files("{ key: within, holds: entry, type: location }", place(TOWN, "Saltmere"), place(TOWER, "The Belfry", TOWN)));
    expect(nestingPath(b, TOWER)).toHaveLength(1);
    expect(directlyWithin(b, TOWN)).toEqual([]);
  });
});

describe("a cycle", () => {
  it("is one error, naming what's in it, whatever hangs off it", async () => {
    const f = { ...world, ...place(COAST, "The Coast", TOWER) };
    const found = await problems(f);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: "E_NESTING_CYCLE", severity: "error", pointer: "/fields/within" });
    expect(found[0]!.message).toMatch(/The Coast is within The Belfry/);
    expect(found[0]!.message).toMatch(/change “Within” in one of them/);
    expect(found[0]!.message).not.toContain("Bell Room");
    // Read all the same: each place once.
    const b = await load(f);
    expect(nestingPath(b, ROOM).map((e) => e.id).sort()).toEqual([COAST, TOWN, TOWER, ROOM].sort());
    expect([...idsWithin(b, TOWN)].sort()).toEqual([COAST, ROOM, TOWER].sort());
  });

  it("is an entry within itself too", async () => {
    expect((await problems({ ...world, ...place(COAST, "The Coast", COAST) }))[0]!.message).toBe("The Coast is within itself: change “Within” in one of them");
  });

  it("is refused before it's written, from either end, saying what to change", async () => {
    const b = await load(world);
    const why = "The Coast can't be within The Belfry: The Belfry is within The Coast (The Coast › Saltmere › The Belfry). Change The Belfry's “Within” first.";
    expect(nestingProblem(b, new Map([[COAST, TOWER]]))).toBe(why);
    expect(linkWhere(b, { kind: "location.within", from: COAST, to: TOWER })).toEqual({ problem: why });
    expect(nestingProblem(b, new Map([[COAST, COAST]]))).toBe("The Coast can't be within itself.");
    expect(linkWhere(b, { kind: "location.within", from: ROOM, to: COAST })).not.toHaveProperty("problem");
  });

  it("isn't one when the same change takes the other out", async () => {
    const b = await load(world);
    expect(nestingProblem(b, new Map([[COAST, TOWN], [TOWN, undefined]]))).toBeUndefined();
    // Nor does one already there stop a change that has no part in it.
    const broken = await load({ ...world, ...place(COAST, "The Coast", TOWN) });
    expect(nestingProblem(broken, new Map([[ROOM, TOWN]]))).toBeUndefined();
  });
});

describe("any shape of places", () => {
  const N = 12;
  const types = [{ key: "location", fields: [{ key: "within", holds: "entry", type: "location", nests: true }] }];
  const id = (i: number) => `loc_00000${"0123456789ab"[i]}`;
  const parents = fc.array(fc.option(fc.nat(N - 1), { nil: undefined }), { minLength: N, maxLength: N });
  const bookOf = (ps: (number | undefined)[]) =>
    ({ entityTypes: types, entities: ps.map((p, i) => ({ id: id(i), name: `P${i}`, type: "location", fields: p === undefined ? {} : { within: id(p) } })) }) as unknown as Book;
  /** Everything reached going up from `i`, by the plainest walk there is. */
  const above = (ps: (number | undefined)[], i: number) => {
    const out: number[] = [];
    for (let at = ps[i], n = 0; at !== undefined && n < N; at = ps[at], n++) out.push(at);
    return new Set(out);
  };

  it("reads the same as going up one at a time, and always ends", () => {
    fc.assert(
      fc.property(parents, (ps) => {
        const b = bookOf(ps);
        for (let i = 0; i < N; i++) {
          expect([...idsWithin(b, id(i))].sort()).toEqual(ps.flatMap((_, j) => (j !== i && above(ps, j).has(i) ? [id(j)] : [])).sort());
          const path = nestingPath(b, id(i)).map((e) => e.id);
          expect(path.at(-1)).toBe(id(i));
          expect(new Set(path)).toEqual(new Set([id(i), ...[...above(ps, i)].map(id)]));
        }
        // An entry is in a cycle exactly when it's above itself, and in one cycle only.
        expect(nestingCycles(b).flat().map((e) => e.id).sort()).toEqual(ps.flatMap((_, i) => (above(ps, i).has(i) ? [id(i)] : [])).sort());
      }),
      { numRuns: 500 },
    );
  });

  it("refuses a change exactly when it would make a cycle through what's changed", () => {
    fc.assert(
      fc.property(parents, fc.nat(N - 1), fc.nat(N - 1), (ps, child, to) => {
        const after = ps.map((p, i) => (i === child ? to : p));
        expect(nestingProblem(bookOf(ps), new Map([[id(child), id(to)]])) !== undefined).toBe(above(after, child).has(child));
      }),
      { numRuns: 500 },
    );
  });
});

describe("a filter on a place (#464)", () => {
  const FIELDS = `${WITHIN}\n  npc:\n    - { key: location, holds: entry, type: location, reverse: Here }\n  faction:\n    - { key: part_of, holds: entry, type: faction, reverse: Includes, nests: true }`.replace("\n  npc:\n    - ", "\n@npc ").replace("\n  faction:\n    - ", "\n@faction ");
  const yaml = (fields: string) => files("@")["book.yaml"]!.replace("    - @\n", fields.split("\n").map((f) => (f.startsWith("@") ? `  ${f.slice(1, f.indexOf(" "))}:\n    - ${f.slice(f.indexOf(" ") + 1)}\n` : `    - ${f}\n`)).join(""));
  const npc = (id: string, name: string, at: string) => ({ [`codex/npcs/${id.slice(4)}.md`]: `---\nid: ${id}\nname: ${name}\nfields:\n  location: ${at}\n---\n` });
  const HARBOUR = "loc_harb00";
  const book = () => load({ ...world, "book.yaml": yaml(FIELDS), ...place(HARBOUR, "The Harbour", COAST), ...npc("npc_a00000", "Ringer", ROOM), ...npc("npc_b00000", "Mayor", TOWN), ...npc("npc_c00000", "Pilot", HARBOUR) });
  const found = (b: Book, type: string, filter: { key: string; value: string; from?: string }) => filterEntries(b, b.entities.filter((e) => e.type === type), { fields: [filter] }, new Map()).map((e) => e.name).sort();

  it("finds what's linked to anything within it, at any depth, and says so", async () => {
    const b = await book();
    expect(found(b, "npc", { key: "location", value: TOWN })).toEqual(["Mayor", "Ringer"]);
    expect(found(b, "npc", { key: "location", value: COAST })).toEqual(["Mayor", "Pilot", "Ringer"]);
    expect(found(b, "npc", { key: "location", value: ROOM })).toEqual(["Ringer"]);
    expect(filterValueText(b, { key: "location", value: TOWN })).toBe("Saltmere and within");
    expect(filterValueText(b, { key: "location", value: ROOM })).toBe("The Bell Room");
    expect(fieldFiltersText(b, "npc", [{ key: "location", value: TOWN }])).toBe("Location: Saltmere and within");
  });

  it("finds the places within it, at any depth", async () => {
    expect(found(await book(), "location", { key: "within", value: COAST })).toEqual(["Saltmere", "The Belfry", "The Bell Room", "The Harbour"]);
  });

  it("by what it contains is the place it's directly in, as its page says", async () => {
    const b = await book();
    expect(found(b, "location", { key: "within", from: "location", value: TOWER })).toEqual(["Saltmere"]);
    expect(filterValueText(b, { key: "within", from: "location", value: TOWER })).toBe("The Belfry");
    expect(facetValues(b, b.entities.filter((e) => e.type === "location"), { key: "within", from: "location" })).not.toContain(COAST);
  });

  it("offers a place where only what's within it is named", async () => {
    const b = await book();
    const ringer = b.entities.filter((e) => e.name === "Ringer");
    expect(facetValues(b, ringer, { key: "location" }).map((v) => filterValueText(b, { key: "location", value: v }))).toEqual(["Saltmere and within", "The Belfry and within", "The Bell Room", "The Coast and within"]);
  });

  it("reads as it did in a book where nothing nests", async () => {
    const b = await load({ ...world, "book.yaml": yaml(FIELDS.replaceAll(", nests: true", "")), ...npc("npc_a00000", "Ringer", ROOM), ...npc("npc_b00000", "Mayor", TOWN) });
    expect(found(b, "npc", { key: "location", value: TOWN })).toEqual(["Mayor"]);
    expect(filterValueText(b, { key: "location", value: TOWN })).toBe("Saltmere");
    expect(facetValues(b, b.entities.filter((e) => e.type === "npc"), { key: "location" })).toEqual([TOWN, ROOM].sort((x) => (x === TOWN ? -1 : 1)));
  });

  it("by a faction counts the factions that are part of it, and by who's in one", async () => {
    const b = await load({
      "book.yaml": yaml(`{ key: kind_of_place, holds: text }\n@faction { key: part_of, holds: entry, type: faction, reverse: Includes, nests: true }\n@npc { key: factions, holds: entries, type: faction, reverse: Members }`),
      "codex/factions/a.md": "---\nid: fac_a00000\nname: The Choir\n---\n",
      "codex/factions/b.md": "---\nid: fac_b00000\nname: The Low Voices\nfields:\n  part_of: fac_a00000\n---\n",
      "codex/npcs/v.md": "---\nid: npc_a00000\nname: Voss\nfields:\n  factions: [fac_b00000]\n---\n",
    });
    expect(found(b, "npc", { key: "factions", value: "fac_a00000" })).toEqual(["Voss"]);
    // Read from the factions' end, the value is a person: nobody is within one.
    expect(found(b, "faction", { key: "factions", from: "npc", value: "npc_a00000" })).toEqual(["The Low Voices"]);
  });
});

describe("the passages naming what's within an entry (#465)", () => {
  it("are each entry's own, together in reading order", async () => {
    const b = await loadBook(nodeSource(fileURLToPath(new URL("../../../examples/sample-novel", import.meta.url))));
    const ids = b.entities.map((e) => e.id);
    const all = passagesOfAny(b, new Set(ids));
    expect(all.length).toBeGreaterThan(20);
    for (const id of ids) expect(all.filter((x) => x.id === id).map((x) => x.passage)).toEqual(passagesOf(b, id));
    const at = all.map((x) => x.passage.piece.position);
    expect(at).toEqual([...at].sort((x, y) => x - y));
    expect(passagesOfAny(b, new Set())).toEqual([]);
  });
});

describe("a type as a tree (#466)", () => {
  const PIER = "loc_p1er00", FAR = "loc_far000";
  const book = () => load({ ...world, ...place(PIER, "The Pier", TOWN), ...place(FAR, "Far Isle") });
  const said = (rows: ReturnType<typeof nestingTree>) => rows.map((r) => `${"  ".repeat(r.level - 1)}${r.entity.name}${r.asked ? "" : "?"} ${r.position}/${r.of}`);
  const byName = (b: Book) => b.entities.filter((e) => e.type === "location").sort((x, y) => x.name.localeCompare(y.name));

  it("has each under what it's within, those beside each other in the order given", async () => {
    const b = await book();
    expect(said(nestingTree(b, byName(b)))).toEqual(["Far Isle 1/2", "The Coast 2/2", "  Saltmere 1/1", "    The Belfry 1/2", "      The Bell Room 1/1", "    The Pier 2/2"]);
    expect(said(nestingTree(b, byName(b).reverse())).slice(0, 3)).toEqual(["The Coast 1/2", "  Saltmere 1/1", "    The Pier 1/2"]);
  });

  it("leaves out what's under one that's closed, and says it opens", async () => {
    const b = await book();
    const rows = nestingTree(b, byName(b), new Set([TOWN]));
    expect(said(rows)).toEqual(["Far Isle 1/2", "The Coast 2/2", "  Saltmere 1/1"]);
    expect(rows.map((r) => r.opens)).toEqual([false, true, true]);
  });

  it("keeps what a match is within, marked as not asked for, where the match would be", async () => {
    const b = await book();
    const some = [ROOM, FAR].map((id) => b.entities.find((e) => e.id === id)!);
    expect(said(nestingTree(b, some))).toEqual(["The Coast? 1/2", "  Saltmere? 1/1", "    The Belfry? 1/1", "      The Bell Room 1/1", "Far Isle 2/2"]);
  });

  it("lists entries within each other in a cycle, once each", async () => {
    const b = await load({ ...world, ...place(TOWN, "Saltmere", ROOM), ...place(FAR, "Far Isle", FAR), ...place(PIER, "The Pier", TOWER) });
    const rows = nestingTree(b, byName(b));
    expect(rows.map((r) => r.entity.name).sort()).toEqual(byName(b).map((e) => e.name));
    expect(rows.find((r) => r.entity.id === PIER)!.parent).toBe(TOWER);
  });

  it("holds every entry once, each after its parent and a level in, whatever is within what", () => {
    const ids = Array.from({ length: 8 }, (_, i) => `loc_n0000${i}`);
    return fc.assert(
      fc.asyncProperty(fc.array(fc.option(fc.nat(7), { nil: undefined }), { minLength: 8, maxLength: 8 }), fc.subarray(ids), async (over, some) => {
        const b = await load(files(WITHIN, ...ids.map((id, i) => place(id, id, over[i] === undefined ? undefined : ids[over[i]!]))));
        const rows = nestingTree(b, b.entities.filter((e) => some.includes(e.id)));
        const at = rows.map((r) => r.entity.id);
        expect(new Set(at).size).toBe(at.length);
        expect(rows.filter((r) => r.asked).map((r) => r.entity.id).sort()).toEqual([...some].sort());
        for (const [i, r] of rows.entries()) {
          const parent = rows.findIndex((x) => x.entity.id === r.parent);
          if (r.parent === undefined) expect(r.level).toBe(1);
          else expect([parent >= 0 && parent < i, r.level]).toEqual([true, rows[parent]!.level + 1]);
        }
      }),
      { numRuns: 60 },
    );
  });
});
