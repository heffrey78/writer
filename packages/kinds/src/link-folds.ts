import type { EntryFieldDef, LinkFolds } from "@writer/core";

/*
 * Each kind's default link fields, as its template's book.yaml declares them (#440), and what the move
 * to links folds into them (#442): a relationship type, or a field the kind had before, that says the
 * same thing. A test holds these to the templates.
 */

const both = (key: string, label: string, type: string | string[]): EntryFieldDef => ({ key, label, holds: "entries", type, symmetric: true });
const sameKey = (keys: string[]) => keys.map((k) => ({ relationship: k, into: k.replace(/-/g, "_") }));

const factions = (card: boolean): EntryFieldDef => ({
  key: "factions",
  holds: "entries",
  type: "faction",
  reverse: "Members",
  ...(card ? { reverseCard: true, card: true } : {}),
  item: [{ key: "role", label: "Role", kind: "choice", values: ["leader", "member", "agent"] }],
});
const people = ["npc", "pc", "faction"];

export const campaignFolds: LinkFolds = {
  fields: {
    npc: [
      factions(true),
      { key: "location", holds: "entry", type: "location", reverse: "Here", changes: true },
      { key: "serves", holds: "entries", type: ["npc", "faction"], reverse: "Served by" },
      both("allied", "Allied with", people),
      both("rival", "Rival of", people),
    ],
    pc: [factions(false), both("allied", "Allied with", people), both("rival", "Rival of", people)],
    faction: [both("allied", "Allied with", people), both("rival", "Rival of", people)],
    item: [
      { key: "held_by", label: "Held by", holds: "entry", reverse: "Holds", card: true, changes: true },
      { key: "location", holds: "entry", type: "location", reverse: "Here", changes: true },
    ],
    quest: [{ key: "given_by", label: "Given by", holds: "entry", type: "npc", reverse: "Gives", card: true }],
  },
  folds: [
    { relationship: "member-of", into: "factions" },
    { field: { type: "npc", key: "faction" }, into: "factions" },
    // A faction's leader is a member of it, whose role is leader: written in the leader's own file.
    { field: { type: "faction", key: "leader" }, into: "factions", side: "to", role: { key: "role", value: "leader" } },
    { relationship: "serves", into: "serves" },
    { relationship: "owns", into: "held_by", side: "to" },
    { field: { type: "item", key: "held_by" }, into: "held_by" },
    { relationship: "located-in", into: "location" },
    { field: { type: "npc", key: "location" }, into: "location" },
    { field: { type: "item", key: "location" }, into: "location" },
    { relationship: "gives", into: "given_by", side: "to" },
    { field: { type: "quest", key: "given_by" }, into: "given_by" },
    ...sameKey(["allied", "rival"]),
  ],
};

export const journalFolds: LinkFolds = {
  fields: {
    person: [
      { key: "home", holds: "entry", type: "place", reverse: "Home of", card: true, changes: true },
      both("family", "Family of", "person"),
      both("friend", "Friend of", "person"),
      both("works_with", "Works with", "person"),
    ],
  },
  folds: [{ relationship: "lives-in", into: "home" }, { field: { type: "person", key: "home" }, into: "home" }, ...sameKey(["family", "friend", "works-with"])],
};

export const novelFolds: LinkFolds = {
  fields: {
    character: [
      both("family", "Family of", "character"),
      both("partner", "Partner of", "character"),
      both("friend", "Friend of", "character"),
      both("ally", "Allied with", "character"),
      both("rival", "Rival of", "character"),
      { key: "parent", label: "Parent of", holds: "entries", type: "character", reverse: "Child of" },
      { key: "mentor", label: "Mentor of", holds: "entries", type: "character", reverse: "Mentee of" },
      { key: "loves", holds: "entries", type: "character", reverse: "Loved by" },
      { key: "explores", holds: "entries", type: "theme", reverse: "Explored by" },
    ],
    plotline: [{ key: "explores", holds: "entries", type: "theme", reverse: "Explored by" }],
  },
  folds: sameKey(["family", "partner", "friend", "ally", "rival", "parent", "mentor", "loves", "explores"]),
};

export const nonfictionFolds: LinkFolds = {
  fields: {
    source: [
      { key: "authors", holds: "entries", type: "person", reverse: "Author of", card: true },
      { key: "influenced", holds: "entries", type: ["person", "source"], reverse: "Influenced by" },
    ],
    person: [
      { key: "coined", holds: "entries", type: "concept", reverse: "Coined by" },
      { key: "argues", holds: "entries", type: "claim", reverse: "Argued by" },
      { key: "influenced", holds: "entries", type: ["person", "source"], reverse: "Influenced by" },
    ],
    claim: [
      { key: "supports", holds: "entries", type: "claim", reverse: "Supported by" },
      { key: "contradicts", label: "Contradicts", holds: "entries", type: "claim", symmetric: true },
    ],
    concept: [{ key: "builds_on", label: "Builds on", holds: "entries", type: "concept", reverse: "Built on by" }],
  },
  folds: sameKey(["builds-on", "coined", "argues", "supports", "contradicts", "influenced"]),
};
