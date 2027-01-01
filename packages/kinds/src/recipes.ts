import type { BookKind } from "@writer/core";

/**
 * A recipe book (#490): chapters of recipes, with an index of the ingredients they use and the sources
 * they came from. A recipe is its text (D34): the list under Ingredients and the steps under Method,
 * the headings a new one starts with. What it makes and how long it takes are lines of text on its
 * card. Presence shows which recipes use an ingredient, cooking runs a recipe at the stove, and
 * boards plan a meal (#520). No dates of a story: story time isn't one of its modules.
 */
export const recipes: BookKind = {
  key: "recipes",
  label: "Recipe book",
  plural: "Recipe books",
  prefix: "rb",
  levels: [{ key: "chapter", label: "Chapter", plural: "Chapters", prefix: "ch", list: "chapters", titled: true }],
  // A recipe's title is its heading in the compiled book.
  piece: { key: "recipe", label: "Recipe", plural: "Recipes", prefix: "rcp", list: "recipes", headed: true, template: "## Ingredients\n\n## Method\n" },
  words: {
    board: "A board holds recipes, notes, pictures and entries, placed where you want them: one for a dinner, a party or a week of meals.",
    content: { label: "Recipes", plural: "Recipes" },
    codex: { label: "Index", plural: "Indexes", article: "an" },
    entity: { label: "Entry", plural: "Entries", article: "an" },
    map: { label: "Recipe map", plural: "Recipe maps" },
    subject: "book",
    tasks: { label: "To-do", plural: "To do" },
  },
  folders: { content: "recipes", codex: "index", notes: "notes" },
  entityTypes: [
    {
      key: "ingredient",
      prefix: "ing",
      folder: "ingredients",
      label: "Ingredient",
      color: "2ca02c",
      builtin: true,
      fields: [
        { key: "season", holds: "text", card: true },
        { key: "swap", label: "Swap for", holds: "entries", type: "ingredient", symmetric: true, card: true },
      ],
    },
    {
      key: "source",
      prefix: "src",
      folder: "sources",
      label: "Source",
      color: "8c564b",
      builtin: true,
      fields: [
        { key: "by", holds: "text", card: true },
        { key: "url", label: "URL", holds: "text" },
      ],
    },
  ],
  statuses: [
    { key: "to-try", label: "To try", description: "Not cooked yet", color: "GRAY" },
    { key: "adjusting", label: "Adjusting", description: "Cooked, and still being changed", color: "YELLOW" },
    { key: "keeper", label: "Keeper", description: "Right as it is", color: "GREEN" },
  ],
  fields: [
    { key: "makes", label: "Makes", type: { kind: "text" }, outline: { column: true } },
    { key: "takes", label: "Takes", type: { kind: "text" }, outline: { column: true } },
    { key: "ingredients", label: "Ingredients", role: "used in it", type: { kind: "entities", entityType: "ingredient" }, mentionAdds: true, outline: { filter: true }, snapshot: true },
    { key: "sources", label: "Sources", role: "where it's from", type: { kind: "entities", entityType: "source" }, mentionAdds: true, outline: { column: true, filter: true } },
    { key: "entities", label: "Also in it", role: "in it", type: { kind: "own-entities" }, mentionAdds: true },
  ],
  modules: ["presence", "cooking", "mood-board"],
  // What's used at the stove first; what's for making the book after.
  sidebar: [
    { key: "kitchen", label: "Kitchen", pages: ["index", "notes", "boards", "pictures", "issues"] },
    { key: "book", label: "The book", pages: ["outline", "story-map", "relationships", "progress", "compare"] },
  ],
  // Recipes aren't in an order that tells a story: the outline is in More (#521).
  bar: ["index", "notes", "boards"],
  entryTabWhenOpen: true,
  // Which ingredients stand in for which, and nothing else to filter out.
  graphTypes: ["ingredient", "source"],
  issueKinds: [
    { key: "try-again", label: "Try again", color: "fbca04", description: "A change to cook and taste" },
    { key: "find-out", label: "Find out", color: "0075ca", description: "Something to look into" },
    { key: "idea", label: "Idea", color: "a2eeef", description: "Something to try" },
  ],
};
