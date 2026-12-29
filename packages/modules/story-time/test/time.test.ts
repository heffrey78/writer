import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadBook, memorySource, validate } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { apartInTime, dayOneFor, durationMs, entryInstant, eventTypes, itemTitle, jump, overlaps, sceneNeighbours, storyInstant, storyTimeline, timeFacts, when } from "../src/core/index.ts";

const SAMPLE = fileURLToPath(new URL("../../../../examples/sample-novel", import.meta.url));
const H = 3_600_000;

describe("story time", () => {
  it("reads ISO durations", () => {
    expect(durationMs("PT45M")).toBe(45 * 60_000);
    expect(durationMs("P3D")).toBe(72 * H);
    expect(durationMs("P1Y2M")).toBe((365 + 60) * 24 * H);
    expect(durationMs("PT1.5S")).toBe(1500);
    expect(durationMs("3 days")).toBeUndefined();
  });

  it("places dates as given and relative days through the calendar, or on their own scale without one", () => {
    expect(storyInstant({ at: "2009-11-02T23:00" }, "PT2H", undefined)).toEqual({ start: Date.UTC(2009, 10, 2, 23), end: Date.UTC(2009, 10, 3, 1), dated: true });
    expect(storyInstant({ at: "2009-11-02" }, undefined, undefined)).toMatchObject({ start: Date.UTC(2009, 10, 2), dated: true });
    // Day 1 is calendar.start.
    expect(storyInstant({ day: 3, time: "18:30" }, undefined, "2024-03-01")).toMatchObject({ start: Date.UTC(2024, 2, 3, 18, 30), dated: true });
    expect(storyInstant({ day: -5 }, undefined, "2024-03-01")).toMatchObject({ start: Date.UTC(2024, 1, 24), dated: true });
    expect(storyInstant({ day: 2, time: "06:00" }, "PT1H", undefined)).toEqual({ start: 30 * H, end: 31 * H, dated: false });
    expect(storyInstant(undefined, "PT1H", undefined)).toBeUndefined();
  });

  it("finds Day 1 from a day and its date, and the days that can't be placed among dates without it (heffrey78/gh-writer#239)", async () => {
    expect(dayOneFor("2026-10-12", 3)).toBe("2026-10-10");
    expect(dayOneFor("2026-10-10", 1)).toBe("2026-10-10");
    expect(dayOneFor("2026-07-01", -100)).toBe("2026-10-10");
    expect(dayOneFor("2024-03-01T18:30", 0)).toBe("2024-03-02");

    // The owner's book: 16 Oct 1999, 10 Oct 2026 and Day -100.
    const files = (calendar: string) => ({
      "book.yaml": `schema_version: 3\nkind: novel\nid: nv_aaaaaa\ntitle: T\n${calendar}`,
      "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
      "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_0pen1n]\n",
      "manuscript/01-one/01-opening.md": "---\nid: sc_0pen1n\ntitle: Opening\nwhen:\n  at: 2026-10-10\n---\nText.\n",
      "bible/events/backstory.md": "---\nid: evt_back99\ntitle: Backstory\nwhen:\n  at: 1999-10-16\n---\n",
      "bible/events/before.md": "---\nid: evt_bef0re\ntitle: Before\nwhen:\n  day: -100\n---\n",
    });
    const order = (t: ReturnType<typeof storyTimeline>) => t.items.map(itemTitle);
    const apart = storyTimeline(await loadBook(memorySource(files(""))));
    expect(order(apart)).toEqual(["Backstory", "Opening", "Before"]);
    expect(apartInTime(apart).map((i) => (i.kind === "record" ? i.record.title : ""))).toEqual(["Before"]);
    const together = storyTimeline(await loadBook(memorySource(files("calendar:\n  start: 2026-10-10\n"))));
    expect(order(together)).toEqual(["Backstory", "Before", "Opening"]);
    expect(storyInstant({ day: -100 }, undefined, "2026-10-10")?.start).toBe(Date.UTC(2026, 6, 1));
    expect(apartInTime(together)).toEqual([]);
  });

  it("places a year, or a year and a month, at its start, shows it as written, and says only the years or months between (D31, #471)", async () => {
    expect(storyInstant({ at: "1390" }, undefined)).toEqual({ start: Date.UTC(1390, 0, 1), end: Date.UTC(1390, 0, 1), dated: true, known: "year" });
    expect(storyInstant({ at: "1390-10" }, "P1D")).toEqual({ start: Date.UTC(1390, 9, 1), end: Date.UTC(1390, 9, 2), dated: true, known: "month" });
    const at = (d: string) => storyInstant({ at: d }, undefined)!;
    expect([["1390", "1390-10-02"], ["1390", "1391-01-01"], ["1390", "2009"], ["1390-10", "1390-12-01"], ["1390-10", "1390-10-30"], ["1390-10", "1471-02"], ["1390-10-02", "1390-10-05"]].map(([a, b]) => jump(at(a!), at(b!)))).toEqual(["", "1 year later", "619 years later", "2 months later", "", "81 years later", "3 days later"]);

    const scene = (id: string, title: string, date: string, more = "") => `---\nid: ${id}\ntitle: ${title}\nwhen: { at: ${date} }\n${more}---\nText.\n`;
    const book = await loadBook(
      memorySource({
        "book.yaml": "schema_version: 3\nkind: novel\nid: nv_aaaaaa\ntitle: T\nentity_types:\n  - { key: happening, prefix: hap, folder: happenings, label: Event, is: happening }\n",
        "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
        "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_aaaaaa, sc_bbbbbb, sc_cccccc]\n",
        "manuscript/01-one/01-a.md": scene("sc_aaaaaa", "Now", "1471", "characters: [char_aaaaaa]\nlocations: [loc_aaaaaa]\n"),
        "manuscript/01-one/02-b.md": scene("sc_bbbbbb", "Then", "1390-10-02"),
        "manuscript/01-one/03-c.md": scene("sc_cccccc", "Elsewhere", "1471", "characters: [char_aaaaaa]\nlocations: [loc_bbbbbb]\n"),
        "bible/characters/a.md": "---\nid: char_aaaaaa\nname: A\nwhen: { at: 1390 }\n---\n",
        "bible/locations/a.md": "---\nid: loc_aaaaaa\nname: Here\n---\n",
        "bible/locations/b.md": "---\nid: loc_bbbbbb\nname: There\n---\n",
        "bible/happenings/d.md": "---\nid: hap_aaaaaa\nname: The drowning\nwhen: { at: 1390-10 }\nduration: P1D\n---\n",
        "bible/happenings/e.md": "---\nid: hap_bbbbbb\nname: Some time\n---\n",
      }),
    );
    const t = storyTimeline(book);
    expect(t.items.map((i) => [itemTitle(i), when(i)])).toEqual([["The drowning", "Oct 1390"], ["Then", "2 Oct 1390"], ["Now", "1471"], ["Elsewhere", "1471"]]);
    // Both only "1471": nobody is known to be in two places at once.
    expect(overlaps(book, t)).toEqual([]);
    expect(book.pieces.map((p) => timeFacts(book, p))).toEqual([[], ["A flashback: 81 years before “Now”."], []]);
    // An event's own time places it; the same on an entry that isn't an event places nothing.
    expect(eventTypes(book)).toEqual(["event", "happening"]);
    expect(Object.fromEntries(book.entities.filter((e) => entryInstant(book, e)).map((e) => [e.name, entryInstant(book, e)]))).toEqual({ "The drowning": storyInstant({ at: "1390-10" }, "P1D") });
  });

  it("orders the sample's scenes and events by story time: the flashback first", async () => {
    const novel = await loadBook(nodeSource(SAMPLE));
    const t = storyTimeline(novel);
    const titles = t.items.map((i) => (i.kind === "scene" ? i.scene.title : `[${itemTitle(i)}]`));
    expect(titles).toEqual([
      "[The flood of '09]",
      "The Flood",
      "[Ada leaves for the polytechnic]",
      "[The plans are stolen]",
      "The Station",
      "Walking the Span",
      "Tomas's Workshop",
      "Ben's Ledger",
      "The Betrayal",
      "Mirela's Offer",
      "The Last Rivet",
    ]);
    expect(t.undatedScenes).toEqual([]);
    expect(overlaps(novel, t)).toEqual([]);
  });

  it("finds the scenes either side of an event in story time", async () => {
    const t = storyTimeline(await loadBook(nodeSource(SAMPLE)));
    const titles = (id: string) => {
      const { before, after } = sceneNeighbours(t, id);
      return [before?.title, after?.title];
    };
    expect(titles("evt_9ab3kd")).toEqual([undefined, "The Flood"]);
    expect(titles("evt_1eave5")).toEqual(["The Flood", "The Station"]);
    expect(titles("evt_p1an5t")).toEqual(["The Flood", "The Station"]);
    expect(titles("evt_zzzzzz")).toEqual([undefined, undefined]);
  });
});

describe("W_TIME_OVERLAP", () => {
  const NOVEL = "schema_version: 3\nkind: novel\nid: nv_4k8h2c\ntitle: Fixture\ncalendar:\n  start: 2024-03-01\n";
  const scene = (id: string, title: string, fm: string) => `---\nid: ${id}\ntitle: ${title}\n${fm}---\nProse.\n`;
  const files = (b: string, events: Record<string, string> = {}) => ({
    "book.yaml": NOVEL,
    "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
    "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_aaaaaa, sc_bbbbbb]\n",
    "manuscript/01-one/01-a.md": scene("sc_aaaaaa", "On the Bridge", "characters: [char_aaaaaa]\nlocations: [loc_aaaaaa]\nwhen: { day: 2, time: \"10:00\" }\nduration: PT2H\n"),
    "manuscript/01-one/02-b.md": scene("sc_bbbbbb", "At the Station", b),
    "bible/characters/ada.md": "---\nid: char_aaaaaa\nname: Ada\n---\n",
    "bible/locations/bridge.md": "---\nid: loc_aaaaaa\nname: The Bridge\n---\n",
    "bible/locations/station.md": "---\nid: loc_bbbbbb\nname: The Station\n---\n",
    ...events,
  });
  const codes = async (f: Record<string, string>) => (await validate(memorySource(f))).diagnostics;

  it("names both scenes when a character is in two places at once", async () => {
    const d = await codes(files('pov: char_aaaaaa\ncharacters: [char_aaaaaa]\nlocations: [loc_bbbbbb]\nwhen: { day: 2, time: "11:00" }\n'));
    expect(d.map((x) => [x.code, x.message])).toEqual([["W_TIME_OVERLAP", "Ada is at The Bridge in “On the Bridge” and at The Station in “At the Station” at the same time"]]);
  });

  it("and an off-page event; but not after the first ends, in the same place, or without places", async () => {
    const event = { "bible/events/the-meeting.md": "---\nid: evt_aaaaaa\ntitle: The meeting\nwhen: { day: 2, time: \"11:30\" }\ncharacters: [char_aaaaaa]\nlocations: [loc_bbbbbb]\n---\n" };
    expect((await codes(files("characters: []\n", event))).map((x) => x.message)).toEqual(["Ada is at The Bridge in “On the Bridge” and at The Station in the event “The meeting” at the same time"]);
    expect(await codes(files('characters: [char_aaaaaa]\nlocations: [loc_bbbbbb]\nwhen: { day: 2, time: "12:00" }\n'))).toEqual([]);
    expect(await codes(files('characters: [char_aaaaaa]\nlocations: [loc_aaaaaa]\nwhen: { day: 2, time: "11:00" }\n'))).toEqual([]);
    expect(await codes(files('characters: [char_aaaaaa]\nwhen: { day: 2, time: "11:00" }\n'))).toEqual([]);
  });

  it("nor when one place is within the other, at any depth; two within a third are still two places (D30)", async () => {
    const nested = (within: Record<string, string>) => ({
      ...files('characters: [char_aaaaaa]\nlocations: [loc_bbbbbb]\nwhen: { day: 2, time: "11:00" }\n'),
      "book.yaml": `${NOVEL}entity_fields:\n  location:\n    - { key: within, holds: entry, type: location, nests: true }\n`,
      ...Object.fromEntries([["bridge", "loc_aaaaaa", "The Bridge"], ["station", "loc_bbbbbb", "The Station"], ["town", "loc_cccccc", "The Town"]].map(([file, id, name]) => [`bible/locations/${file}.md`, `---\nid: ${id}\nname: ${name}\n${within[id!] ? `fields:\n  within: ${within[id!]}\n` : ""}---\n`])),
    });
    expect(await codes(nested({ loc_aaaaaa: "loc_bbbbbb" }))).toEqual([]);
    expect(await codes(nested({ loc_bbbbbb: "loc_aaaaaa" }))).toEqual([]);
    expect(await codes(nested({ loc_aaaaaa: "loc_cccccc", loc_cccccc: "loc_bbbbbb" }))).toEqual([]);
    expect((await codes(nested({ loc_aaaaaa: "loc_cccccc", loc_bbbbbb: "loc_cccccc" }))).map((x) => x.code)).toEqual(["W_TIME_OVERLAP"]);
  });
});
