import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { backlinks, badItems, cardEntries, cardFields, changesOverBook, duplicateIds, fieldTypes, listOf, fieldsDifferingAt, editFrontMatter, editYaml, fieldGroups, entriesNamedBy, fieldLabel, fieldsAt, fieldsOfType, reverseFields, merge3, fieldText, holdsValue, kindByKey, knownKinds, loadBook, manifestWithSet, memorySource, planSet, sharedFields, validate, type TypeSet } from "../src/index.ts";

/** A type's fields (D18, #138): declared by the kind and the book, values in an entry's fields, checked alike everywhere. */

const sample = (name: string) => fileURLToPath(new URL(`../../../packages/core/test/fixtures/format-3/sample-${name}`, import.meta.url));
const files = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && !e.parentPath.includes(".github"))
      .map((e) => {
        const path = join(e.parentPath, e.name);
        return [path.slice(dir.length + 1), readFileSync(path, "utf8")];
      }),
  );
const CAMPAIGN = files(sample("campaign"));
const NOVEL = files(sample("novel"));
const VOSS = "codex/npcs/voss.md";
/** Voss with these lines under `fields:`. */
const voss = (fields: string) => CAMPAIGN[VOSS]!.replace("summary: Choirmaster of the Tide Choir.\n", `summary: Choirmaster of the Tide Choir.\nfields:\n${fields}`);
const campaign = (changes: Record<string, string>) => memorySource({ ...CAMPAIGN, ...changes });
const said = async (source: ReturnType<typeof memorySource>) => (await validate(source)).diagnostics.map((d) => [d.code, d.file, d.pointer, d.message]);

describe("each kind's fields", () => {
  it("are declared for its built-in types, well formed, naming types the kind has", () => {
    for (const kind of knownKinds()) {
      const types = new Set(kind.entityTypes.map((t) => t.key));
      for (const t of kind.entityTypes) {
        const keys = (t.fields ?? []).map((f) => f.key);
        expect(new Set(keys).size, `${kind.key} ${t.key}`).toBe(keys.length);
        for (const f of t.fields ?? []) {
          expect(f.key).toMatch(/^[a-z][a-z0-9_]*$/);
          for (const type of fieldTypes(f) ?? []) expect(types.has(type), `${kind.key} ${t.key}.${f.key}`).toBe(true);
          expect(f.holds === "choice", `${t.key}.${f.key}`).toBe(!!f.options?.length);
        }
      }
    }
    expect(kindByKey("campaign").entityTypes.find((t) => t.key === "npc")!.fields!.map(fieldLabel)).toEqual(["Status", "Faction", "Disposition", "Location", "Voice"]);
  });

  it("are the type's unless the book declares its own, and a book's own type has the fields it declares", async () => {
    const book = await loadBook(
      campaign({
        "book.yaml": `${CAMPAIGN["book.yaml"]}entity_fields:\n  npc:\n    - key: oath\n      holds: text\nentity_types:\n  - key: ship\n    prefix: shp\n    folder: ships\n    fields:\n      - key: captain\n        holds: entry\n        type: npc\n`,
      }),
    );
    expect(fieldsOfType(book, "npc")).toEqual([{ key: "oath", holds: "text" }]);
    expect(fieldsOfType(book, "faction").map((f) => f.key)).toEqual(["leader", "goal"]);
    expect(fieldsOfType(book, "ship")).toEqual([{ key: "captain", holds: "entry", type: "npc" }]);
    expect(fieldsOfType(book, "location")).toEqual([]);
  });

  it("reads a field's label from its key", () => {
    expect(fieldLabel({ key: "kind_of_place" })).toBe("Kind of place");
    expect(fieldLabel({ key: "url", label: "URL" })).toBe("URL");
  });
});

describe("an entry's values", () => {
  it("names an entry by its ID, read as its name, and the named entry lists who names it", async () => {
    const source = campaign({ [VOSS]: voss("  status: alive\n  faction: fac_t1de00\n  location: loc_be1fry\n") });
    expect(await said(source)).toEqual([]);
    const book = await loadBook(source);
    const entry = book.entities.find((e) => e.id === "npc_v0ss01")!;
    expect(entriesNamedBy(book, entry).map(({ field, ids }) => [field.key, ids])).toEqual([
      ["faction", ["fac_t1de00"]],
      ["location", ["loc_be1fry"]],
    ]);
    expect(fieldText(book, entry.fields["faction"]!)).toBe("The Tide Choir");
    expect(backlinks(book, "fac_t1de00").entries.map(({ entry, field }) => [entry.name, field.key])).toEqual([["Voss", "faction"]]);
  });

  it("holds a list of IDs in a book in format 3", async () => {
    const source = campaign({ [VOSS]: voss("  rivals: [npc_ma7ra1, fac_watch0]\n") });
    expect(await said(source)).toEqual([]);
    const book = await loadBook(source);
    expect(book.entities.find((e) => e.id === "npc_v0ss01")!.fields["rivals"]).toEqual(["npc_ma7ra1", "fac_watch0"]);
    expect(backlinks(book, "npc_ma7ra1").entries).toEqual([]);
  });

  it("reports an entry naming nothing, an entry of the wrong type, and a value its field doesn't hold", async () => {
    const source = campaign({ [VOSS]: voss("  status: drowned\n  faction: npc_ma7ra1\n  location: loc_n0n3xx\n  voice: 3\n  allies: [fac_n0n3xx]\n") });
    expect(await said(source)).toEqual([
      ["E_DANGLING_REF", VOSS, "/fields/allies/0", "fields.allies refers to fac_n0n3xx, which does not exist"],
      ["E_REF_TYPE", VOSS, "/fields/faction", "fields.faction must be a faction, but npc_ma7ra1 is a npc"],
      ["E_DANGLING_REF", VOSS, "/fields/location", "fields.location refers to loc_n0n3xx, which does not exist"],
      ["W_FIELD_VALUE", VOSS, "/fields/status", "fields.status is \"drowned\", but Status holds one of alive, dead, missing or unknown"],
      ["W_FIELD_VALUE", VOSS, "/fields/voice", "fields.voice is 3, but Voice holds text"],
    ]);
  });

  it("warns, not refuses, of an entry written as a name", async () => {
    const source = campaign({ [VOSS]: voss("  faction: The Tide Choir\n") });
    expect(await said(source)).toEqual([["W_FIELD_VALUE", VOSS, "/fields/faction", "fields.faction is \"The Tide Choir\", but Faction holds the ID of a faction"]]);
  });

  it("checks each holds", () => {
    expect(holdsValue({ key: "n", holds: "number" }, 3)).toBe(true);
    expect(holdsValue({ key: "n", holds: "number" }, "3")).toBe(false);
    expect(holdsValue({ key: "y", holds: "yes-no" }, false)).toBe(true);
    expect(holdsValue({ key: "c", holds: "choice", options: ["a"] }, "a")).toBe(true);
    expect(holdsValue({ key: "e", holds: "entries" }, ["npc_ma7ra1"])).toBe(true);
    expect(holdsValue({ key: "e", holds: "entries" }, "npc_ma7ra1")).toBe(false);
    expect(holdsValue({ key: "t", holds: "time" }, "1490-03-12")).toBe(true);
  });
});

describe("declarations in book.yaml", () => {
  const withManifest = (yaml: string) => said(campaign({ "book.yaml": `${CAMPAIGN["book.yaml"]}${yaml}` }));

  it("are reported when malformed, doubled or naming a type there isn't", async () => {
    expect(await withManifest("entity_fields:\n  npc:\n    - key: oath\n      holds: text\n    - key: oath\n      holds: number\n    - key: ship\n      holds: entry\n      type: ship\n")).toEqual([
      ["E_SCHEMA", "book.yaml", "/entity_fields/npc/1", "NPC has two fields “oath”"],
      ["E_ENTITY_TYPE", "book.yaml", "/entity_fields/npc/2/type", "NPC's field “ship” names entries of a type there isn't, “ship”"],
    ]);
    const bad = await withManifest("entity_fields:\n  npc:\n    - key: mood\n      holds: choice\n    - key: Bad\n      holds: feeling\n");
    expect(bad.map(([code, , pointer]) => [code, pointer])).toEqual([
      ["E_SCHEMA", "/entity_fields/npc/0"],
      ["E_SCHEMA", "/entity_fields/npc/1/holds"],
      ["E_SCHEMA", "/entity_fields/npc/1/key"],
    ]);
  });

  it("are for the kind's types alone under entity_fields", async () => {
    expect(await withManifest("entity_fields:\n  dragon:\n    - key: hoard\n      holds: text\n")).toEqual([["E_ENTITY_TYPE", "book.yaml", "/entity_fields/dragon", "entity_fields names “dragon”, which isn't one of the campaign's types"]]);
  });

  it("round-trip byte for byte through an edit of an entry's fields, comments kept", () => {
    const text = "---\nid: npc_v0ss01\nname: Voss\nfields:\n  # who he answers to\n  faction: fac_t1de00\n---\n";
    const edited = editFrontMatter(text, [{ path: ["fields", "allies"], value: ["npc_ma7ra1"] }]);
    expect(edited).toBe("---\nid: npc_v0ss01\nname: Voss\nfields:\n  # who he answers to\n  faction: fac_t1de00\n  allies:\n    - npc_ma7ra1\n---\n");
    expect(editFrontMatter(edited, [{ path: ["fields", "allies"], remove: true }])).toBe(text);
  });
});

describe("a link's name from its other end (D28, #392)", () => {
  it("is offered to the entries its field names: of its type, or of any when it names none, but not for a lent stat block", async () => {
    const book = await loadBook(
      campaign({
        "book.yaml": `${CAMPAIGN["book.yaml"]}entity_fields:\n  faction:\n    - key: members\n      holds: entries\n      type: npc\n      reverse: Member of\n    - key: goal\n      holds: text\n  item:\n    - key: held_by\n      holds: entry\n      reverse: Holds\n  npc:\n    - key: stat_block\n      holds: entry\n      reverse: Lends to\n`,
      }),
    );
    expect(reverseFields(book, "npc").map((r) => [r.type.key, r.field.key, r.reverse])).toEqual([["faction", "members", "Member of"], ["item", "held_by", "Holds"], ["event", "who", "Part of"]]);
    expect(reverseFields(book, "quest").map((r) => r.reverse)).toEqual(["Holds"]);
  });
});

describe("headings (D22)", () => {
  const withManifest = (yaml: string) => said(campaign({ "book.yaml": `${CAMPAIGN["book.yaml"]}${yaml}` }));
  const f = (key: string, heading?: string) => ({ key, holds: "text" as const, ...(heading === undefined ? {} : { heading }) });

  it("group a type's fields: those under none first, then each heading's in the order of its first field", () => {
    const groups = fieldGroups([f("str", "Abilities"), f("species"), f("hp", "At the table"), f("dex", "Abilities"), f("class")]);
    expect(groups.map((g) => [g.heading, g.fields.map((x) => x.key)])).toEqual([
      [undefined, ["species", "class"]],
      ["Abilities", ["str", "dex"]],
      ["At the table", ["hp"]],
    ]);
    // Without headings, one group of every field, in order; two spellings are two groups.
    expect(fieldGroups([f("a"), f("b")]).map((g) => [g.heading, g.fields.length])).toEqual([[undefined, 2]]);
    expect(fieldGroups([f("a", "Abilities"), f("b", "abilities")]).map((g) => g.heading)).toEqual(["Abilities", "abilities"]);
    expect(fieldGroups([])).toEqual([]);
  });

  it("keep every field, each once, in the list's order within its group", () => {
    fc.assert(
      fc.property(fc.array(fc.option(fc.constantFrom("A", "B", "C"), { nil: undefined }), { maxLength: 20 }), (headings) => {
        const fields = headings.map((h, i) => f(`k${i}`, h));
        const groups = fieldGroups(fields);
        expect(groups.flatMap((g) => g.fields).sort((a, b) => a.key.localeCompare(b.key))).toEqual([...fields].sort((a, b) => a.key.localeCompare(b.key)));
        for (const g of groups) expect(g.fields.map((x) => fields.indexOf(x))).toEqual(g.fields.map((x) => fields.indexOf(x)).sort((a, b) => a - b));
        expect(groups.filter((g) => g.heading === undefined).length).toBeLessThanOrEqual(1);
        if (groups.some((g) => g.heading === undefined)) expect(groups[0]!.heading).toBeUndefined();
      }),
    );
  });

  it("are read from book.yaml and validate, and declarations with them round-trip byte for byte, comments kept", async () => {
    const decls = "entity_fields:\n  pc:\n    # who plays\n    - key: player\n      holds: text\n    - key: str\n      label: STR\n      holds: number\n      heading: Abilities   # the six\n";
    const book = await loadBook(campaign({ "book.yaml": CAMPAIGN["book.yaml"]! + decls }));
    expect(fieldsOfType(book, "pc")).toEqual([
      { key: "player", holds: "text" },
      { key: "str", label: "STR", holds: "number", heading: "Abilities" },
    ]);
    expect(await withManifest(decls)).toEqual([]);
    expect((await withManifest(decls.replace("heading: Abilities", 'heading: ""'))).map(([code]) => code)).toEqual(["E_SCHEMA"]);
    const text = CAMPAIGN["book.yaml"]! + decls;
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Z][a-z]{0,8}( [a-z]{1,6})?$/), (heading) => {
        const edited = editYaml(text, [{ path: ["entity_fields", "pc", 0, "heading"], value: heading }]);
        expect(edited.replace(`      heading: ${heading}\n`, "")).toBe(text);
        expect(editYaml(edited, [{ path: ["entity_fields", "pc", 0, "heading"], remove: true }])).toBe(text);
      }),
    );
  });
});

describe("a card", () => {
  it("shows the fields its type puts on cards", async () => {
    const book = await loadBook(campaign({ [VOSS]: voss("  voice: low\n  faction: fac_t1de00\n  status: alive\n") }));
    expect(cardFields(book, book.entities.find((e) => e.id === "npc_v0ss01")!)).toEqual(["alive", "The Tide Choir"]);
  });

  /** NPCs' fields declared in the book: the kind's, then `extra`, each ticked to show on cards where `card`. */
  const npcFields = (extra: { key: string; card?: boolean }[], kindsCard = true) =>
    [
      "entity_fields:",
      "  npc:",
      ...[{ key: "status", card: kindsCard }, { key: "faction", card: kindsCard }, { key: "disposition" }, { key: "location" }, { key: "voice" }, ...extra].flatMap((f) => [
        `    - key: ${f.key}`,
        `      holds: ${f.key === "status" ? "choice\n      options: [alive, dead]" : f.key === "faction" || f.key === "location" ? "entry" : "text"}`,
        ...(f.card ? ["      card: true"] : []),
      ]),
      "",
    ].join("\n");
  const VALUES = "  voice: low\n  faction: fac_t1de00\n  status: alive\n  disposition: wary\n  oath: silence\n  rank: third\n  title: Choirmaster\n";

  it("shows up to four ticked, in the type's order, with their labels, on every card (#396)", async () => {
    const book = await loadBook(campaign({ "book.yaml": CAMPAIGN["book.yaml"]! + npcFields([{ key: "oath", card: true }, { key: "rank", card: true }, { key: "title", card: true }]), [VOSS]: voss(VALUES) }));
    const v = book.entities.find((e) => e.id === "npc_v0ss01")!;
    expect(cardFields(book, v)).toEqual(["alive", "The Tide Choir", "silence", "third"]);
    expect(cardEntries(book, v).map((c) => c.label)).toEqual(["Status", "Faction", "Oath", "Rank"]);
    // The fifth is past the card, and warned of where the book ticks it.
    const { diagnostics } = await validate(campaign({ "book.yaml": CAMPAIGN["book.yaml"]! + npcFields([{ key: "oath", card: true }, { key: "rank", card: true }, { key: "title", card: true }]), [VOSS]: voss(VALUES) }));
    expect(diagnostics.filter((d) => d.code === "W_CARD_FIELDS").map((d) => [d.pointer, d.message])).toEqual([
      ["/entity_fields/npc/7/card", "NPC's card shows 4 fields at most, and “Title” comes after them, so it isn't shown"],
    ]);
    // Four is fine.
    const four = await validate(campaign({ "book.yaml": CAMPAIGN["book.yaml"]! + npcFields([{ key: "oath", card: true }, { key: "rank", card: true }]), [VOSS]: voss(VALUES) }));
    expect(four.diagnostics.filter((d) => d.code === "W_CARD_FIELDS")).toEqual([]);
  });

  it("with none ticked, shows the entry's first fields as written: two on the index's cards, as many as asked on the hover card", async () => {
    const book = await loadBook(campaign({ "book.yaml": CAMPAIGN["book.yaml"]! + npcFields([], false), [VOSS]: voss(VALUES) }));
    const v = book.entities.find((e) => e.id === "npc_v0ss01")!;
    expect(cardFields(book, v)).toEqual(["low", "The Tide Choir"]);
    expect(cardEntries(book, v, undefined, 4).map((c) => [c.label, c.value])).toEqual([
      ["Voice", "low"],
      ["Faction", "fac_t1de00"],
      ["Status", "alive"],
      ["Disposition", "wary"],
    ]);
  });
});

describe("the fields a type's entries already share (#164)", () => {
  it("are the keys two or more share, with what their values seem to hold, less those listed", async () => {
    const novel = await loadBook(memorySource(NOVEL));
    // Age and occupation are the kind's already: three characters have each; eyes, only Ada.
    expect(sharedFields(novel, "character")).toEqual([
      { key: "age", holds: "number" },
      { key: "occupation", holds: "text" },
    ]);
    expect(sharedFields(novel, "character", ["age", "occupation"])).toEqual([]);
    const marta = "codex/npcs/marta.md";
    const book = await loadBook(campaign({ [VOSS]: voss("  rival: npc_ma7ra1\n  sworn: true\n"), [marta]: CAMPAIGN[marta]!.replace(/\nname: (.*)\n/, "\nname: $1\nfields:\n  rival: npc_v0ss01\n  sworn: false\n") }));
    expect(sharedFields(book, "npc")).toEqual([
      { key: "rival", holds: "entry", type: "npc" },
      { key: "sworn", holds: "yes-no" },
    ]);
  });
});

describe("a value that changes at a piece (#140, #165)", () => {
  const ONE = "scn_0ne001", TWO = "scn_tw0002";
  /** Voss with these fields and these lines under `changes:`. */
  const changing = (fields: string, changes: string) => campaign({ [VOSS]: voss(fields).replace("---\n", "").replace(/\n---\n$/, `\nchanges:\n${changes}---\n`).replace(/^/, "---\n") });

  it("reads the start's value before the piece it changes at, and the new one from there on", async () => {
    const source = changing("  status: alive\n  location: loc_be1fry\n", `  - field: status\n    value: dead\n    since: ${TWO}\n  - field: location\n    value: null\n    since: ${ONE}\n`);
    expect(await said(source)).toEqual([]);
    const book = await loadBook(source);
    const entry = book.entities.find((e) => e.id === "npc_v0ss01")!;
    expect(fieldsAt(book, entry, ONE)).toEqual({ fields: { status: "alive" }, from: { location: ONE } });
    expect(fieldsAt(book, entry, TWO)).toEqual({ fields: { status: "dead" }, from: { location: ONE, status: TWO } });
    expect(fieldsAt(book, entry).fields).toEqual({ status: "dead" });
    // The belfry is still named by Voss (at the start), and lists him.
    expect(backlinks(book, "loc_be1fry").entries.map(({ entry }) => entry.name)).toEqual(["Voss"]);
  });

  it("says which fields read differently at a piece from the latest, and whether anything of the entry changes (#286)", async () => {
    const source = changing("  status: alive\n  location: loc_be1fry\n", `  - field: status\n    value: dead\n    since: ${TWO}\n  - field: location\n    value: null\n    since: ${ONE}\n`);
    const book = await loadBook(source);
    const entry = book.entities.find((e) => e.id === "npc_v0ss01")!;
    // At the first piece the location's already gone, as at the end; the status is still alive.
    expect(fieldsDifferingAt(book, entry, ONE)).toEqual([{ key: "status", latest: "dead" }]);
    expect(fieldsDifferingAt(book, entry, TWO)).toEqual([]);
    expect(changesOverBook(book, entry)).toBe(true);
    // An entry with no changes and no relationship bounded by a piece: nothing of it changes.
    const plain = { ...entry, id: "npc_p1a1n0", changes: undefined };
    expect(fieldsDifferingAt(book, plain, ONE)).toEqual([]);
    expect(changesOverBook({ relationships: [] }, plain)).toBe(false);
    const rel = { id: "rel_x", from: "npc_p1a1n0", to: "npc_ma7ra1", type: "ally", file: "r.yaml", index: 0 };
    expect(changesOverBook({ relationships: [rel] }, plain)).toBe(false);
    expect(changesOverBook({ relationships: [{ ...rel, until: TWO }] }, plain)).toBe(true);
  });

  it("reads as a brute-force reading does, over any changes", () => {
    const pieces = ["p0", "p1", "p2", "p3", "p4"].map((id) => ({ id }));
    const change = fc.record({ field: fc.constantFrom("a", "b"), value: fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 9 })), since: fc.constantFrom("p0", "p1", "p2", "p3", "p4", "gone") });
    fc.assert(
      fc.property(fc.array(change, { maxLength: 8 }), fc.constantFrom(undefined, "p0", "p2", "p4"), (changes, at) => {
        const entry = { id: "npc_aaaaaa", type: "npc", name: "X", aliases: [], fields: { a: 1 }, changes, tags: [], body: "", bodyLine: 1, file: "x.md" };
        const got = fieldsAt({ pieces } as never, entry, at).fields;
        const limit = at === undefined ? 4 : pieces.findIndex((p) => p.id === at);
        const want: Record<string, unknown> = { a: 1 };
        for (const key of ["a", "b"]) {
          // The last change of the field at or before the piece, by piece, then as listed.
          const last = changes
            .map((c, i) => ({ c, i, at: pieces.findIndex((p) => p.id === c.since) }))
            .filter((x) => x.c.field === key && x.at >= 0 && x.at <= limit)
            .sort((x, y) => x.at - y.at || x.i - y.i)
            .at(-1);
          if (!last) continue;
          if (last.c.value === null) delete want[key];
          else want[key] = last.c.value;
        }
        expect(got).toEqual(want);
      }),
    );
  });

  it("reports a change from a piece there isn't, of a field that doesn't change, twice at a piece, or of a value its field doesn't hold", async () => {
    const source = changing(
      "  voice: low\n",
      `  - field: voice\n    value: hoarse\n    since: ${ONE}\n  - field: status\n    value: drowned\n    since: ${TWO}\n  - field: status\n    value: dead\n    since: ${TWO}\n  - field: faction\n    value: fac_t1de00\n    since: scn_n0n3xx\n  - field: faction\n    value: npc_ma7ra1\n    since: npc_ma7ra1\n`,
    );
    expect((await said(source)).map(([code, , pointer]) => [code, pointer])).toEqual([
      ["E_DANGLING_REF", "/changes/3/since"],
      ["E_REF_TYPE", "/changes/4/since"],
      ["E_REF_TYPE", "/changes/4/value"],
      ["W_FIELD_CHANGE", "/changes/0/field"],
      ["W_FIELD_VALUE", "/changes/1/value"],
      ["W_FIELD_CHANGE", "/changes/2"],
    ]);
  });

  it("reads a journal person's home at an entry by the entries' dates, their reading order", async () => {
    const JOURNAL = files(sample("journal"));
    const mira = Object.keys(JOURNAL).find((f) => f.startsWith("index/people/") && JOURNAL[f]!.includes("id: per_m1ra00"))!;
    const source = memorySource({ ...JOURNAL, [mira]: JOURNAL[mira]!.replace(/\n---\n/, "\nfields:\n  home: pl_5p1t00\nchanges:\n  - field: home\n    value: pl_51v1ce\n    since: ent_03ctb0\n---\n") });
    expect(await said(source)).toEqual([]);
    const book = await loadBook(source);
    const entry = book.entities.find((e) => e.id === "per_m1ra00")!;
    const home = (at: string) => fieldText(book, fieldsAt(book, entry, at).fields["home"]!);
    expect(book.pieces.map((p) => p.id)).toEqual(["ent_28sep0", "ent_30sep0", "ent_01ctb0", "ent_03ctb0", "ent_04ctb0"]);
    expect(["ent_28sep0", "ent_01ctb0", "ent_03ctb0", "ent_04ctb0"].map(home)).toEqual(["The North Spit", "The North Spit", "The Old Sluice", "The Old Sluice"]);
  });

  it("merges: changes added on two devices are both kept, one removed on either is gone", () => {
    const head = "---\nid: npc_v0ss01\nname: Voss\nchanges:\n";
    const item = (n: number) => `  - field: status\n    value: v${n}\n    since: ${ONE}\n`;
    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 0, max: 20 }), { maxLength: 6 }), fc.uniqueArray(fc.integer({ min: 21, max: 40 }), { maxLength: 3 }), fc.uniqueArray(fc.integer({ min: 41, max: 60 }), { maxLength: 3 }), fc.integer({ min: 0, max: 7 }), (base, ours, theirs, drop) => {
        const file = (ns: number[]) => (ns.length ? `${head}${ns.map(item).join("")}---\n` : "---\nid: npc_v0ss01\nname: Voss\n---\n");
        const theirsKept = base.filter((_, i) => i !== drop);
        const r = merge3(file(base), file([...base, ...ours]), file([...theirsKept, ...theirs]));
        expect(r.conflicts).toBe(0);
        expect(r.text).toBe(file([...theirsKept, ...ours, ...theirs]));
      }),
    );
  });
});

describe("list fields (D28)", () => {
  const CHOIR = "codex/factions/tide-choir.md";
  /** NPCs with titles and moods as lists; factions with members, each with a role and when they joined, read from an NPC as "Member of". */
  const DECLS = [
    "entity_fields:",
    "  npc:",
    "    - key: titles",
    "      holds: text",
    "      list: true",
    "    - key: moods",
    "      holds: choice",
    "      options: [calm, wary, wrathful]",
    "      list: true",
    "  faction:",
    "    - key: members      # who's in it",
    "      holds: entries",
    "      type: npc",
    "      reverse: Member of",
    "      item:",
    "        - key: role",
    "          kind: choice",
    "          values: [leader, spy, member]",
    "          default: member",
    "        - key: joined",
    "          kind: time",
    "",
  ].join("\n");
  const choir = (fields: string) => CAMPAIGN[CHOIR]!.replace("\n---\n", `\nfields:\n${fields}---\n`);
  const lists = (changes: Record<string, string>) => campaign({ "book.yaml": CAMPAIGN["book.yaml"]! + DECLS, ...changes });

  it("are declared with list, item and reverse, and read as declared", async () => {
    const book = await loadBook(lists({}));
    expect(fieldsOfType(book, "npc")).toEqual([
      { key: "titles", holds: "text", list: true },
      { key: "moods", holds: "choice", options: ["calm", "wary", "wrathful"], list: true },
    ]);
    expect(fieldsOfType(book, "faction")).toEqual([
      {
        key: "members",
        holds: "entries",
        type: "npc",
        reverse: "Member of",
        item: [
          { key: "role", label: "Role", kind: "choice", values: ["leader", "spy", "member"], default: "member" },
          { key: "joined", label: "Joined", kind: "time" },
        ],
      },
    ]);
    expect(await said(lists({}))).toEqual([]);
  });

  it("hold text, choices and entries with what each carries; read on the card, in text and from the entry named", async () => {
    const source = lists({
      [VOSS]: voss("  titles: [Choirmaster, the Drowned Voice]\n  moods: [wary, wrathful]\n"),
      [CHOIR]: choir("  members:\n    - { id: npc_v0ss01, role: leader, joined: '1490-03-12' }\n    - npc_ma7ra1\n"),
    });
    expect(await said(source)).toEqual([]);
    const book = await loadBook(source);
    const voss_ = book.entities.find((e) => e.id === "npc_v0ss01")!;
    const choir_ = book.entities.find((e) => e.id === "fac_t1de00")!;
    expect(voss_.fields["titles"]).toEqual(["Choirmaster", "the Drowned Voice"]);
    expect(fieldText(book, voss_.fields["moods"]!)).toBe("wary, wrathful");
    const members = fieldsOfType(book, "faction")[0]!;
    // A plain ID reads its choice's default, as a piece's plotline reads "major".
    expect(fieldText(book, choir_.fields["members"]!, ", ", members)).toBe("Voss (leader) (1490-03-12), Marta Hollin (member)");
    expect(cardFields(book, voss_)).toEqual(["Choirmaster, the Drowned Voice", "wary, wrathful"]);
    expect(entriesNamedBy(book, choir_).map(({ field, ids }) => [field.key, ids])).toEqual([["members", ["npc_v0ss01", "npc_ma7ra1"]]]);
    // From Voss's side: the Choir names him, with the item that does, under the field's reverse.
    const naming = backlinks(book, "npc_v0ss01").entries;
    expect(naming.map(({ entry, field, item }) => [entry.name, field.reverse, item])).toEqual([["The Tide Choir", "Member of", { id: "npc_v0ss01", role: "leader", joined: "1490-03-12" }]]);
    expect(backlinks(book, "npc_ma7ra1").entries.map(({ item }) => item)).toEqual([undefined]);
  });

  it("read a lone value as a list of one, so a field made a list keeps what it held", async () => {
    const source = lists({ [VOSS]: voss("  titles: Choirmaster\n  moods: calm\n") });
    expect(await said(source)).toEqual([]);
    const book = await loadBook(source);
    const entry = book.entities.find((e) => e.id === "npc_v0ss01")!;
    expect(listOf(entry.fields["titles"])).toEqual(["Choirmaster"]);
    expect(listOf(undefined)).toEqual([]);
  });

  it("report each item that isn't what its field holds, an entry named twice, and items naming nothing or the wrong type", async () => {
    const source = lists({
      [VOSS]: voss("  titles: [Choirmaster, 3]\n  moods: [calm, sleepy, wary]\n"),
      [CHOIR]: choir("  members:\n    - { id: npc_v0ss01, role: king }\n    - npc_v0ss01\n    - { id: npc_n0b0dy }\n    - { id: fac_watch0, mood: odd }\n"),
    });
    expect((await said(source)).map(([code, file, pointer]) => [code, file, pointer])).toEqual([
      ["E_DANGLING_REF", CHOIR, "/fields/members/2/id"],
      ["E_REF_TYPE", CHOIR, "/fields/members/3/id"],
      ["W_FIELD_DUPLICATE", CHOIR, "/fields/members"],
      ["W_FIELD_VALUE", CHOIR, "/fields/members/0"],
      ["W_FIELD_VALUE", CHOIR, "/fields/members/3"],
      ["W_FIELD_VALUE", VOSS, "/fields/moods/1"],
      ["W_FIELD_VALUE", VOSS, "/fields/titles/1"],
    ]);
  });

  it("are refused in book.yaml where D28 doesn't allow them", async () => {
    const bad = (decl: string) => said(campaign({ "book.yaml": `${CAMPAIGN["book.yaml"]}entity_fields:\n  npc:\n${decl}` }));
    for (const decl of [
      "    - key: home\n      holds: entry\n      list: true\n",
      "    - key: notes\n      holds: long-text\n      list: true\n",
      "    - key: oath\n      holds: text\n      item:\n        - key: role\n          kind: text\n",
      "    - key: oath\n      holds: text\n      reverse: Sworn by\n",
      "    - key: crew\n      holds: entries\n      item:\n        - key: role\n          kind: choice\n",
      "    - key: crew\n      holds: entries\n      item:\n        - key: rank\n          kind: scale\n          min: 1\n",
      "    - key: crew\n      holds: entries\n      item:\n        - key: rank\n          kind: text\n          values: [a]\n",
    ]) {
      expect((await bad(decl)).map(([code]) => code), decl).toContain("E_SCHEMA");
    }
  });

  it("check each holds, item by item", () => {
    const titles = { key: "t", holds: "text", list: true } as const;
    const moods = { key: "m", holds: "choice", options: ["calm", "wary"], list: true } as const;
    const members = { key: "e", holds: "entries", item: [{ key: "rank", label: "Rank", kind: "scale", min: 1, max: 3, labels: {}, options: {} }] } as const;
    expect(holdsValue(titles, ["a", "b"])).toBe(true);
    expect(holdsValue(titles, "a")).toBe(true);
    expect(holdsValue(titles, ["a", 1])).toBe(false);
    expect(holdsValue({ key: "n", holds: "number", list: true }, [1, 2.5])).toBe(true);
    expect(holdsValue(moods, ["calm", "wary"])).toBe(true);
    expect(badItems(moods, ["calm", "glad", "wary", "odd"])).toEqual([1, 3]);
    expect(holdsValue(members, ["npc_v0ss01", { id: "npc_ma7ra1", rank: 2 }])).toBe(true);
    expect(badItems(members, [{ id: "npc_ma7ra1", rank: 4 }, { id: "npc_ma7ra1", rank: 1.5 }, { id: "npc_ma7ra1", other: "x" }, "Voss"])).toEqual([0, 1, 2, 3]);
    // Without `list`, a list is no text; an entries field is never a lone ID.
    expect(holdsValue({ key: "t", holds: "text" }, ["a"])).toBe(false);
    expect(holdsValue(members, "npc_v0ss01")).toBe(false);
    expect(duplicateIds(["npc_v0ss01", { id: "npc_v0ss01" }, "npc_ma7ra1", "npc_ma7ra1"])).toEqual(["npc_v0ss01", "npc_ma7ra1"]);
  });

  it("are what the shared fields start from, by what their items seem to hold (#164)", async () => {
    const marta = "codex/npcs/marta.md";
    const withFields = (fields: string) => CAMPAIGN[marta]!.replace(/\nname: (.*)\n/, `\nname: $1\nfields:\n${fields}`);
    const book = await loadBook(campaign({ [VOSS]: voss("  titles: [Choirmaster]\n  scars: [2, 3]\n  rivals: [{ id: npc_ma7ra1, why: debt }]\n"), [marta]: withFields("  titles: [Widow, Smuggler]\n  scars: [1]\n  rivals: [npc_v0ss01]\n") }));
    expect(sharedFields(book, "npc")).toEqual([
      { key: "titles", holds: "text", list: true },
      { key: "scars", holds: "number", list: true },
      { key: "rivals", holds: "entries", type: "npc" },
    ]);
  });

  it("round-trip byte for byte through edits of an item and its details, comments and layout kept", () => {
    const text = "---\nid: fac_t1de00\nname: The Tide Choir\nfields:\n  members:   # who's in it\n    - { id: npc_v0ss01, role: leader }   # since the flood\n    - npc_ma7ra1\n  titles: [one, two]\n---\n";
    const role = fc.constantFrom("leader", "spy", "member");
    const word = fc.stringMatching(/^[A-Z][a-z]{0,8}$/);
    fc.assert(
      fc.property(role, word, (r, w) => {
        // A detail set and put back, a detail added and taken off, a title added and taken off: back to the same bytes.
        const set = editFrontMatter(text, [{ path: ["fields", "members", 0, "role"], value: r }]);
        expect(editFrontMatter(set, [{ path: ["fields", "members", 0, "role"], value: "leader" }])).toBe(text);
        const added = editFrontMatter(text, [{ path: ["fields", "members", 1], value: { id: "npc_ma7ra1", role: r } }]);
        expect(added).toContain("# since the flood");
        expect(editFrontMatter(added, [{ path: ["fields", "members", 1], value: "npc_ma7ra1" }])).toBe(text);
        const titled = editFrontMatter(text, [{ path: ["fields", "titles", 2], value: w }]);
        expect(titled).toContain(`titles: [one, two, ${w}]`);
        expect(editFrontMatter(titled, [{ path: ["fields", "titles", 2], remove: true }])).toBe(text);
      }),
    );
  });

  it("declarations round-trip byte for byte as list, reverse and a detail are set and taken off, comments kept", () => {
    const text = CAMPAIGN["book.yaml"]! + DECLS;
    const at = ["entity_fields", "faction", 0];
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Z][a-z]{1,8}( of)?$/), fc.constantFrom("text", "time"), (reverse, kind) => {
        const renamed = editYaml(text, [{ path: [...at, "reverse"], value: reverse }]);
        expect(renamed).toContain("# who's in it");
        expect(editYaml(renamed, [{ path: [...at, "reverse"], value: "Member of" }])).toBe(text);
        const detailed = editYaml(text, [{ path: [...at, "item", 2], value: { key: "note", kind } }]);
        expect(editYaml(detailed, [{ path: [...at, "item", 2], remove: true }])).toBe(text);
        const listed = editYaml(text, [{ path: ["entity_fields", "npc", 0, "list"], remove: true }]);
        expect(editYaml(listed, [{ path: ["entity_fields", "npc", 0, "list"], value: true }])).toBe(text);
      }),
    );
  });

  it("merge: items added on two devices are both kept, one taken off on either is gone", () => {
    const head = "---\nid: fac_t1de00\nname: The Tide Choir\nfields:\n  members:\n";
    const item = (n: number) => (n % 2 ? `    - { id: npc_${String(n).padStart(6, "0")}, role: spy }\n` : `    - npc_${String(n).padStart(6, "0")}\n`);
    const file = (ns: number[]) => `${head}${ns.map(item).join("")}---\n`;
    // The list is there on every side (both adding the field itself is a conflict of the field, not of its items).
    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 0, max: 20 }), { minLength: 2, maxLength: 6 }), fc.uniqueArray(fc.integer({ min: 21, max: 40 }), { maxLength: 3 }), fc.uniqueArray(fc.integer({ min: 41, max: 60 }), { maxLength: 3 }), fc.integer({ min: 0, max: 7 }), (base, ours, theirs, drop) => {
        const theirsKept = base.filter((_, i) => i !== drop % base.length);
        const r = merge3(file(base), file([...base, ...ours]), file([...theirsKept, ...theirs]));
        expect(r.conflicts).toBe(0);
        expect(r.text).toBe(file([...theirsKept, ...ours, ...theirs]));
      }),
    );
  });

  it("change as a whole list from a piece on, read as a brute-force reading does", () => {
    const pieces = ["p0", "p1", "p2"].map((id) => ({ id }));
    const list = fc.array(fc.constantFrom("a", "b", "c"), { maxLength: 3 });
    const change = fc.record({ field: fc.constant("titles"), value: fc.oneof(fc.constant(null), list), since: fc.constantFrom("p0", "p1", "p2") });
    fc.assert(
      fc.property(list, fc.array(change, { maxLength: 5 }), fc.constantFrom("p0", "p1", "p2"), (start, changes, at) => {
        const entry = { id: "npc_aaaaaa", type: "npc", name: "X", aliases: [], fields: { titles: start }, changes, tags: [], body: "", bodyLine: 1, file: "x.md" };
        const limit = pieces.findIndex((p) => p.id === at);
        const last = changes
          .map((c, i) => ({ c, i, at: pieces.findIndex((p) => p.id === c.since) }))
          .filter((x) => x.at <= limit)
          .sort((x, y) => x.at - y.at || x.i - y.i)
          .at(-1);
        const want = last ? (last.c.value === null ? {} : { titles: last.c.value }) : { titles: start };
        expect(fieldsAt({ pieces } as never, entry, at).fields).toEqual(want);
      }),
    );
  });

  it("are written by a set as declared, and a set added again finds them the same (#390)", async () => {
    const set: TypeSet = {
      key: "guilds",
      label: "Guilds",
      kind: "campaign",
      description: "Who's in what.",
      fields: {
        npc: [{ key: "titles", holds: "text", list: true }],
        faction: [
          {
            key: "members",
            holds: "entries",
            type: "npc",
            reverse: "Member of",
            item: [
              { key: "role", label: "Role", kind: "choice", values: ["leader", "member"], default: "member" },
              { key: "rank", label: "Rank", kind: "scale", min: 1, max: 3, labels: {}, options: { "1": "1", "2": "2", "3": "3" }, onCard: false },
            ],
          },
        ],
      },
      types: [],
    };
    const book = await loadBook(campaign({}));
    const builtin = (t: string) => book.entityTypes.find((x) => x.key === t)?.builtin ?? false;
    const manifest = manifestWithSet(CAMPAIGN["book.yaml"]!, set, planSet(set, book.entityTypes), builtin);
    expect(manifest).toContain("card: false");
    expect(manifest).not.toMatch(/onCard|options: \{|"1"/);
    const source = campaign({ "book.yaml": manifest });
    expect((await validate(source)).diagnostics).toEqual([]);
    const after = await loadBook(source);
    expect(fieldsOfType(after, "npc").find((f) => f.key === "titles")).toMatchObject({ list: true });
    expect(fieldsOfType(after, "faction").find((f) => f.key === "members")).toMatchObject({
      reverse: "Member of",
      item: [
        { key: "role", kind: "choice", values: ["leader", "member"], default: "member" },
        { key: "rank", kind: "scale", min: 1, max: 3, onCard: false },
      ],
    });
    const again = planSet(set, after.entityTypes);
    expect(again.types.flatMap((t) => [...t.adds, ...t.differs])).toEqual([]);
    expect(manifestWithSet(manifest, set, again, builtin)).toBe(manifest);
  });
});
