import { describe, expect, test } from "vitest";
import { pictureMenuGroups, PLACE_ITEMS, type PictureActions, type PictureItem, type PicturePlace } from "../src/pictures/menu.ts";

/** The picture menu's items in each place (#370, #371). */

const all = Object.fromEntries((Object.keys({ open: 1, "go-to": 1, copy: 1, "copy-to": 1, save: 1, describe: 1, replace: 1, remove: 1, delete: 1 }) as PictureItem[]).map((id) => [id, () => {}])) as Required<PictureActions>;
const labels = (place: PicturePlace, actions: PictureActions = all) => pictureMenuGroups(place, actions).map((g) => g.map((i) => i.label));

describe("the picture menu", () => {
  test("in text: open, send it elsewhere, change it, take it away; no Go to, since it's where it's used", () => {
    expect(labels("text")).toEqual([["Open"], ["Copy picture", "Copy to…", "Save a copy…"], ["Describe…", "Replace…"], ["Remove"]]);
  });

  test("on a note's card: Go to where it's used, and nothing that changes it there", () => {
    expect(labels("note-card")).toEqual([["Open", "Go to where it's used"], ["Copy picture", "Copy to…", "Save a copy…"]]);
  });

  test("deleted from the book only in the gallery and its viewer (D36)", () => {
    expect(labels("gallery")).toEqual([["Open", "Go to where it's used"], ["Copy picture", "Copy to…", "Save a copy…"], ["Describe…"], ["Delete from the book…"]]);
    expect((Object.keys(PLACE_ITEMS) as PicturePlace[]).filter((p) => labels(p).flat().includes("Delete from the book…"))).toEqual(["gallery", "viewer"]);
  });

  test("on a board: all of it, Remove taking the card off", () => {
    expect(labels("board").flat()).toEqual(["Open", "Go to where it's used", "Copy picture", "Copy to…", "Save a copy…", "Describe…", "Replace…", "Remove"]);
  });

  test("in the viewer, it's already open", () => {
    expect(labels("viewer").flat()).not.toContain("Open");
  });

  test("an item the place can't do isn't shown, and a group left empty goes", () => {
    expect(labels("text", { open: all.open, copy: all.copy, save: all.save })).toEqual([["Open"], ["Copy picture", "Save a copy…"]]);
    expect(labels("note-card", {})).toEqual([]);
  });

  test("every place's items are each listed once", () => {
    for (const groups of Object.values(PLACE_ITEMS)) expect(new Set(groups.flat()).size).toBe(groups.flat().length);
  });
});
