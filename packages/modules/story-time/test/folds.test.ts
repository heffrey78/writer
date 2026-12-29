import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { loadBook, memorySource, validate, type Book } from "@writer/core";
import { eventCount, foldedRows, foldsUndated, itemTitle, overlaps, storyTimeline, timeFacts, timeline, timelineLayout, timelineMermaid, timelineSvg, type Column } from "../src/core/index.ts";

/** Entries that are events on the timeline, and its long stretches folded (#472). */

const ALPHABET = "abcdefghjkmnpqrstvwxyz";
const id = (n: number) => `aaaa${ALPHABET[Math.floor(n / 22)]}${ALPHABET[n % 22]}`;

interface Happening {
  name: string;
  /** YAML: "{ at: 1390 }"; none, undated. */
  when?: string;
  where?: string;
  /** More of its fields, as lines of YAML. */
  more?: string;
}

/** A book of dated scenes and events, with two places and one person. */
const files = (scenes: { title: string; when: string; more?: string }[], events: Happening[]) =>
    memorySource({
      "book.yaml": `schema_version: 3\nkind: novel\nid: nv_aaaaaa\ntitle: T\nentity_types:\n  - key: happening\n    prefix: hap\n    folder: happenings\n    label: Event\n    is: happening\n    fields:\n      - { key: place, label: Place, holds: entry, type: location }\n      - { key: who, label: Who, holds: entries, type: character }\n      - { key: told_in, label: Told in, holds: piece }\n`,
      "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
      "manuscript/01-one/_chapter.yaml": `id: ch_aaaaaa\nscenes: [${scenes.map((_, k) => `sc_${id(k)}`).join(", ")}]\n`,
      ...Object.fromEntries(scenes.map((s, k) => [`manuscript/01-one/${String(k + 1).padStart(2, "0")}-s.md`, `---\nid: sc_${id(k)}\ntitle: ${s.title}\nwhen: ${s.when}\n${s.more ?? ""}---\nText.\n`])),
      ...Object.fromEntries(events.map((e, k) => [`bible/happenings/e${k}.md`, `---\nid: hap_${id(k)}\nname: ${e.name}\n${e.when ? `when: ${e.when}\n` : ""}${e.where || e.more ? `fields:\n${e.where ? `  place: ${e.where}\n` : ""}${e.more ?? ""}` : ""}---\n`])),
      "bible/characters/a.md": "---\nid: char_aaaaaa\nname: Ida\n---\n",
      "bible/locations/a.md": "---\nid: loc_aaaaaa\nname: The mill\n---\n",
      "bible/locations/b.md": "---\nid: loc_bbbbbb\nname: The quay\n---\n",
    });
const book = (...of: Parameters<typeof files>): Promise<Book> => loadBook(files(...of));

const said = (b: Book, columns: Column[]) => columns.map((c) => (c.fold ? `${c.fold.label} (${eventCount(b, c.fold.items)})` : itemTitle(c.item)));
const laid = (b: Book, open: string[] = [], mode = "carrier") => timelineLayout(b, timeline(b, mode), mode, new Set(open));
/** The columns once the fold with this label is opened, by its ID, from what's open already. */
const openAt = (b: Book, open: string[], label: string) => [...open, laid(b, open).columns.find((c) => c.fold?.label === label)!.fold!.id];

const dated = (...dates: string[]): Happening[] => dates.map((d) => ({ name: `E ${d}`, when: `{ at: "${d}" }` }));

describe("events on the timeline (#472)", () => {
  it("places entries that are events among the scenes, in a lane of their own or their place's, and lists those with no time", async () => {
    const events = [{ name: "The fire", when: "{ at: 1390 }", where: "loc_bbbbbb" }, { name: "The thaw", when: "{ at: 1480 }" }, { name: "Some time" }];
    const b = await book([{ title: "Now", when: "{ at: 1471 }", more: "locations: [loc_aaaaaa]\n" }], events);
    const t = timeline(b, "location");
    expect(t.items.map(itemTitle)).toEqual(["The fire", "Now", "The thaw"]);
    expect(t.lanes.map((l) => l.name)).toEqual(["The quay", "The mill", "No location"]);
    expect(timeline(b, "carrier").lanes.map((l) => l.name)).toEqual(["No point of view", "Events"]);
    expect(t.undatedEntries.map((e) => e.name)).toEqual(["Some time"]);
    expect(timelineMermaid(b)).toContain("  1390 : The fire (event)\n");
    expect(timelineSvg(b)).toContain(">The fire</text>");
  });

  it("puts a year before its months, and a month before its days, at the same start", async () => {
    const b = await book([{ title: "Now", when: "{ at: 1471 }" }], dated("1390-01-01", "1390-01", "1390"));
    expect(timeline(b, "carrier").items.map(itemTitle)).toEqual(["E 1390", "E 1390-01", "E 1390-01-01", "Now"]);
  });

  it("counts an event for two places at once and a scene's facts, unless it tells of the scene", async () => {
    const who = "  who: [char_aaaaaa]\n";
    const scene = { title: "Now", when: "{ at: 1471-03-02T10:00 }", more: "characters: [char_aaaaaa]\nlocations: [loc_aaaaaa]\n" };
    const event = { name: "The fire", when: "{ at: 1471-03-02T10:00 }", where: "loc_bbbbbb" };
    const b = await book([scene], [{ ...event, more: who }]);
    expect(overlaps(b, storyTimeline(b)).map((o) => o.character)).toEqual(["char_aaaaaa"]);
    const warning = (await validate(files([scene], [{ ...event, more: who }]))).diagnostics.find((p) => p.code === "W_TIME_OVERLAP")!;
    expect(warning.message).toBe("Ida is at The mill in “Now” and at The quay in the event “The fire” at the same time");
    const near = [{ name: "The storm", when: "{ at: 1471-03-01T10:00 }" }];
    const after = await book([scene], near);
    expect(timeFacts(after, after.pieces[0]!)).toEqual(["1 day after the event “The storm”."]);
    const told = await book([scene], [{ ...near[0]!, more: `  told_in: sc_${id(0)}\n` }]);
    expect(timeFacts(told, told.pieces[0]!)).toEqual(["Shows the event “The storm”."]);
  });
});

describe("the timeline's folds (#472)", () => {
  const scenes = [
    { title: "One", when: "{ at: 1590-03-03 }" },
    { title: "Two", when: "{ at: 1590-09-02 }" },
  ];

  it("folds more than three events in a row between scenes, never a scene, and leaves three as they are", async () => {
    const four = await book(scenes, dated("1204", "1300", "1400", "1588", "1590-04", "1590-05", "1590-08"));
    expect(said(four, laid(four).columns)).toEqual(["1204 to 1588 (4 events)", "One", "E 1590-04", "E 1590-05", "E 1590-08", "Two"]);
    expect(laid(four).folds).toBe(true);
    const near = await book(scenes, dated("1590-04", "1590-05", "1590-06", "1590-08"));
    expect(said(near, laid(near).columns)).toEqual(["One", "Apr to Aug 1590 (4 events)", "Two"]);
    const month = await book(scenes, dated("1590-04-02", "1590-04-05", "1590-04-08", "1590-04-08"));
    expect(said(month, laid(month).columns)).toEqual(["One", "2 to 8 Apr 1590 (4 events)", "Two"]);
  });

  it("opens a short fold into its events, and a long one into centuries, then decades, then years", async () => {
    const years = [1204, 1231, 1260, ...Array.from({ length: 20 }, (_, k) => 1300 + k * 2), 1455];
    const b = await book(scenes, dated(...years.map(String)));
    const one = openAt(b, [], "1204 to 1455");
    expect(said(b, laid(b, one).columns)).toEqual(["1200s (3 events)", "1300s (20 events)", "E 1455", "One", "Two"]);
    const two = openAt(b, one, "1300s");
    expect(said(b, laid(b, two).columns).slice(1, 6)).toEqual(["1300 to 1309 (5 events)", "1310s (5 events)", "1320s (5 events)", "1330s (5 events)", "E 1455"]);
    const three = openAt(b, two, "1310s");
    expect(said(b, laid(b, three).columns).slice(2, 7)).toEqual(["E 1310", "E 1312", "E 1314", "E 1316", "E 1318"]);
    // The bars over what's open: outer ones first, each over its columns.
    expect(laid(b, three).open.map((o) => [o.fold.label, o.from, o.to])).toEqual([["1204 to 1455", 0, 10], ["1300s", 1, 9], ["1310s", 2, 7]]);
    // Folding the outer one folds what's within it.
    expect(said(b, laid(b, three.slice(1)).columns)).toEqual(["1204 to 1455 (24 events)", "One", "Two"]);
  });

  it("keeps an event dated only by its year out of that year's months", async () => {
    const b = await book(scenes, dated("1390", "1390", ...Array.from({ length: 12 }, (_, k) => `1390-0${1 + (k % 2)}-1${k % 9}`)));
    const open = openAt(b, [], "1390");
    expect(said(b, laid(b, open).columns).slice(0, 3)).toEqual(["1390 (2 events)", "Jan 1390 (6 events)", "Feb 1390 (6 events)"]);
  });

  it("folds days of the story apart from dates, and in equal parts", async () => {
    const days = Array.from({ length: 30 }, (_, k) => ({ name: `D ${k + 1}`, when: `{ day: ${k + 1} }` }));
    const b = await book(scenes, [...dated("1600", "1601", "1602", "1603"), ...days]);
    expect(said(b, laid(b).columns)).toEqual(["One", "Two", "1600 to 1603 (4 events)", "Day 1 to Day 30 (30 events)"]);
    expect(said(b, laid(b, openAt(b, [], "Day 1 to Day 30")).columns).slice(3)).toEqual(["Day 1 to Day 10 (10 events)", "Day 11 to Day 20 (10 events)", "Day 21 to Day 30 (10 events)"]);
  });

  it("shows only the lanes something unfolded is in", async () => {
    const at = (when: string, where: string) => ({ name: `E ${when}`, when: `{ at: ${when} }`, where });
    const b = await book([{ ...scenes[0]!, more: "locations: [loc_aaaaaa]\n" }], [at("1200", "loc_bbbbbb"), at("1201", "loc_bbbbbb"), at("1202", "loc_aaaaaa"), at("1203", "loc_bbbbbb")]);
    const names = (open: string[]) => laid(b, open, "location").lanes.map((l) => l.name);
    expect(names([])).toEqual(["The mill"]);
    expect(names([laid(b, [], "location").columns[0]!.fold!.id])).toEqual(["The quay", "The mill"]);
  });

  it("is drawn folded in the book's files, and as it's open where it's exported", async () => {
    const b = await book(scenes, dated("1204", "1300", "1400", "1588"));
    const open = new Set([laid(b).columns[0]!.fold!.id]);
    expect(timelineMermaid(b)).toContain("  1204 to 1588 : 4 events\n");
    expect(timelineMermaid(b, undefined, [], open)).toContain("  1204 : E 1204 (event)\n");
    expect(timelineSvg(b)).toContain("4 events");
    expect(timelineSvg(b)).not.toContain("E 1300");
    expect(timelineSvg(b, undefined, [], open)).toContain("E 1300");
  });

  it("keeps every event, in order, whatever is open, and opens none into more than a dozen or so", async () => {
    const date = fc.oneof(
      fc.integer({ min: 1000, max: 1589 }).map(String),
      fc.tuple(fc.integer({ min: 1500, max: 1510 }), fc.integer({ min: 1, max: 12 })).map(([y, m]) => `${y}-${String(m).padStart(2, "0")}`),
      fc.integer({ min: 1, max: 28 }).map((d) => `1505-06-${String(d).padStart(2, "0")}`),
      fc.constant("1505-06-03"),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(date, { minLength: 1, maxLength: 200 }), fc.integer(), async (dates, seed) => {
        const b = await book(scenes, dated(...dates));
        const all = timeline(b, "carrier").items.map(itemTitle);
        const open: string[] = [];
        for (let step = 0; ; step++) {
          const { columns } = laid(b, open);
          expect(columns.flatMap((c) => (c.fold ? c.fold.items : [c.item])).map(itemTitle)).toEqual(all);
          const folds = columns.flatMap((c) => c.fold ?? []);
          expect(new Set(folds.map((f) => f.id)).size).toBe(folds.length);
          if (!folds.length) break;
          const next = folds[Math.abs(seed + step) % folds.length]!;
          open.push(next.id);
          expect(laid(b, open).columns.length - columns.length).toBeLessThanOrEqual(11);
        }
      }),
      { numRuns: 40 },
    );
  });

  it("lists them for the outline, a long stretch as one row, opened in place, and every scene always there (#474)", async () => {
    const b = await book([{ title: "Now", when: "{ at: 1471 }" }], dated("1204", "1231", "1377", "1403", "1547"));
    const items = storyTimeline(b).items;
    const rows = (open: string[] = []) => foldedRows(items, new Set(open)).map((r) => (r.fold ? `${r.open ? "-" : "+"} ${r.fold.label} (${eventCount(b, r.fold.items)})` : itemTitle(r.item)));
    expect(rows()).toEqual(["+ 1204 to 1403 (4 events)", "Now", "E 1547"]);
    const fold = foldedRows(items, new Set())[0]!.fold!.id;
    expect(rows([fold])[0]).toBe("- 1204 to 1403 (4 events)");
    expect(rows([fold]).slice(-2)).toEqual(["Now", "E 1547"]);
    // Three are few enough to list.
    expect([foldsUndated([1, 2, 3]), foldsUndated([1, 2, 3, 4])]).toEqual([false, true]);
  });
});
