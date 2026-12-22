import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { borrowedBy, fieldGroups, fieldsOfType, kindByKey, lendersTo, knownSet, loadBook, manifestWithSet, memorySource, planSet, readmeWithSet, setsFor, validate } from "@writer/core";
import { describe, expect, it } from "vitest";
import { CLASSES, dnd5e, SPECIES } from "../src/dnd-5e.ts";

/** The D&D 5.5e set (#212): field names and choices from the SRD 5.2, written into a campaign's book.yaml as D18 declares fields. */

const SAMPLE = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
const files = (): Record<string, string> =>
  Object.fromEntries(
    readdirSync(SAMPLE, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && !e.parentPath.includes(".github"))
      .map((e) => {
        const path = join(e.parentPath, e.name);
        return [path.slice(SAMPLE.length + 1), readFileSync(path, "utf8")];
      }),
  );

describe("the D&D 5.5e set", () => {
  it("is the Campaign's, registered with the app's kinds", () => {
    expect(knownSet("dnd-5e")).toBe(dnd5e);
    expect(setsFor(kindByKey("campaign")).map((s) => s.key)).toEqual(["dnd-5e"]);
    expect(setsFor(kindByKey("novel"))).toEqual([]);
  });

  it("gives player characters, NPCs and a Monster type the fields a game master keeps", () => {
    const keys = (fs: readonly { key: string }[] | undefined) => (fs ?? []).map((f) => f.key);
    const six = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
    expect(keys(dnd5e.fields["pc"])).toEqual(["species", "class", "subclass", "level", "background", "alignment", "languages", ...six, "armor_class", "hit_points", "speed", "proficiencies"]);
    expect(keys(dnd5e.fields["npc"])).toEqual(["species", "alignment", "stat_block"]);
    const monster = dnd5e.types.find((t) => t.key === "monster")!;
    expect(keys(monster.fields)).toEqual(["size", "creature_type", "alignment", "challenge_rating", ...six, "armor_class", "hit_points", "speed", "senses", "languages", "traits", "actions"]);
    expect(dnd5e.fields["npc"]!.find((f) => f.key === "stat_block")).toMatchObject({ holds: "entry", type: "monster" });
    // Under the headings a game master expects: the six abilities in a row.
    expect(fieldGroups(dnd5e.fields["pc"]!).map((g) => [g.heading, g.fields.length])).toEqual([
      ["Character", 7],
      ["Abilities", 6],
      ["At the table", 4],
    ]);
  });

  it("offers the SRD 5.2's twelve classes and nine species as choices", () => {
    expect(CLASSES).toEqual(["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"]);
    expect(SPECIES).toEqual(["Dragonborn", "Dwarf", "Elf", "Gnome", "Goliath", "Halfling", "Human", "Orc", "Tiefling"]);
    const pc = dnd5e.fields["pc"]!;
    expect(pc.find((f) => f.key === "class")).toMatchObject({ holds: "choice", options: CLASSES });
    expect(pc.find((f) => f.key === "species")).toMatchObject({ holds: "choice", options: SPECIES });
  });

  it("works nothing out (D22), and ships no rules text: plain fields, the SRD's attribution", () => {
    const all = [...Object.values(dnd5e.fields).flat(), ...dnd5e.types.flatMap((t) => t.fields ?? [])];
    for (const f of all) expect(f.key, f.key).not.toMatch(/modifier|bonus|save|total|_mod$/);
    expect(new Set(all.map((f) => f.holds))).toEqual(new Set(["text", "long-text", "number", "choice", "entry"]));
    expect(dnd5e.attribution).toContain("System Reference Document 5.2");
    expect(dnd5e.attribution).toContain("Creative Commons Attribution 4.0 International License");
  });

  it("validates when written into a campaign's book.yaml, with the README's attribution", async () => {
    const book = await loadBook(memorySource(files()));
    const plan = planSet(dnd5e, book.entityTypes);
    const manifest = manifestWithSet(files()["book.yaml"]!, dnd5e, plan, (t) => book.entityTypes.find((x) => x.key === t)?.builtin ?? false);
    const readme = readmeWithSet(files()["README.md"]!, dnd5e)!;
    const source = memorySource({ ...files(), "book.yaml": manifest, "README.md": readme });
    expect((await validate(source)).diagnostics).toEqual([]);
    const after = await loadBook(source);
    expect(fieldsOfType(after, "monster").length).toBe(17);
    expect(fieldsOfType(after, "pc").map((f) => f.key).slice(0, 3)).toEqual(["player", "class", "level"]);
    expect(readme).toContain(`## D&D 5.5e\n\n${dnd5e.attribution}\n`);
    expect(readmeWithSet(readme, dnd5e)).toBeUndefined();
  });
});

describe("a set added twice", () => {
  it("adds nothing the second time, and finds nothing of its own written differently", async () => {
    const book = await loadBook(memorySource(files()));
    const builtin = (t: string) => book.entityTypes.find((x) => x.key === t)?.builtin ?? false;
    const once = manifestWithSet(files()["book.yaml"]!, dnd5e, planSet(dnd5e, book.entityTypes, ["pc.class", "pc.level"]), builtin);
    const after = await loadBook(memorySource({ ...files(), "book.yaml": once }));
    const again = planSet(dnd5e, after.entityTypes);
    expect(again.types.map((t) => [t.type, t.added, t.adds.length, t.differs.map((d) => d.key)])).toEqual([
      ["pc", false, 0, []],
      ["npc", false, 0, []],
      ["monster", false, 0, []],
    ]);
    expect(manifestWithSet(once, dnd5e, again, builtin)).toBe(once);
  });
});

describe("an NPC on a stat block (#214)", () => {
  const withSet = async (extra: Record<string, string> = {}) => {
    const book = await loadBook(memorySource(files()));
    const manifest = manifestWithSet(files()["book.yaml"]!, dnd5e, planSet(dnd5e, book.entityTypes), (t) => book.entityTypes.find((x) => x.key === t)?.builtin ?? false);
    return memorySource({ ...files(), "book.yaml": manifest, ...extra });
  };
  const CAPTAIN = "---\nid: mon_bc0001\nname: Bandit Captain\nfields:\n  strength: 15\n  dexterity: 16\n  armor_class: 15\n  hit_points: 52\n  speed: 30 ft.\n  traits: Leader of thieves.\n---\n";
  const VOSS = "codex/npcs/voss.md";
  const onIt = (text: string) => text.replace("summary: Choirmaster of the Tide Choir.\n", "summary: Choirmaster of the Tide Choir.\nfields:\n  stat_block: mon_bc0001\n");

  it("shows its stat block's numbers, marked as the monster's, and the monster lists it", async () => {
    const source = await withSet({ "codex/monsters/bandit-captain.md": CAPTAIN, [VOSS]: onIt(files()[VOSS]!) });
    expect((await validate(source)).diagnostics).toEqual([]);
    const book = await loadBook(source);
    const voss = book.entities.find((e) => e.id === "npc_v0ss01")!;
    const [b] = borrowedBy(book, voss);
    expect(b!.from.name).toBe("Bandit Captain");
    expect(b!.label).toBe("Stat block");
    // Only the numbers the kind lends, those the monster has, in the monster's order: not its traits.
    expect(b!.fields.filter((f) => f.value !== undefined).map((f) => [f.def.key, f.value])).toEqual([
      ["strength", 15],
      ["dexterity", 16],
      ["armor_class", 15],
      ["hit_points", 52],
      ["speed", "30 ft."],
    ]);
    const captain = book.entities.find((e) => e.id === "mon_bc0001")!;
    expect(lendersTo(book, captain).map((l) => [l.of, l.entries.map((e) => e.name)])).toEqual([["The stat block of", ["Voss"]]]);
    // An NPC on none borrows nothing; a novel's kind lends nothing.
    expect(borrowedBy(book, book.entities.find((e) => e.id === "npc_ma7ra1")!)).toEqual([]);
  });
});
