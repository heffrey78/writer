import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fieldsAt, idsIn, itemId, listOf, loadBook, relationshipsAt, type Book, type Entity, type FieldChange, type FieldValue } from "../src/index.ts";
import { bookLinks, linkKinds, linksAt, linksOf, linkStyle, linkText } from "../src/links.ts";
import { nodeSource } from "../src/node.ts";
import "./kinds.ts";

const sample = (name: string) => loadBook(nodeSource(fileURLToPath(new URL(`../../../packages/core/test/fixtures/format-3/${name}/`, import.meta.url))));
const campaign = await sample("sample-campaign");
const novel = await sample("sample-novel");

const MARTA = "npc_ma7ra1";
const VOSS = "npc_v0ss01";
const CHOIR = "fac_t1de00";
const WATCH = "fac_watch0";
const [S1, S2] = [campaign.pieces[0]!.id, "scn_tw0002"];

/** The sample campaign with some entries' fields and changes as given, and its faction type declaring `members`. */
function withFields(book: Book, set: Record<string, { fields?: Record<string, FieldValue>; changes?: FieldChange[] }>): Book {
  const entityTypes = book.entityTypes.map((t) =>
    t.key === "faction" ? { ...t, fields: [...(t.fields ?? []), { key: "members", holds: "entries" as const, type: "npc", reverse: "Member of", item: [{ key: "role", label: "Role", kind: "choice" as const, values: ["leader", "member"] }] }] } : t,
  );
  const entities = book.entities.map((e): Entity => (set[e.id] ? { ...e, fields: { ...e.fields, ...set[e.id]!.fields }, ...(set[e.id]!.changes ? { changes: set[e.id]!.changes } : {}) } : e));
  return { ...book, entityTypes, entities };
}

describe("links read from relationships", () => {
  it("are the book's relationships, each with its type's names from both ends", () => {
    const marta = linksOf(campaign, MARTA);
    expect(marta.map((l) => [l.label, l.other, l.link.since, l.link.until])).toEqual([
      ["Member of", WATCH, undefined, S2],
      ["Member of", CHOIR, S2, undefined],
    ]);
    expect(linksOf(campaign, CHOIR).map((l) => l.label)).toEqual(["Has member", "Has member"]);
    expect(linkText(campaign, marta[1]!.link)).toBe("Marta Hollin: Member of The Tide Choir");
    expect(linkText(campaign, marta[1]!.link, CHOIR)).toBe("The Tide Choir: Has member Marta Hollin");
  });

  it("hold at a piece as relationshipsAt says, for every piece of the sample novel", () => {
    for (const p of novel.pieces) expect(linksAt(novel, p.id).filter((l) => l.relationship).map((l) => l.id).sort()).toEqual(relationshipsAt(novel, p.id).map((r) => r.id).sort());
  });

  it("at the start are those without a since, at the end those without an until", () => {
    expect(linksAt(campaign, { start: true }).filter((l) => l.from === MARTA).map((l) => l.to)).toEqual([WATCH]);
    expect(linksAt(campaign, { end: true }).filter((l) => l.from === MARTA).map((l) => l.to)).toEqual([CHOIR]);
  });
});

describe("links read from fields", () => {
  it("are an entry field's entry and an entries field's items, with their details, read from both ends", () => {
    const book = withFields(campaign, { [CHOIR]: { fields: { members: [{ id: VOSS, role: "leader" }, MARTA] } }, [MARTA]: { fields: { faction: WATCH } } });
    const choir = linksOf(book, CHOIR).filter((l) => l.link.field);
    expect(choir.map((l) => [l.label, l.other, l.link.details])).toEqual([
      ["Members", VOSS, " (leader)"],
      ["Members", MARTA, ""],
    ]);
    // Said twice: the sample's member-of relationship, and the faction's members (the overlap #408 is for).
    expect(linksOf(book, VOSS).map((l) => [l.label, Boolean(l.link.field)])).toEqual([
      ["Member of", false],
      ["Member of", true],
    ]);
    expect(linksOf(book, WATCH).filter((l) => l.link.field).map((l) => [l.label, l.other])).toEqual([["NPCs · Faction", MARTA]]);
    expect(linkText(book, choir[0]!.link, VOSS)).toBe("Voss: Member of The Tide Choir (leader)");
  });

  it("follow a field's changes: Marta's faction is the Watch until session 2, then the Choir", () => {
    const book = withFields(campaign, { [MARTA]: { fields: { faction: WATCH }, changes: [{ field: "faction", value: CHOIR, since: S2 }] } });
    expect(linksOf(book, MARTA).filter((l) => l.link.field).map((l) => [l.other, l.link.since, l.link.until])).toEqual([
      [WATCH, undefined, S2],
      [CHOIR, S2, undefined],
    ]);
    expect(linksAt(book, S1).filter((l) => l.field && l.from === MARTA).map((l) => l.to)).toEqual([WATCH]);
    expect(linksAt(book, S2).filter((l) => l.field && l.from === MARTA).map((l) => l.to)).toEqual([CHOIR]);
  });

  it("split where an item's details change, and end where a change takes the field off", () => {
    const book = withFields(campaign, {
      [CHOIR]: { fields: { members: [VOSS] }, changes: [{ field: "members", value: [{ id: VOSS, role: "leader" }], since: S2 }] },
      [MARTA]: { fields: { faction: CHOIR }, changes: [{ field: "faction", value: null, since: S2 }] },
    });
    expect(linksOf(book, VOSS).filter((l) => l.link.field).map((l) => [l.link.details, l.link.since, l.link.until])).toEqual([
      ["", undefined, S2],
      [" (leader)", S2, undefined],
    ]);
    expect(linksOf(book, MARTA).filter((l) => l.link.field).map((l) => [l.other, l.link.until])).toEqual([[CHOIR, S2]]);
  });

  it("leave out a field whose entry lends its values, and entries the book doesn't have", () => {
    const book = withFields(campaign, { [MARTA]: { fields: { faction: "fac_n0ne00" } } });
    expect(linksOf(book, MARTA).filter((l) => l.link.field)).toEqual([]);
    expect(linkKinds(campaign).some((k) => k.key === "npc.stat_block")).toBe(false);
  });

  it("are the same at every piece as the fields fieldsAt reads there", () => {
    const pieces = campaign.pieces.map((p) => p.id);
    const value = fc.oneof(fc.constant(null), fc.subarray([WATCH, CHOIR], { minLength: 0 }), fc.constantFrom(WATCH, CHOIR));
    const change = fc.record({ value, since: fc.constantFrom(...pieces, "scn_g0ne00") });
    fc.assert(
      fc.property(fc.option(fc.constantFrom(WATCH, CHOIR), { nil: undefined }), fc.array(change, { maxLength: 6 }), (start, changes) => {
        const book = withFields(campaign, { [MARTA]: { ...(start ? { fields: { faction: start } } : {}), changes: changes.map((c) => ({ field: "faction", ...c })) as FieldChange[] } });
        const marta = book.entities.find((e) => e.id === MARTA)!;
        for (const at of pieces) {
          const read = linksAt(book, at).filter((l) => l.field && l.from === MARTA).map((l) => l.to).sort();
          const want = [...new Set(listOf(fieldsAt(book, marta, at).fields["faction"]).map((x) => itemId(x)!))].sort();
          expect(read).toEqual(want);
        }
        expect(linksAt(book, { end: true }).filter((l) => l.field && l.from === MARTA).map((l) => l.to).sort()).toEqual([...new Set(idsIn(fieldsAt(book, marta).fields["faction"]))].sort());
      }),
    );
  });
});

describe("kinds of link", () => {
  it("are the relationship types, then the types' link fields, each styled", () => {
    const kinds = linkKinds(campaign);
    expect(kinds.filter((k) => k.relationship).map((k) => k.key)).toEqual(campaign.relationshipTypes.map((t) => t.key));
    expect(kinds.find((k) => k.key === "npc.faction")).toMatchObject({ label: "Faction", reverse: "NPCs · Faction", title: "NPC · Faction" });
    expect(linkStyle(campaign, "rival")).toEqual({ slot: "series-2", line: "solid" });
    expect(linkStyle(campaign, "npc.faction").line).toBe("solid");
  });

  it("are worked out once per book", () => {
    expect(bookLinks(campaign)).toBe(bookLinks(campaign));
  });
});
