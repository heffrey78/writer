import { campaignFolds } from "./link-folds.ts";
import type { BookKind, FieldDef, StatusDef } from "@writer/core";

/** Prep as many game masters do it, then a place for what happened: a new session's first scene, Prep. */
const PREP = "## Strong start\n\n## Scenes\n\n## Secrets and clues\n\n## NPCs\n\n## Locations\n\n## Treasure\n\n## At the table\n";

const STATUSES: readonly StatusDef[] = [
  { key: "planned", label: "Planned", description: "An idea for a session", color: "GRAY" },
  { key: "prepped", label: "Prepped", description: "Ready to run", color: "BLUE" },
  { key: "played", label: "Played", description: "Run at the table", color: "GREEN" },
];

const PARTY: FieldDef = { key: "party", label: "Party", role: "playing", type: { kind: "entities", entityType: "pc" }, mentionAdds: true };

/** Who and what is in a scene (a session, before scenes). */
const IN_PLAY: readonly FieldDef[] = [
  { key: "npcs", label: "NPCs", role: "in it", type: { kind: "entities", entityType: "npc" }, mentionAdds: true, outline: { column: true, filter: true }, snapshot: true },
  { key: "locations", label: "Where", group: "Locations", role: "visited", type: { kind: "entities", entityType: "location" }, mentionAdds: true, lanes: true, marks: { present: "visited" } },
  { key: "factions", label: "Factions", role: "in play", type: { kind: "entities", entityType: "faction" }, mentionAdds: true },
  { key: "items", label: "Items", role: "in play", type: { kind: "entities", entityType: "item" }, mentionAdds: true },
  { key: "quests", label: "Quests", role: "advanced", type: { kind: "entities", entityType: "quest" }, mentionAdds: true, threads: true, lanes: true, outline: { column: true, filter: true }, snapshot: true },
  { key: "entities", label: "Also in it", role: "in it", type: { kind: "own-entities" }, mentionAdds: true },
];

/**
 * A tabletop campaign before its sessions held scenes (#6, #41): arcs of sessions, each a piece, its
 * prep before it and its notes after. A campaign written so is read as this until it's moved (D23).
 */
export const campaignSessions: BookKind = {
  key: "campaign",
  shape: "sessions",
  // An item says who owns it, and a quest who gave it, as their own fields do.
  linkSides: { owns: "to", gives: "to" },
  linkFolds: campaignFolds,
  nesting: [
    { type: "location", field: { key: "within", holds: "entry", type: "location", reverse: "Contains", card: true, nests: true } },
    { type: "faction", field: { key: "part_of", label: "Part of", holds: "entry", type: "faction", reverse: "Includes", card: true, nests: true } },
  ],
  moveOn: {
    label: "Move this campaign to sessions with scenes…",
    says: "Each session becomes a folder of scenes, with its words in a first scene, Prep. Its status, day and party stay the session's. Who and what is in it go to Prep, and so does everything that changed at the session. Every ID is kept. It's one change, which Undo takes back.",
    adding: "Add a scene…",
  },
  label: "Campaign",
  plural: "Campaigns",
  prefix: "cmp",
  levels: [{ key: "arc", label: "Arc", plural: "Arcs", article: "an", prefix: "arc", list: "arcs", titled: true }],
  piece: {
    key: "session",
    label: "Session",
    plural: "Sessions",
    prefix: "ses",
    list: "sessions",
    // Prep as many game masters do it, then a place for what happened.
    template: PREP,
    quickNote: { command: "Note from the table", title: "At the table" },
  },
  words: {
    content: { label: "Campaign", plural: "Campaigns" },
    codex: { label: "Codex", plural: "Codices" },
    entity: { label: "Entry", plural: "Entries", article: "an" },
    map: { label: "Campaign map", plural: "Campaign maps" },
    time: { label: "Campaign time", in: "in campaign time", order: "campaign-time order" },
    tasks: { label: "To-do", plural: "To do" },
    now: "Before the next session",
    next: "Later",
  },
  folders: { content: "sessions", codex: "codex", notes: "notes" },
  entityTypes: [
    {
      key: "npc",
      prefix: "npc",
      folder: "npcs",
      label: "NPC",
      plural: "NPCs",
      color: "1f77b4",
      builtin: true,
      is: "person",
      fields: [
        { key: "status", holds: "choice", options: ["alive", "dead", "missing", "unknown"], card: true, changes: true },
        { key: "faction", holds: "entry", type: "faction", card: true, changes: true },
        { key: "disposition", holds: "choice", options: ["friendly", "neutral", "hostile"], changes: true },
        { key: "location", holds: "entry", type: "location", changes: true },
        { key: "voice", holds: "text" },
      ],
    },
    {
      key: "pc",
      prefix: "pc",
      folder: "player-characters",
      label: "Player character",
      color: "17becf",
      builtin: true,
      is: "person",
      fields: [
        { key: "player", holds: "text", card: true },
        { key: "class", holds: "text", card: true },
        { key: "level", holds: "number", changes: true },
      ],
    },
    { key: "location", prefix: "loc", folder: "locations", label: "Location", color: "2ca02c", builtin: true, is: "place" },
    {
      key: "faction",
      prefix: "fac",
      folder: "factions",
      label: "Faction",
      color: "9467bd",
      builtin: true,
      fields: [
        { key: "leader", holds: "entry", type: "npc", card: true, changes: true },
        { key: "goal", holds: "long-text" },
      ],
    },
    {
      key: "item",
      prefix: "itm",
      folder: "items",
      label: "Item",
      color: "8c564b",
      builtin: true,
      fields: [
        // Held by anyone: an NPC, a player character, a faction.
        { key: "held_by", label: "Held by", holds: "entry", card: true, changes: true },
        { key: "location", holds: "entry", type: "location", changes: true },
      ],
    },
    {
      key: "quest",
      prefix: "qst",
      folder: "quests",
      label: "Quest",
      color: "d62728",
      builtin: true,
      fields: [
        { key: "status", holds: "choice", options: ["open", "done", "failed"], card: true, changes: true },
        { key: "given_by", label: "Given by", holds: "entry", type: "npc", card: true },
      ],
    },
    // The world's history (D31), and what happens away from the table.
    {
      key: "event",
      prefix: "evt",
      folder: "events",
      label: "Event",
      color: "ff7f0e",
      builtin: true,
      later: true,
      is: "happening",
      fields: [
        { key: "who", holds: "entries", type: ["npc", "pc", "faction"], reverse: "Part of", card: true, graph: false },
        { key: "where", holds: "entries", type: "location", reverse: "Happened here", card: true, graph: false },
        { key: "scene", label: "Played in", holds: "piece" },
      ],
    },
  ],
  statuses: STATUSES,
  fields: [PARTY, ...IN_PLAY],
  // The world's calendar under the session's title, then who and what is in it.
  modules: ["presence", "story-time", "mood-board"],
  sidebar: [
    { key: "prep", label: "Prep", pages: ["index", "notes", "outline", "pictures", "issues"] },
    { key: "world", label: "The world", pages: ["relationships", "story-map"] },
    { key: "look-back", label: "Look back", pages: ["progress", "compare"] },
  ],
  fieldOrder: ["when", "party", "npcs", "locations", "factions", "items", "quests", "entities"],
  // An NPC's stat block (a set's, #214): the monster's numbers, written once, shown on the NPC.
  borrows: [
    {
      field: "stat_block",
      label: "Stat block",
      of: "The stat block of",
      keys: ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma", "armor_class", "hit_points", "speed"],
    },
  ],
  // Who stands with whom: the factions are on the graph with the people.
  graphTypes: ["npc", "pc", "faction"],
  issueKinds: [
    { key: "loose-end", label: "Loose end", color: "fbca04", description: "A thread to pick up" },
    { key: "ruling", label: "Ruling", color: "0075ca", description: "A rules call to look up" },
    { key: "idea", label: "Idea", color: "a2eeef", description: "Something to try" },
  ],
};

/**
 * A tabletop campaign (#6, #197), as a game master plans and runs it: arcs of sessions, as a novel has
 * parts and chapters, and every word in a scene. A session has its status, its day in the world's
 * calendar and its party (D23); its scenes, the encounters and beats of a night's play, each have
 * their prep, who and what is in them, and their status. A new session starts with one scene, Prep.
 * The codex holds NPCs and player characters, locations, factions, items and quests. Quests are
 * threads through the scenes; relationships change at a scene, so the graph shows the campaign as it
 * moves. No dice or rules: Writer plans and remembers, the table plays.
 */
const { shape: _sessions, moveOn: _move, ...common } = campaignSessions;
export const campaign: BookKind = {
  ...common,
  levels: [
    { key: "arc", label: "Arc", plural: "Arcs", article: "an", prefix: "arc", list: "arcs", titled: true },
    {
      key: "session",
      label: "Session",
      plural: "Sessions",
      prefix: "ses",
      list: "sessions",
      titled: true,
      statuses: STATUSES,
      fields: [PARTY],
      // The world's calendar is the session's: its scenes are that night's.
      moduleFields: ["when"],
      // Prep as the game master writes it: an empty scene, not the headings of a whole night.
      firstPiece: { title: "Prep" },
      // The table sets the pace: a scene played, skipped, or put back for later.
      play: { label: "Run at the table", now: "Playing now", next: "Played: next scene", skip: "Skip it", done: "played", skipped: "skipped", back: "prepped" },
    },
  ],
  piece: {
    key: "scene",
    label: "Scene",
    plural: "Scenes",
    prefix: "scn",
    list: "scenes",
    quickNote: { command: "Note from the table", title: "At the table" },
  },
  statuses: [
    { key: "planned", label: "Planned", description: "An idea for a scene", color: "GRAY" },
    { key: "prepped", label: "Prepped", description: "Ready to run", color: "BLUE" },
    { key: "played", label: "Played", description: "Run at the table", color: "GREEN" },
    { key: "skipped", label: "Skipped", description: "Not played: kept for another session", color: "YELLOW" },
  ],
  fields: IN_PLAY,
  fieldOrder: ["npcs", "locations", "factions", "items", "quests", "entities"],
  before: campaignSessions,
};
