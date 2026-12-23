import { loadBook, type Book } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { describe, expect, it } from "vitest";
import { cardFacts } from "../src/bible/types.ts";

const campaign = await loadBook(nodeSource(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url).pathname));
const entry = (book: Book, name: string) => book.entities.find((e) => e.name === name)!;

describe("an index card's facts (#403)", () => {
  it("fills the room its card fields leave with its links, read where the card is, then its other names", () => {
    // Marta has no card fields: her membership at the end of the book, then her other name.
    expect(cardFacts(entry(campaign, "Marta Hollin"), campaign)).toEqual(["Member of The Tide Choir", "also Marta"]);
    expect(cardFacts(entry(campaign, "Marta Hollin"), campaign, campaign.pieces[0]!.id)).toEqual(["Member of The Watch", "also Marta"]);
    expect(cardFacts(entry(campaign, "The Tide Choir"), campaign)).toEqual(["Has member Marta Hollin", "Has member Voss"]);
  });

  it("leaves out a link written in its own fields, which its card fields already say", () => {
    // Not "Faction The Tide Choir" again; the member-of relationship is a link of its own (#408 is for that).
    const book = { ...campaign, entities: campaign.entities.map((e) => (e.name === "Voss" ? { ...e, fields: { faction: "fac_t1de00" } } : e)) };
    expect(cardFacts(entry(book, "Voss"), book)).toEqual(["The Tide Choir", "Member of The Tide Choir"]);
  });

  it("shows first a link whose field puts its reverse on cards (D29), as a card field, before other links", () => {
    const entityTypes = campaign.entityTypes.map((t) => (t.key === "faction" ? { ...t, fields: [...(t.fields ?? []), { key: "patrons", holds: "entries" as const, type: "npc", reverse: "Patron of", reverseCard: true }] } : t));
    const entities = campaign.entities.map((e) => (e.name === "The Watch" ? { ...e, fields: { patrons: ["npc_v0ss01"] } } : e));
    const book = { ...campaign, entityTypes, entities };
    expect(cardFacts(entry(book, "Voss"), book)).toEqual(["Patron of The Watch", "Member of The Tide Choir"]);
  });
});
