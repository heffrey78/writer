import type { EntryFieldDef, TypeSet } from "@writer/core";

/*
 * Dungeons & Dragons 5.5e (#196, #212), from the System Reference Document 5.2: the fields a game
 * master keeps on player characters, NPCs and monsters, with the SRD's classes, species and other
 * choices as options. Field names and choices only: no stat blocks, no rules text. Nothing is worked
 * out (D22): a modifier or a bonus is the game master's to write.
 */

/** The SRD 5.2's twelve classes. */
export const CLASSES = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"] as const;
/** Its nine species. */
export const SPECIES = ["Dragonborn", "Dwarf", "Elf", "Gnome", "Goliath", "Halfling", "Human", "Orc", "Tiefling"] as const;
const ALIGNMENTS = ["Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "Neutral", "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil"] as const;
const SIZES = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"] as const;
const CREATURE_TYPES = ["Aberration", "Beast", "Celestial", "Construct", "Dragon", "Elemental", "Fey", "Fiend", "Giant", "Humanoid", "Monstrosity", "Ooze", "Plant", "Undead"] as const;

/** The six abilities, as numbers in a row under one heading. */
const abilities: readonly EntryFieldDef[] = [
  ["strength", "STR"],
  ["dexterity", "DEX"],
  ["constitution", "CON"],
  ["intelligence", "INT"],
  ["wisdom", "WIS"],
  ["charisma", "CHA"],
].map(([key, label]) => ({ key: key!, label: label!, holds: "number", heading: "Abilities" }));

export const dnd5e: TypeSet = {
  key: "dnd-5e",
  label: "D&D 5.5e",
  kind: "campaign",
  description: "Player characters, NPCs and monsters with the fields of the System Reference Document 5.2: species, class, abilities, armor class, hit points and more.",
  fields: {
    pc: [
      { key: "species", holds: "choice", options: SPECIES, card: true, heading: "Character" },
      { key: "class", holds: "choice", options: CLASSES, card: true, heading: "Character" },
      { key: "subclass", holds: "text", heading: "Character" },
      { key: "level", holds: "number", changes: true, heading: "Character" },
      { key: "background", holds: "text", heading: "Character" },
      { key: "alignment", holds: "choice", options: ALIGNMENTS, heading: "Character" },
      { key: "languages", holds: "text", heading: "Character" },
      ...abilities,
      { key: "armor_class", label: "Armor class", holds: "number", heading: "At the table" },
      { key: "hit_points", label: "Hit points (max)", holds: "number", changes: true, heading: "At the table" },
      { key: "speed", holds: "text", heading: "At the table" },
      { key: "proficiencies", holds: "long-text", heading: "At the table" },
    ],
    npc: [
      { key: "species", holds: "choice", options: SPECIES },
      { key: "alignment", holds: "choice", options: ALIGNMENTS },
      // Its numbers are a monster's: written once, on the monster (#214).
      { key: "stat_block", label: "Stat block", holds: "entry", type: "monster" },
    ],
  },
  types: [
    {
      key: "monster",
      prefix: "mon",
      folder: "monsters",
      label: "Monster",
      color: "e377c2",
      fields: [
        { key: "size", holds: "choice", options: SIZES, card: true },
        { key: "creature_type", label: "Creature type", holds: "choice", options: CREATURE_TYPES, card: true },
        { key: "alignment", holds: "choice", options: [...ALIGNMENTS, "Unaligned"] },
        { key: "challenge_rating", label: "Challenge rating", holds: "text" },
        ...abilities,
        { key: "armor_class", label: "Armor class", holds: "number", heading: "At the table" },
        { key: "hit_points", label: "Hit points", holds: "number", heading: "At the table" },
        { key: "speed", holds: "text", heading: "At the table" },
        { key: "senses", holds: "text", heading: "At the table" },
        { key: "languages", holds: "text", heading: "At the table" },
        { key: "traits", label: "Traits", holds: "long-text", heading: "Traits and actions" },
        { key: "actions", label: "Actions", holds: "long-text", heading: "Traits and actions" },
      ],
    },
  ],
  attribution:
    "This work includes material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.",
};
