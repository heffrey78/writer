import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { nodeSource } from "@writer/core/node";
import { linkKinds, loadBook, validateBook } from "@writer/core";

/*
 * The kinds' default links (D29, #440), as a new book has them: declared in each template's book.yaml
 * (`entity_fields`, which stands in place of the kind's own fields), so a book made before phase 2
 * keeps the kind's older fields and names. Each fact is said once: no relationship types, no store of
 * relationships, and none of the older fields that said the same thing.
 */

const template = (kind: string) => fileURLToPath(new URL(`../../../templates/${kind}`, import.meta.url));

/** A book's kinds of link, each as `label / reverse` (or `label (both ways)`), with where it's declared. */
async function links(kind: string) {
  const book = await loadBook(nodeSource(template(kind)));
  expect(validateBook(book).filter((d) => d.severity === "error" || d.severity === "warning")).toEqual([]);
  expect(book.relationshipTypes).toEqual([]);
  expect(book.relationships).toEqual([]);
  return { book, kinds: linkKinds(book).map((k) => `${k.key}: ${k.symmetric ? `${k.label} (both ways)` : `${k.label} / ${k.reverse}`}`).sort() };
}

describe("a new book's kinds of link", () => {
  it("Campaign: factions with a role, location, held by, given by, serves, allied and rival; no NPC faction, faction leader or member-of", async () => {
    const { book, kinds } = await links("campaign");
    expect(kinds).toEqual([
      "*.allied: Allied with (both ways)",
      "*.rival: Rival of (both ways)",
      "event.where: Where / Happened here",
      "event.who: Who / Part of",
      "faction.part_of: Part of / Includes",
      "item.held_by: Held by / Holds",
      "item.location: Location / Here",
      "location.within: Within / Contains",
      "npc.factions: Factions / Members",
      "npc.location: Location / Here",
      "npc.serves: Serves / Served by",
      "pc.factions: Factions / Members",
      "quest.given_by: Given by / Gives",
    ]);
    const fields = (type: string) => book.entityTypes.find((t) => t.key === type)!.fields!.map((f) => f.key);
    expect(fields("npc")).not.toContain("faction");
    expect(fields("faction")).not.toContain("leader");
    expect(book.entityTypes.find((t) => t.key === "npc")!.fields!.find((f) => f.key === "factions")!.item!.find((p) => p.key === "role")).toMatchObject({ values: ["leader", "member", "agent"] });
    // Two-way links connect NPCs, PCs and factions, each declaring them.
    for (const type of ["npc", "pc", "faction"]) expect(fields(type)).toEqual(expect.arrayContaining(["allied", "rival"]));
  });

  it("Journal: home, and family, friend and works with both ways; no lives-in", async () => {
    expect((await links("journal")).kinds).toEqual(["*.family: Family of (both ways)", "*.friend: Friend of (both ways)", "*.works_with: Works with (both ways)", "person.home: Home / Home of", "place.within: Within / Contains"]);
  });

  it("Novel: family, partner, friend, ally and rival both ways, parent, mentor and loves; explores from a character or a plotline; a location's region still text, no located-in", async () => {
    const { book, kinds } = await links("novel");
    expect(kinds).toEqual([
      "*.ally: Allied with (both ways)",
      "*.family: Family of (both ways)",
      "*.friend: Friend of (both ways)",
      "*.partner: Partner of (both ways)",
      "*.rival: Rival of (both ways)",
      "character.explores: Explores / Explored by",
      "character.loves: Loves / Loved by",
      "character.mentor: Mentor of / Mentee of",
      "character.parent: Parent of / Child of",
      "event.characters: Who / Part of",
      "event.locations: Where / Happened here",
      "event.plotlines: Plotlines / Events",
      "location.within: Within / Contains",
      "plotline.explores: Explores / Explored by",
    ]);
    expect(book.entityTypes.find((t) => t.key === "location")!.fields!.find((f) => f.key === "region")!.holds).toBe("text");
  });

  it("Non-fiction: a source's authors, a person's coined and argues, influenced from a person or a source, a claim's supports and contradicts, a concept's builds on", async () => {
    expect((await links("nonfiction")).kinds).toEqual([
      "*.contradicts: Contradicts (both ways)",
      "claim.supports: Supports / Supported by",
      "concept.builds_on: Builds on / Built on by",
      "concept.narrower_than: Narrower than / Broader than",
      "person.argues: Argues / Argued by",
      "person.coined: Coined / Coined by",
      "person.influenced: Influenced / Influenced by",
      "source.authors: Authors / Author of",
      "source.influenced: Influenced / Influenced by",
    ]);
  });

  it("Recipe book: an ingredient's swaps, either way", async () => {
    expect((await links("recipes")).kinds).toEqual(["*.swap: Swap for (both ways)"]);
  });

  it("nests what each kind nests (D30): places, a campaign's factions and non-fiction's concepts, and nothing else", async () => {
    const nesting = async (kind: string) => (await links(kind)).book.entityTypes.flatMap((t) => (t.fields ?? []).filter((f) => f.nests).map((f) => `${t.key}.${f.key}`));
    expect(await nesting("novel")).toEqual(["location.within"]);
    expect(await nesting("campaign")).toEqual(["location.within", "faction.part_of"]);
    expect(await nesting("journal")).toEqual(["place.within"]);
    expect(await nesting("nonfiction")).toEqual(["concept.narrower_than"]);
    expect(await nesting("recipes")).toEqual([]);
  });

  it("nests by the field its kind offers a book from before (#465), declared alike", async () => {
    for (const kind of ["novel", "campaign", "journal", "nonfiction"]) {
      const { book } = await links(kind);
      expect(book.kind.nesting!.map((n) => [n.type, n.field])).toEqual(book.entityTypes.flatMap((t) => (t.fields ?? []).filter((f) => f.nests).map((f) => [t.key, f])));
    }
  });
});
