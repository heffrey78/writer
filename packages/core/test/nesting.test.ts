import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { directlyWithin, idsWithin, linkWhere, loadBook, memorySource, nestingCycles, nestingField, nestingPath, nestingProblem, validate, writtenField, type Book } from "../src/index.ts";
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
