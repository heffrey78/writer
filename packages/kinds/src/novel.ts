import { novelFolds } from "./link-folds.ts";
import type { BookKind } from "@writer/core";

/** A novel: parts (if it has them), chapters and scenes, with a story bible: the kind Writer began with. */
const base: BookKind = {
  key: "novel",
  linkFolds: novelFolds,
  nesting: [{ type: "location", field: { key: "within", holds: "entry", type: "location", reverse: "Contains", card: true, nests: true } }],
  label: "Novel",
  plural: "Novels",
  prefix: "nv",
  levels: [
    { key: "part", label: "Part", plural: "Parts", prefix: "pt", list: "parts", optional: true, titled: true },
    { key: "chapter", label: "Chapter", plural: "Chapters", prefix: "ch", list: "chapters" },
  ],
  piece: { key: "scene", label: "Scene", plural: "Scenes", prefix: "sc", list: "scenes" },
  words: {
    content: { label: "Manuscript", plural: "Manuscripts" },
    codex: { label: "Story bible", plural: "Story bibles", short: "Bible" },
    entity: { label: "Entry", plural: "Entries", article: "an" },
    map: { label: "Story map", plural: "Story maps" },
    time: { label: "Story time", in: "in story time", order: "story-time order", flashback: "flashback" },
    subject: "story",
  },
  folders: { content: "manuscript", codex: "bible", notes: "notes" },
  // On a phone, after the manuscript: its outline, the notes and the story bible.
  bar: ["outline", "notes", "index"],
  entityTypes: [
    {
      key: "character",
      prefix: "char",
      folder: "characters",
      label: "Character",
      color: "1f77b4",
      builtin: true,
      is: "person",
      fields: [
        { key: "age", holds: "number", card: true },
        { key: "occupation", holds: "text", card: true },
        { key: "appearance", holds: "long-text" },
        { key: "wants", holds: "long-text" },
        { key: "fears", holds: "long-text" },
      ],
    },
    {
      key: "location",
      prefix: "loc",
      folder: "locations",
      label: "Location",
      color: "2ca02c",
      builtin: true,
      is: "place",
      fields: [
        { key: "region", holds: "text", card: true },
        { key: "kind_of_place", holds: "text", card: true },
      ],
    },
    { key: "theme", prefix: "theme", folder: "themes", label: "Theme", color: "9467bd", builtin: true },
    // What happens off the page (D31): backstory, and between the scenes. Who and where aren't drawn on
    // the graph, where every event would be a hub of its own.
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
        { key: "characters", label: "Who", holds: "entries", type: "character", reverse: "Part of", card: true, graph: false },
        { key: "locations", label: "Where", holds: "entries", type: "location", reverse: "Happened here", card: true, graph: false },
        { key: "plotlines", holds: "entries", type: "plotline", reverse: "Events", graph: false },
        { key: "scene", label: "Written as", holds: "piece" },
      ],
    },
  ],
  statuses: [
    { key: "idea", label: "Idea", description: "A scene not yet planned", color: "GRAY" },
    { key: "outlined", label: "Outlined", description: "Planned, not yet written", color: "BLUE" },
    { key: "drafted", label: "Drafted", description: "Written in a first draft", color: "YELLOW" },
    { key: "revised", label: "Revised", description: "Rewritten after a draft", color: "ORANGE" },
    { key: "final", label: "Final", description: "Done", color: "GREEN" },
  ],
  fields: [
    { key: "locations", label: "Where", group: "Locations", role: "set here", type: { kind: "entities", entityType: "location" }, mentionAdds: true, lanes: true, marks: { present: "set here" } },
    { key: "characters", label: "Characters", role: "present", type: { kind: "entities", entityType: "character" }, mentionAdds: true, outline: { column: true, filter: true }, snapshot: true },
    { key: "entities", label: "Also in it", role: "present", type: { kind: "own-entities" }, mentionAdds: true },
    {
      key: "themes",
      label: "Themes",
      role: "theme",
      snapshot: true,
      marks: { carries: "strongly", present: "present" },
      type: {
        kind: "entities",
        entityType: "theme",
        item: [
          { key: "strength", label: "Strength", kind: "scale", min: 1, max: 3, labels: { "1": "faint", "2": "medium", "3": "strong" }, options: { "1": "1 (faint)", "2": "2", "3": "3 (strong)" } },
          { key: "note", label: "Note", kind: "text", onCard: false },
        ],
      },
    },
  ],
  // Its modules' fields and types where they've always been: point of view first on the card, when
  // after the characters and plotlines after it, the plotline type after locations.
  modules: ["point-of-view", "plotlines", "presence", "story-time", "drafting-board", "manuscript-format", "to-journal", "mood-board"],
  compileLayout: "manuscript",
  fieldOrder: ["pov", "locations", "characters", "when", "plotlines", "entities", "themes"],
  entityTypeOrder: ["character", "location", "plotline", "theme", "event"],
  issueKinds: [
    { key: "plot-hole", label: "Plot hole", color: "d73a4a", description: "Something in the story that can't happen" },
    { key: "continuity", label: "Continuity", color: "fbca04", description: "Facts that don't agree" },
    { key: "research", label: "Research", color: "0075ca", description: "Something to look up" },
    { key: "idea", label: "Idea", color: "a2eeef", description: "Something to try" },
    { key: "revision", label: "Revision", color: "7057ff", description: "Something to rewrite" },
  ],
};

const { entityTypes, modules, ...rest } = base;

/**
 * A novel whose off-page events are files of their own, not entries (before D31): read so until the
 * writer moves them. Off-page events come before story time, so the event a scene dramatizes is said
 * before how it sits in time.
 */
export const novelEventFiles: BookKind = {
  ...rest,
  shape: "event-files",
  entityTypes: entityTypes.filter((t) => t.key !== "event"),
  modules: modules!.flatMap((m) => (m === "story-time" ? ["off-page-events", m] : [m])),
  moveOn: {
    label: "Move the off-page events into the story bible…",
    says: "Each off-page event becomes an entry of the type Event, with its title, time, people, places, plotlines and the scene it was written as. A note of one line becomes its summary, and a longer one a note of yours that mentions it. Every mention still works. Earlier copies of Writer won't read them as events: update Writer wherever you write. It's one change, which Undo takes back.",
    done: "Moved: the off-page events are entries in the story bible now, under Events.",
  },
};

export const novel: BookKind = { ...base, before: novelEventFiles };
