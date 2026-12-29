import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { loadBook, linksAt, memorySource, spanAside, storyOrder, validate, type Book } from "@writer/core";
import { describeLink } from "@writer/core/diagrams";
import { flashbackQuestions, orderInStory } from "../src/core/index.ts";

/*
 * Flashbacks (#475): where one makes a gap in a span, said in words after its start and end; and an
 * undated scene right after one, asked about until it's dated or said not to be part of it.
 */

const id = (n: number) => `sc_aa${String(n).padStart(4, "0")}`;
type Scene = { when?: string; duration?: string; apart?: string };

/** A novel of these scenes, S0 on, in one chapter, with an event E in 2005 and `more` files. */
function made(scenes: Scene[], more: Record<string, string> = {}, kind = "novel"): Record<string, string> {
  return {
    "book.yaml": `schema_version: 3\nkind: ${kind}\nid: nv_aaaaaa\ntitle: T\nentity_types:\n  - { key: occasion, prefix: hap, folder: occasions, label: Occasion, is: happening }\n  - key: keeper\n    prefix: kee\n    folder: keepers\n    label: Keeper\n    fields:\n      - { key: knows, label: Knows, holds: entries, type: keeper }\n`,
    "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
    "manuscript/01-one/_chapter.yaml": `id: ch_aaaaaa\nscenes: [${scenes.map((_, i) => id(i)).join(", ")}]\n`,
    "bible/occasions/e.md": '---\nid: hap_aaaaaa\nname: E\nwhen: { at: "2005" }\n---\n',
    ...Object.fromEntries(
      scenes.map((s, i) => [`manuscript/01-one/${String(i + 1).padStart(2, "0")}-s.md`, `---\nid: ${id(i)}\ntitle: S${i}\n${s.when ? `when: ${s.when}\n` : ""}${s.duration ? `duration: ${s.duration}\n` : ""}${s.apart ? `not_in_flashback: ${s.apart}\n` : ""}---\nText.\n`]),
    ),
    ...more,
  };
}
const load = (files: Record<string, string>) => loadBook(memorySource(files));
const at = (year: number) => ({ when: `{ at: ${year}-01-01 }` });
const NOW = [at(2010), at(2011), at(2000), at(2012), at(2013)];

describe("a span's gaps in words (D32)", () => {
  it("says where a flashback keeps it from holding, and where it holds again", async () => {
    const book = await load(made(NOW));
    expect(spanAside(book, { since: id(1) })).toBe(", but not in “S2”");
    expect(spanAside(book, { until: id(1) })).toBe(", also in “S2”");
    expect(spanAside(book, { since: id(0), until: id(4) })).toBe(", but not in “S2”");
    // From the flashback itself on, it holds in what was read before it.
    expect(spanAside(book, { since: id(2) })).toBe(", also in “S0” to “S1”");
    // It starts after the flashback, so nothing's in the way.
    expect(spanAside(book, { since: id(3) })).toBe("");
    expect(spanAside(book, {})).toBe("");
    expect(spanAside(book, { since: id(1) }, (n) => n)).toBe(", but not in S2");
  });

  it("reads one from or until an event the same way, and ignores a bound that isn't in the story", async () => {
    const book = await load(made(NOW));
    expect(spanAside(book, { since: "hap_aaaaaa" })).toBe(", but not in “S2”");
    expect(spanAside(book, { until: "hap_aaaaaa" })).toBe(", also in “S2”");
    expect(spanAside(book, { since: "hap_bbbbbb" })).toBe("");
    // Told in order, the event is only where it falls.
    expect(spanAside(await load(made([at(2000), at(2010)])), { since: "hap_aaaaaa" })).toBe("");
  });

  it("names three stretches and counts the rest", async () => {
    const book = await load(made([at(2010), ...[1, 2, 3, 4, 5].flatMap((n) => [at(1990 + n), at(2010 + n)])]));
    expect(spanAside(book, { since: id(0) })).toBe(", but not in “S1”, “S3”, “S5” and 2 more scenes");
  });

  it("is in the sentence of a link, after its start and end", async () => {
    const book = await load(
      made(NOW, { "bible/keepers/a.md": `---\nid: kee_aaaaaa\nname: A\nfields:\n  knows:\n    - { id: kee_bbbbbb, since: ${id(1)} }\n---\n`, "bible/keepers/b.md": "---\nid: kee_bbbbbb\nname: B\n---\n" }),
    );
    const [link] = linksAt(book, id(3));
    expect(describeLink(book, link!)).toBe("A: Knows B, from “S1”, but not in “S2”");
  });

  it("says nothing of a book told in order, and otherwise names just the scenes its start and end don't", async () => {
    const files = made([]);
    await fc.assert(
      fc.asyncProperty(fc.array(fc.option(fc.integer({ min: 1990, max: 2020 }), { nil: undefined }), { minLength: 2, maxLength: 7 }), fc.nat(), fc.nat(), async (years, a, b) => {
        const book = await load({ ...files, ...made(years.map((y) => (y ? at(y) : {}))) });
        const order = storyOrder(book);
        const n = book.pieces.length;
        const [since, until] = [a % n, b % n];
        const s = order.get(id(since))!, u = order.get(id(until))!;
        fc.pre(s < u);
        const differs = book.pieces.some((_, i) => {
          const here = order.get(id(i))!;
          return (s <= here && here < u) !== (i >= since && i < until);
        });
        expect(spanAside(book, { since: id(since), until: id(until) }) !== "").toBe(differs);
      }),
      { numRuns: 60 },
    );
  });
});

const asked = (book: Book) => flashbackQuestions(book).map((q) => [q.piece.title, q.flashback.title, q.when]);

describe("an undated scene right after a flashback (#475)", () => {
  it("is asked about, with the flashback's date for a yes", async () => {
    expect(asked(await load(made([at(2010), at(2000), {}, {}, at(2011)])))).toEqual([["S2", "S1", { at: "2000-01-01" }]]);
    expect(asked(await load(made([{ when: "{ day: 5 }" }, { when: "{ day: 1, time: \"09:00\" }" }, {}])))).toEqual([["S2", "S1", { day: 1, time: "09:00" }]]);
  });

  it("isn't asked about after a scene that goes on, one the book opens with, or an undated one", async () => {
    expect(asked(await load(made([at(2010), {}, at(2011), {}])))).toEqual([]);
    expect(asked(await load(made([at(1990), {}, at(2010)])))).toEqual([]);
    expect(asked(await load(made([at(2010), {}, {}])))).toEqual([]);
  });

  it("follows a flashback that says how long it lasts from where it ends, past midnight too", async () => {
    const after = async (when: string, duration: string) => flashbackQuestions(await load(made([{ when: "{ day: 9 }" }, { when, duration }, {}])))[0]?.when;
    expect(await after('{ day: 3, time: "23:30" }', "PT45M")).toEqual({ day: 4, time: "00:15" });
    expect(await after("{ at: 2009-12-31T23:30 }", "PT45M")).toEqual({ at: "2010-01-01T00:15" });
    // One without a time of day, or that lasts days, says only its date.
    expect(await after("{ day: 3 }", "PT45M")).toEqual({ day: 3 });
    expect(await after("{ at: 2009-11-02T23:00 }", "P3D")).toEqual({ at: "2009-11-02T23:00" });
  });

  it("said to be part of it, is read right after it", async () => {
    const book = await load(made([at(2010), { when: "{ at: 2000-01-01T10:00 }", duration: "PT1H" }, {}, at(2011)]));
    const [q] = flashbackQuestions(book);
    const yes = await load(made([at(2010), { when: "{ at: 2000-01-01T10:00 }", duration: "PT1H" }, { when: JSON.stringify(q!.when) }, at(2011)]));
    expect(orderInStory(yes).filter((x) => x.startsWith("sc_"))).toEqual([id(1), id(2), id(0), id(3)]);
    expect(flashbackQuestions(yes)).toEqual([]);
  });

  it("said not to be, isn't asked about again until it follows another, and is read as before", async () => {
    const no = await load(made([at(2010), at(2000), { apart: id(1) }, at(2011)]));
    expect(asked(no)).toEqual([]);
    expect((await validate(memorySource(made([at(2010), at(2000), { apart: id(1) }, at(2011)])))).diagnostics).toEqual([]);
    expect(orderInStory(no)).toEqual(orderInStory(await load(made([at(2010), at(2000), {}, at(2011)]))));
    expect(asked(await load(made([at(2010), at(2000), { apart: id(0) }])))).toHaveLength(1);
  });

  it("is a novel's question: a journal, whose entries may be written late, has no flashbacks", async () => {
    const files = Object.fromEntries(Object.entries(made([at(2010), at(2000), {}], {}, "journal")).map(([p, t]) => [p.replace("manuscript/01-one/_chapter", "entries/01-one/_month").replace("manuscript/", "entries/"), t.replace("chapters:", "months:").replace("scenes:", "entries:")]));
    const book = await load(files);
    expect(book.pieces).toHaveLength(3);
    expect(flashbackQuestions(book)).toEqual([]);
  });
});
