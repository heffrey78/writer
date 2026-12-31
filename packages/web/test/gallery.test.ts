import { describe, expect, it } from "vitest";
import { besidePicture } from "../src/pictures/book-pictures-store.ts";
import { describedHere, filterGallery, type GalleryPicture } from "../src/pictures/gallery.ts";

/** The Pictures page's choices (#374): where a picture is used, a tag of the notes showing it, and words of its description. */

const picture = (path: string, alt: string, uses: GalleryPicture["uses"], tags: string[] = []): GalleryPicture => ({ path, alt, version: "1", modified: 1, uses, tags });
const PLANS = picture("images/plans.jpg", "Ben's plans", [{ kind: "note", id: "note_1", title: "Ideas", file: "notes/ideas.md" }], ["ben"]);
const FLAGS = picture("images/flags.jpg", "The surveyors' flags", [{ kind: "piece", id: "sc_1", title: "The Station", file: "m/1.md" }]);
const BELL = picture("images/bell.jpg", "", [{ kind: "file", type: "board", id: "board_1", title: "Moods", file: "boards/moods.yaml", alt: "A green bell" }]);
const ALL = [PLANS, FLAGS, BELL];

describe("the Pictures page's filters", () => {
  it("keeps every picture with no choice made", () => expect(filterGallery(ALL, { where: [], tag: "", q: "" })).toEqual(ALL));

  it("keeps those used in any of the places chosen, a module's files by their type", () => {
    expect(filterGallery(ALL, { where: ["piece"], tag: "", q: "" })).toEqual([FLAGS]);
    expect(filterGallery(ALL, { where: ["note", "file:board"], tag: "", q: "" })).toEqual([PLANS, BELL]);
  });

  it("keeps those used nowhere when that's chosen, with the places chosen beside it", () => {
    const stray = picture("images/stray.jpg", "", []);
    expect(filterGallery([...ALL, stray], { where: ["unused"], tag: "", q: "" })).toEqual([stray]);
    expect(filterGallery([...ALL, stray], { where: ["unused", "piece"], tag: "", q: "" })).toEqual([FLAGS, stray]);
    expect(filterGallery([stray], { where: ["note"], tag: "", q: "" })).toEqual([]);
  });

  it("has a picture described on the page only while no text or board describes it", () => {
    expect(describedHere([])).toBe(true);
    expect(describedHere([{ kind: "entry", id: "char_1", title: "Ada", file: "a.md", portrait: true, alt: "Ada" }])).toBe(true);
    expect(describedHere(BELL.uses)).toBe(false);
  });

  it("after one is deleted, the focus is for the next, else the one before", () => {
    expect(besidePicture(ALL, 1)).toEqual(["images/bell.jpg", "images/plans.jpg"]);
    expect(besidePicture(ALL, 2)).toEqual(["images/flags.jpg", "images/plans.jpg"]);
    expect(besidePicture([PLANS], 0)).toEqual([]);
  });

  it("keeps those of a note with the tag, and those whose descriptions (or file names) have every word", () => {
    expect(filterGallery(ALL, { where: [], tag: "ben", q: "" })).toEqual([PLANS]);
    expect(filterGallery(ALL, { where: [], tag: "", q: "FLAGS surveyors" })).toEqual([FLAGS]);
    expect(filterGallery(ALL, { where: [], tag: "", q: "green" })).toEqual([BELL]);
    expect(filterGallery(ALL, { where: [], tag: "", q: "bell.jpg" })).toEqual([BELL]);
  });
});
