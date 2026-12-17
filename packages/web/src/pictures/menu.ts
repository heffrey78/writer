/*
 * The picture menu's items (#370): one menu wherever a picture is shown, each place showing the items
 * that make sense there. A place gives what each item does; an item it gives nothing for isn't shown.
 */

/** Where a picture is shown. */
export type PicturePlace = "text" | "note-card" | "board" | "gallery" | "viewer";

export type PictureItem = "open" | "go-to" | "copy" | "copy-to" | "save" | "describe" | "replace" | "remove" | "delete";

export const PICTURE_ITEM_LABELS: Record<PictureItem, string> = {
  open: "Open",
  "go-to": "Go to where it's used",
  copy: "Copy picture",
  "copy-to": "Copy to…",
  save: "Save a copy…",
  describe: "Describe…",
  replace: "Replace…",
  remove: "Remove",
  delete: "Delete from the book…",
};

/**
 * The items each place may show, in their groups: seeing it, sending it elsewhere, changing it here,
 * taking it away. Go to where it's used is for a picture seen away from its place; Remove and
 * Describe… for a place that holds the picture itself.
 */
export const PLACE_ITEMS: Record<PicturePlace, PictureItem[][]> = {
  text: [["open"], ["copy", "copy-to", "save"], ["describe", "replace"], ["remove", "delete"]],
  "note-card": [["open", "go-to"], ["copy", "copy-to", "save"], ["delete"]],
  board: [["open", "go-to"], ["copy", "copy-to", "save"], ["describe", "replace"], ["remove", "delete"]],
  gallery: [["open", "go-to"], ["copy", "copy-to", "save"], ["delete"]],
  viewer: [["go-to"], ["copy", "copy-to", "save"], ["delete"]],
};

export interface PictureMenuEntry {
  id: PictureItem;
  label: string;
  run: () => void;
}

export type PictureActions = Partial<Record<PictureItem, () => void>>;

/** What a place's menu shows, in groups, given what it can do: the groups left empty dropped. */
export function pictureMenuGroups(place: PicturePlace, actions: PictureActions): PictureMenuEntry[][] {
  return PLACE_ITEMS[place]
    .map((group) => group.flatMap((id) => (actions[id] ? [{ id, label: PICTURE_ITEM_LABELS[id], run: actions[id] }] : [])))
    .filter((group) => group.length > 0);
}
