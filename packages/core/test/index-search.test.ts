import fc from "fast-check";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { campaign, journal, novel as novelKind } from "@writer/kinds";
import { defaultEntrySort, entryPresences, facetFromId, facetId, facetValues, fieldFiltersText, fieldValues, filterableFields, filterEntries, filterFacets, loadBook, typeFieldFilters, matchEntry, piecesInSection, piecesMatching, searchable, searchEntries, sortEntries, type Entity } from "../src/index.ts";
import { nodeSource } from "../src/node.ts";

const novel = await loadBook(nodeSource(fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-novel/", import.meta.url))));
const presences = entryPresences(novel);
const names = (es: { name: string }[]) => es.map((e) => e.name);
const found = (query: string) => searchEntries(novel, query).map((m) => [m.entity.name, m.where] as const);

describe("searchEntries", () => {
  it("finds an entry by anything it says, saying where", () => {
    expect(found("grey")).toEqual([["Ada Varn", "field"]]);
    expect(found("protagonist")).toEqual([["Ada Varn", "tag"]]);
    expect(found("M. K.")).toEqual([["Mirela Kost", "alias"]]);
    expect(found("iron")).toEqual([["The Varn Bridge", "summary"]]);
    expect(found("toll")).toEqual([["Ben Varn", "field"]]);
    // An entry's notes are the book's notes about it (D20): not searched as the entry.
    expect(matchEntry({ ...entity("Ada"), body: "Sentimental about iron." }, "iron")).toBeUndefined();
  });

  it("ignores case and accents", () => {
    for (const q of ["Mirela", "mirela", "MIRÉLA", "Mirèla"]) expect(found(q)[0]).toEqual(["Mirela Kost", "name"]);
  });

  it("finds a name typed in capitals that are longer than its letters, and a final sigma", () => {
    // Found by the property below: "ᾀ" in capitals is "ἈΙ".
    const greek = entity("A", ["ᾀ"]);
    expect(matchEntry(greek, "ἈΙ")).toMatchObject({ where: "alias" });
    expect(matchEntry(entity("Straße"), "STRASSE")).toMatchObject({ where: "name" });
    expect(matchEntry(entity("Οδός"), "ΟΔΟΣ")).toMatchObject({ where: "name" });
    const { text, at } = matchEntry({ ...entity("Zz"), summary: "Lives on Hauptstraße by the river." }, "strasse")!;
    expect(text!.slice(...at!)).toBe("straße");
  });

  it("needs every word somewhere in the entry, and says the best part holding the first", () => {
    expect(found("bridge engineer").map(([n]) => n)).toContain("Ada Varn");
    expect(found("engineer grey")).toEqual([["Ada Varn", "summary"]]);
    expect(found("grey toll")).toEqual([]);
  });

  it("shows a field as its name and value, and a few words of long text around the match", () => {
    const [eyes] = searchEntries(novel, "grey");
    expect(eyes).toMatchObject({ text: "eyes: grey", at: [6, 10] });
    const long = { ...entity("Ada"), summary: "Left Varn at nineteen for the polytechnic and never quite came back; precise, unsentimental out loud, and sentimental about iron, as her father was before her." };
    const iron = matchEntry(long, "iron")!;
    expect(iron.text!.slice(...iron.at!)).toBe("iron");
    expect(iron.text).toMatch(/^…/);
    expect(iron.text!.split(/\s+/).length).toBeLessThanOrEqual(19);
  });

  it("matches every entry for an empty search", () => {
    expect(searchEntries(novel, "   ")).toHaveLength(novel.entities.length);
  });

  const entity = (name: string, aliases: string[] = []): Entity => ({ id: "char_x", type: "character", name, aliases, fields: {}, tags: [], body: "", bodyLine: 1, file: "x.md" });
  const word = fc.stringMatching(/^[\p{L}][\p{L}' -]{0,15}$/u).filter((s) => s.trim().length > 0);

  it("always finds an entry by its own name and each other name, in any case", () => {
    fc.assert(
      fc.property(word, fc.array(word, { maxLength: 3 }), fc.boolean(), (name, aliases, upper) => {
        const e = entity(name, aliases);
        for (const n of [name, ...aliases]) expect(matchEntry(e, upper ? n.toUpperCase() : n.toLowerCase())).toBeDefined();
      }),
    );
  });

  it("marks exactly the matched words in what it shows, accents and all", () => {
    fc.assert(
      fc.property(word, fc.string({ maxLength: 40 }), fc.string({ maxLength: 40 }), (term, before, after) => {
        const summary = `${before} ${term} ${after}`;
        const e = { ...entity("Zz"), summary };
        const m = matchEntry(e, term.trim().split(/\s+/)[0]!);
        expect(m).toBeDefined();
        if (m!.where === "summary") expect(searchable(m!.text!.slice(...m!.at!))).toBe(searchable(term.trim().split(/\s+/)[0]!));
      }),
    );
  });
});

describe("filterEntries", () => {
  const all = novel.entities;

  it("narrows by type, tag and a field's value", () => {
    expect(names(filterEntries(novel, all, { types: ["character"], tags: ["POV"] }, presences)).sort()).toEqual(["Ada Varn", "Ben Varn"]);
    expect(names(filterEntries(novel, all, { fields: [{ key: "occupation", value: "toll keeper " }] }, presences))).toEqual(["Ben Varn"]);
  });

  describe("by several fields (#363)", () => {
    const npc = (name: string, fields: Entity["fields"]): Entity => ({ id: `npc_${name.toLowerCase().padEnd(6, "0").slice(0, 6)}`, type: "npc", name, aliases: [], fields, tags: [], body: "", bodyLine: 1, file: `codex/npcs/${name}.md` });
    const npcs = [
      npc("Marta", { status: "alive", faction: "fac_wa7ch0", voice: "Gruff", haunts: ["loc_be1fry", "loc_sa1tme"] }),
      npc("Voss", { status: "alive", faction: "fac_t1dec0", voice: "Sings", haunts: ["loc_be1fry"] }),
      npc("Orla", { status: "dead", faction: "fac_wa7ch0", haunts: [] }),
      npc("Nim", {}),
    ];
    const book = { ...novel, entityTypes: campaign.entityTypes.map((t) => (t.key === "npc" ? { ...t, fields: [...t.fields!, { key: "haunts", holds: "entries" as const, type: "location" }] } : t)), entities: npcs };
    const filter = (...fields: { key: string; value: string }[]) => names(filterEntries(book, npcs, { fields }, new Map()));

    it("by a choice, a text, an entry and a list's entries", () => {
      expect(filter({ key: "status", value: "Dead" })).toEqual(["Orla"]);
      expect(filter({ key: "voice", value: "sings" })).toEqual(["Voss"]);
      expect(filter({ key: "faction", value: "fac_wa7ch0" })).toEqual(["Marta", "Orla"]);
      expect(filter({ key: "haunts", value: "loc_be1fry" })).toEqual(["Marta", "Voss"]);
    });

    it("by several at once: all must hold", () => {
      expect(filter({ key: "faction", value: "fac_wa7ch0" }, { key: "status", value: "alive" })).toEqual(["Marta"]);
      expect(filter({ key: "faction", value: "fac_t1dec0" }, { key: "status", value: "dead" })).toEqual([]);
    });

    it("ignores a field the type doesn't have", () => {
      const asked = [{ key: "occupation", value: "toll keeper" }, { key: "status", value: "alive" }, { key: "goal", value: "" }];
      expect(typeFieldFilters(book, "npc", asked)).toEqual([{ key: "status", value: "alive" }]);
      expect(names(filterEntries(book, npcs, { fields: typeFieldFilters(book, "npc", asked) }, new Map()))).toEqual(["Marta", "Voss"]);
    });

    it("offers a type's choice, text, entry and list fields, and the values its entries have", () => {
      expect(filterableFields(book, "npc").map((f) => f.key)).toEqual(["status", "faction", "disposition", "location", "voice", "haunts"]);
      expect(filterableFields(book, "pc").map((f) => f.key)).toEqual(["player", "class"]);
      expect(fieldValues(book, npcs, "status")).toEqual(["alive", "dead"]);
      expect(fieldValues(book, npcs, "haunts")).toEqual(["loc_be1fry", "loc_sa1tme"]);
      expect(fieldValues(book, npcs, "goal")).toEqual([]);
      const watch: Entity = { id: "fac_wa7ch0", type: "faction", name: "The Watch", aliases: [], fields: {}, tags: [], body: "", bodyLine: 1, file: "codex/factions/watch.md" };
      expect(fieldFiltersText({ ...book, entities: [...npcs, watch] }, "npc", [{ key: "faction", value: "fac_wa7ch0" }, { key: "status", value: "alive" }])).toBe("Faction: The Watch, Status: alive");
    });

    it("keeps a subset in order, and no field filter keeps them all", () => {
      const value = fc.constantFrom("alive", "dead", "missing", "fac_wa7ch0", "fac_t1dec0", "loc_be1fry", "Gruff", "nobody");
      const key = fc.constantFrom("status", "faction", "voice", "haunts", "occupation");
      fc.assert(
        fc.property(fc.shuffledSubarray(npcs), fc.array(fc.record({ key, value }), { maxLength: 3 }), (list, fields) => {
          expect(filterEntries(book, list, {}, new Map())).toEqual(list);
          expect(filterEntries(book, list, { fields: [] }, new Map())).toEqual(list);
          const out = filterEntries(book, list, { fields }, new Map());
          // A subset, in the order given.
          expect(out).toEqual(list.filter((e) => out.includes(e)));
          // One at a time narrows to the same.
          expect(fields.reduce((left, f) => filterEntries(book, left, { fields: [f] }, new Map()), list)).toEqual(out);
        }),
      );
    });
  });

  describe("by lists and what their links say (D28, #393)", () => {
    const entry = (id: string, type: string, name: string, fields: Entity["fields"]): Entity => ({ id, type, name, aliases: [], fields, tags: [], body: "", bodyLine: 1, file: `${id}.md` });
    const item = [
      { key: "role", label: "Role", kind: "choice" as const, values: ["leader", "member", "spy"], default: "member" },
      { key: "since", label: "Since", kind: "time" as const },
    ];
    const types = campaign.entityTypes.map((t) =>
      t.key === "faction"
        ? { ...t, fields: [...(t.fields ?? []), { key: "members", holds: "entries" as const, type: "npc", reverse: "Member of", item }] }
        : t.key === "npc"
          ? { ...t, fields: [...(t.fields ?? []), { key: "moods", holds: "choice" as const, list: true, options: ["calm", "wary", "angry"] }, { key: "sayings", holds: "text" as const, list: true }] }
          : t,
    );
    const voss = entry("npc_v055aa", "npc", "Voss", { moods: ["calm", "angry"], sayings: ["The tide keeps count", "Sing low"] });
    const marta = entry("npc_ma4taa", "npc", "Marta", { moods: "wary" });
    const orla = entry("npc_041aaa", "npc", "Orla", {});
    const choir = entry("fac_t1dec0", "faction", "The Tide Choir", { members: [{ id: voss.id, role: "leader", since: "1490" }, marta.id] });
    const watch = entry("fac_wa7ch0", "faction", "The Watch", { members: [{ id: marta.id, role: "spy" }] });
    const entities = [voss, marta, orla, choir, watch];
    const book = { ...novel, kind: campaign, entityTypes: types, entities };
    const filter = (type: string, f: { key: string; value: string; detail?: string; from?: string }) => names(filterEntries(book, entities.filter((e) => e.type === type), { fields: [f] }, new Map()));

    it("holds when any item does, a lone value as a list of one, and an entry by its ID whatever its link carries", () => {
      expect(filter("npc", { key: "moods", value: "Angry" })).toEqual(["Voss"]);
      expect(filter("npc", { key: "moods", value: "wary" })).toEqual(["Marta"]);
      expect(filter("faction", { key: "members", value: voss.id })).toEqual(["The Tide Choir"]);
      expect(filter("faction", { key: "members", value: marta.id })).toEqual(["The Tide Choir", "The Watch"]);
      expect(fieldValues(book, entities, "members")).toEqual([marta.id, voss.id]);
    });

    it("by a detail, a plain ID saying its default", () => {
      expect(filter("faction", { key: "members", detail: "role", value: "leader" })).toEqual(["The Tide Choir"]);
      expect(filter("faction", { key: "members", detail: "role", value: "member" })).toEqual(["The Tide Choir"]);
      expect(filter("faction", { key: "members", detail: "role", value: "spy" })).toEqual(["The Watch"]);
      expect(filter("faction", { key: "members", detail: "since", value: "1490" })).toEqual(["The Tide Choir"]);
    });

    it("from the other end: who's a member of a faction, and who leads one", () => {
      expect(filter("npc", { key: "members", from: "faction", value: choir.id })).toEqual(["Voss", "Marta"]);
      expect(filter("npc", { key: "members", from: "faction", detail: "role", value: "leader" })).toEqual(["Voss"]);
      expect(filter("npc", { key: "members", from: "faction", detail: "role", value: "member" })).toEqual(["Marta"]);
    });

    it("offers them by name, with the values there are, and says a filter set in the same words", () => {
      const of = (type: string) => filterFacets(book, type).map((f) => [facetId(f), f.label]);
      expect(of("faction")).toEqual(expect.arrayContaining([["members", "Members"], ["members.role", "Members · Role"], ["members.since", "Members · Since"]]));
      expect(of("npc")).toEqual(expect.arrayContaining([["moods", "Moods"], ["faction~members", "Member of"], ["faction~members.role", "Member of · Role"]]));
      const npcs = entities.filter((e) => e.type === "npc");
      expect(facetValues(book, npcs, { key: "members", from: "faction", detail: "role" })).toEqual(["leader", "member", "spy"]);
      expect(facetValues(book, npcs, { key: "members", from: "faction" })).toEqual([choir.id, watch.id]);
      const asked = [{ key: "members", from: "faction", value: choir.id }, { key: "members", from: "faction", detail: "role", value: "leader" }];
      expect(fieldFiltersText(book, "npc", asked)).toBe("Member of: The Tide Choir, Member of · Role: leader");
      expect(typeFieldFilters(book, "npc", [...asked, { key: "members", value: voss.id }])).toEqual(asked);
    });

    it("searches each item of a list, and a link's details, read as words", () => {
      const hit = (e: Entity, q: string) => matchEntry(e, q, { book });
      expect(hit(voss, "sing low")?.where).toBe("field");
      expect(hit(choir, "leader")?.text).toContain("Voss (leader");
      expect(hit(choir, "object")).toBeUndefined();
    });

    it("agrees with reading every item one by one", () => {
      const ids = [voss.id, marta.id, orla.id];
      const link = fc.oneof(fc.constantFrom(...ids), fc.record({ id: fc.constantFrom(...ids), role: fc.constantFrom("leader", "member", "spy") }));
      const lists = fc.array(fc.option(fc.array(link, { maxLength: 4 }), { nil: undefined }), { minLength: 1, maxLength: 6 });
      fc.assert(
        fc.property(lists, fc.constantFrom(...ids), fc.constantFrom("leader", "member", "spy"), (held, id, role) => {
          const factions = held.map((members, i) => entry(`fac_${i}aaaaa`, "faction", `F${i}`, members ? { members } : {}));
          const people = [voss, marta, orla];
          const b = { ...book, entities: [...people, ...factions] };
          const pairs = factions.flatMap((f) => ((f.fields["members"] ?? []) as (string | { id: string; role: string })[]).map((m) => (typeof m === "string" ? { f: f.id, id: m, role: "member" } : { f: f.id, ...m })));
          const run = (list: Entity[], f: { key: string; value: string; detail?: string; from?: string }) => filterEntries(b, list, { fields: [f] }, new Map()).map((e) => e.id);
          expect(run(factions, { key: "members", value: id })).toEqual(factions.filter((f) => pairs.some((p) => p.f === f.id && p.id === id)).map((f) => f.id));
          expect(run(factions, { key: "members", detail: "role", value: role })).toEqual(factions.filter((f) => pairs.some((p) => p.f === f.id && p.role === role)).map((f) => f.id));
          expect(run(people, { key: "members", from: "faction", value: factions[0]!.id })).toEqual(people.filter((e) => pairs.some((p) => p.f === factions[0]!.id && p.id === e.id)).map((e) => e.id));
          expect(run(people, { key: "members", from: "faction", detail: "role", value: role })).toEqual(people.filter((e) => pairs.some((p) => p.id === e.id && p.role === role)).map((e) => e.id));
        }),
      );
    });
  });

  it("narrows to the entries in a section's pieces, at any depth", () => {
    const part = "pt_5a1e00";
    const ids = new Set(piecesInSection(novel, part).map((p) => p.id));
    expect(ids.size).toBeGreaterThan(0);
    const expected = all.filter((e) => presences.get(e.id)?.scenes.some((s) => s.mark !== "absent" && ids.has(s.scene.id)));
    expect(filterEntries(novel, all, { in: part }, presences)).toEqual(expected);
    // A part holds its chapters' pieces.
    const chapters = novel.sections.filter((s) => s.parentId === part).flatMap((c) => piecesInSection(novel, c.id).map((p) => p.id));
    expect([...ids].sort()).toEqual(chapters.sort());
  });

  it("narrows to the entries a piece's field names, such as a point of view", () => {
    expect(names(filterEntries(novel, all, { role: "pov" }, presences))).toEqual(["Ada Varn", "Ben Varn"]);
    const inDebts = filterEntries(novel, all, { role: "pov", in: "ch_01dde6" }, presences);
    for (const e of inDebts) expect(piecesInSection(novel, "ch_01dde6").some((p) => p.fields.pov === e.id)).toBe(true);
  });

  it("finds the entries not in the book yet", () => {
    const unused: Entity = { id: "char_n0ne00", type: "character", name: "Nobody", aliases: [], fields: {}, tags: [], body: "", bodyLine: 1, file: "bible/characters/nobody.md" };
    const book = { ...novel, entities: [...novel.entities, unused] };
    const withIt = entryPresences(book);
    expect(names(filterEntries(book, book.entities, { absent: true }, withIt))).toEqual(["Nobody"]);
    expect(filterEntries(novel, all, { absent: true }, presences)).toEqual([]);
  });
});

describe("sortEntries", () => {
  const characters = novel.entities.filter((e) => e.type === "character");

  it("sorts by name, by most pieces, and by first and last appearance", () => {
    expect(names(sortEntries(novel, characters, "name", presences))).toEqual(["Ada Varn", "Ben Varn", "Mirela Kost", "Tomas Hale"]);
    const most = sortEntries(novel, characters, "most", presences).map((e) => presences.get(e.id)!.count);
    expect(most).toEqual([...most].sort((a, b) => b - a));
    const position = (id: string | undefined) => novel.pieces.findIndex((p) => p.id === id);
    const firsts = sortEntries(novel, novel.entities, "first", presences).map((e) => position(presences.get(e.id)?.first?.id));
    expect(firsts).toEqual([...firsts].sort((a, b) => a - b));
    const lasts = sortEntries(novel, novel.entities, "last", presences).map((e) => position(presences.get(e.id)?.last?.id));
    expect(lasts).toEqual([...lasts].sort((a, b) => b - a));
  });

  it("puts entries not in the book yet last, whichever end it sorts by", () => {
    const unused: Entity = { id: "char_n0ne00", type: "character", name: "Aaron", aliases: [], fields: {}, tags: [], body: "", bodyLine: 1, file: "bible/characters/aaron.md" };
    const book = { ...novel, entities: [...novel.entities, unused] };
    const p = entryPresences(book);
    for (const sort of ["first", "last"] as const) expect(sortEntries(book, book.entities, sort, p).at(-1)!.name).toBe("Aaron");
  });

  it("sorts a journal's people by when they were last written about until the writer picks a sort", () => {
    expect(defaultEntrySort(journal)).toBe("last");
    expect(defaultEntrySort(novelKind)).toBe("first");
  });
});

describe("piecesMatching", () => {
  it("finds the pieces whose words have every word of a search, ignoring case, accents and Markdown", () => {
    expect(piecesMatching(novel, "STITCHES wound").map((p) => p.title)).toEqual(["The Station"]);
    // A mention's words count, its target doesn't.
    expect(piecesMatching(novel, "char_7f3k2q")).toEqual([]);
    expect(piecesMatching(novel, "  ")).toEqual([]);
  });
});

describe("relationships in the index's filters and search (#403)", async () => {
  const book = await loadBook(nodeSource(fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign/", import.meta.url))));
  const presencesHere = entryPresences(book);
  const npcs = book.entities.filter((e) => e.type === "npc");
  const factions = book.entities.filter((e) => e.type === "faction");

  it("offers each relationship type that fits a type, by what it's called from that end", () => {
    expect(filterFacets(book, "npc").filter((f) => f.relationship).map((f) => [facetId(f), f.label])).toEqual([
      ["rel:allied", "Allied with"],
      ["rel:rival", "Rival of"],
      ["rel:member-of", "Member of"],
    ]);
    expect(filterFacets(book, "faction").filter((f) => f.relationship).map((f) => [facetId(f), f.label])).toEqual([
      ["rel:allied", "Allied with"],
      ["rel:rival", "Rival of"],
      ["rel:member-of:to", "Has member"],
    ]);
    expect(facetFromId("rel:member-of:to")).toEqual({ key: "member-of", relationship: "to" });
    expect(facetFromId("faction~members.role")).toEqual({ key: "members", from: "faction", detail: "role" });
  });

  it("filters by the entry at a relationship's other end, from either end, at any time in the book", () => {
    const memberOf = { key: "member-of", relationship: "from" as const };
    expect(facetValues(book, npcs, memberOf).map((v) => book.entities.find((e) => e.id === v)?.name)).toEqual(["The Tide Choir", "The Watch"]);
    expect(names(filterEntries(book, npcs, { fields: [{ ...memberOf, value: "fac_watch0" }] }, presencesHere))).toEqual(["Marta Hollin"]);
    expect(names(filterEntries(book, npcs, { fields: [{ ...memberOf, value: "fac_t1de00" }] }, presencesHere)).sort()).toEqual(["Marta Hollin", "Voss"]);
    const hasMember = { key: "member-of", relationship: "to" as const, value: "npc_v0ss01" };
    expect(names(filterEntries(book, factions, { fields: [hasMember] }, presencesHere))).toEqual(["The Tide Choir"]);
    expect(fieldFiltersText(book, "faction", [hasMember])).toBe("Has member: Voss");
    expect(typeFieldFilters(book, "faction", [hasMember])).toEqual([hasMember]);
  });

  it("finds an entry by an entry it's linked to, by the link's name from its end", () => {
    const match = matchEntry(book.entities.find((e) => e.name === "Marta Hollin")!, "tide choir", { book });
    expect(match).toMatchObject({ where: "field", text: "Member of: The Tide Choir" });
    expect(matchEntry(book.entities.find((e) => e.name === "The Watch")!, "marta", { book })).toMatchObject({ text: "Has member: Marta Hollin" });
  });
});
