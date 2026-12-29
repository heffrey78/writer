import { describe, expect, it } from "vitest";
import { compareNovels } from "../src/compare.ts";
import { dateKnown, editFrontMatter, fieldText, holdsValue, loadBook, memorySource, storyDate, storyTimeValue, validate, writtenField } from "../src/index.ts";

/** Events as entries (D31, #471): a type marked as one, a time that may be only a year, and a field naming the scene that tells it. */

const FILES = {
  "book.yaml": `schema_version: 3
kind: novel
id: nv_aaaaaa
title: The Lower Town
entity_types:
  - key: happening
    prefix: hap
    folder: happenings
    label: Event
    is: happening # each has a time
    fields:
      - { key: told_in, holds: piece, changes: true }
  - { key: ship, prefix: shp, folder: ships, label: Ship }
`,
  "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
  "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_0pen1n]\n",
  "manuscript/01-one/01-opening.md": "---\nid: sc_0pen1n\ntitle: Opening\nwhen: { at: 1390-10-02 }\n---\nText.\n",
  "bible/happenings/drowning.md": "---\nid: hap_dr0wn1\nname: The drowning\nwhen: { at: \"1390\" } # or 1391\nduration: P1D\nfields:\n  told_in: sc_0pen1n\n---\n",
};
const book = (changes: Record<string, string> = {}) => memorySource({ ...FILES, ...changes });
const said = async (changes: Record<string, string>) => (await validate(book(changes))).diagnostics.map((d) => [d.code, d.file, d.pointer]);
const event = (lines: string) => ({ "bible/happenings/drowning.md": `---\nid: hap_dr0wn1\nname: The drowning\n${lines}---\n` });

describe("an entry that is an event", () => {
  it("is of a type that says so, and has a time of its own; nothing to report", async () => {
    const novel = await loadBook(book());
    expect(novel.entityTypes.find((t) => t.key === "happening")).toMatchObject({ is: "happening", builtin: false });
    expect(novel.entityTypes.find((t) => t.key === "ship")).not.toHaveProperty("is");
    expect(novel.entities[0]).toMatchObject({ when: { at: "1390" }, duration: "P1D", fields: { told_in: "sc_0pen1n" } });
    expect(await said({})).toEqual([]);
  });

  it("is told of a time on an entry of any other type, and of a type that says it's anything else", async () => {
    expect(await said({ "bible/ships/heron.md": "---\nid: shp_her0n1\nname: The Heron\nwhen: { day: 3 }\nduration: P1D\n---\n" })).toEqual([
      ["W_ENTRY_TIME", "bible/ships/heron.md", "/duration"],
      ["W_ENTRY_TIME", "bible/ships/heron.md", "/when"],
    ]);
    const other = await said({ "book.yaml": FILES["book.yaml"].replace("is: happening", "is: person") });
    expect(other).toContainEqual(["E_SCHEMA", "book.yaml", "/entity_types/0/is"]);
  });

  it("takes a year, or a year and a month, for a date, on a scene too, and a year without quotes", async () => {
    for (const at of ['"1390"', "1390", "1390-10", "1390-10-02", "1390-10-02T06:00", '"0987"']) {
      expect(await said(event(`when: { at: ${at} }\n`)), at).toEqual([]);
      expect(await said({ "manuscript/01-one/01-opening.md": `---\nid: sc_0pen1n\ntitle: Opening\nwhen: { at: ${at} }\n---\nText.\n` }), at).toEqual([]);
    }
    for (const at of ["13", "139", "1390-13", "1390-1", "139000", '"about 1390"']) expect((await said(event(`when: { at: ${at} }\n`))).map((d) => d[0]), at).toContain("E_SCHEMA");
    expect((await loadBook(book(event("when: { at: 1390 }\n")))).entities[0]!.when).toEqual({ at: "1390" });
    expect(storyTimeValue({ at: 1390 })).toEqual({ at: "1390" });
  });

  it("shows a date as written: no month or day it doesn't say", () => {
    expect(["1390", "1390-10", "1390-10-02", "1390-10-02T06:30", "0987", "long ago"].map(storyDate)).toEqual(["1390", "Oct 1390", "2 Oct 1390", "2 Oct 1390, 06:30", "0987", "long ago"]);
    expect(["1390", "1390-10", "1390-10-02"].map(dateKnown)).toEqual(["year", "month", undefined]);
  });

  it("names one piece in a field that holds one, checked as a reference and read as its title", async () => {
    const field = { key: "told_in", holds: "piece" as const };
    expect(writtenField(field)).toEqual(field);
    expect([holdsValue(field, "sc_0pen1n"), holdsValue(field, "Opening"), holdsValue(field, ["sc_0pen1n"])]).toEqual([true, false, false]);
    expect(fieldText(await loadBook(book()), "sc_0pen1n")).toBe("Opening");
    expect(await said(event("fields: { told_in: sc_g0ne00 }\n"))).toEqual([["E_DANGLING_REF", "bible/happenings/drowning.md", "/fields/told_in"]]);
    expect(await said(event("fields: { told_in: hap_dr0wn1 }\n"))).toEqual([["E_REF_TYPE", "bible/happenings/drowning.md", "/fields/told_in"]]);
    expect(await said(event("fields: { told_in: Opening }\n"))).toEqual([["W_FIELD_VALUE", "bible/happenings/drowning.md", "/fields/told_in"]]);
    expect(await said(event("changes:\n  - { field: told_in, value: sc_g0ne00, since: sc_0pen1n }\n"))).toEqual([["E_DANGLING_REF", "bible/happenings/drowning.md", "/changes/0/value"]]);
    const [d] = (await validate(book(event("fields: { told_in: Opening }\n")))).diagnostics;
    expect(d!.message).toContain("the ID of one scene");
  });

  it("is compared by its time too", async () => {
    const compared = compareNovels(await loadBook(book()), await loadBook(book(event("when: { day: 3, time: \"06:00\" }\nduration: P1D\nfields: { told_in: sc_0pen1n }\n"))));
    expect(compared.entries.map((e) => e.fields)).toMatchObject([[{ before: "1390", after: "Day 3, 06:00" }]]);
  });

  it("keeps the comment beside its time when the time is changed", () => {
    expect(editFrontMatter(FILES["bible/happenings/drowning.md"], [{ path: ["when", "at"], value: "1391" }])).toBe(FILES["bible/happenings/drowning.md"].replace('"1390"', '"1391"'));
  });
});
