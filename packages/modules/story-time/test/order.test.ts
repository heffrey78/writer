import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fieldsAt, linksAt, linksOf, loadBook, memorySource, spansNaming, storyOrder, validate, type Book } from "@writer/core";
import { graphAt } from "@writer/core/diagrams";

/*
 * One story order for every span (D32, #473): pieces and events by when they happen, an undated piece at
 * the furthest point reached before it, and a dated event before a book it can't be compared with.
 */

const dir = fileURLToPath(new URL("../../../../examples/sample-novel", import.meta.url));
const SAMPLE: Record<string, string> = Object.fromEntries(
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(md|yaml)$/.test(e.name) && !e.parentPath.includes(".github"))
    .map((e) => [join(e.parentPath, e.name).slice(dir.length + 1), readFileSync(join(e.parentPath, e.name), "utf8")]),
);
const TYPES = `  - key: occasion
    prefix: hap
    folder: occasions
    label: Occasion
    is: happening
  - key: fact
    prefix: fct
    folder: facts
    label: Fact
    fields:
      - { key: state, holds: text, changes: true }
      - { key: about, holds: entries, type: character }
`;
const event = (id: string, name: string, when = "") => `---\nid: ${id}\nname: ${name}\n${when ? `when: ${when}\n` : ""}---\n`;
const fact = (id: string, name: string, more: string) => `---\nid: ${id}\nname: ${name}\n${more}---\n`;

/** The sample novel with a type of events, one of facts, and these files. */
const sample = (files: Record<string, string>) => ({ ...SAMPLE, "book.yaml": SAMPLE["book.yaml"]!.replace("entity_types:\n", `entity_types:\n${TYPES}`), ...files });
const load = (files: Record<string, string>) => loadBook(memorySource(files));

const FLOOD = "sc_f100d0", BETRAYAL = "sc_0d9wm4", RIVET = "sc_r1vet8";
const ADA = "char_7f3k2q", BEN = "char_b3n0vs", MIRELA = "char_m1re1a";
/** The scenes in reading order: Station, Bridge, Workshop, Ledger, Betrayal, Flood (2009), Offer, Rivet. */
const across = (book: Book, holds: (scene: string) => boolean) => book.pieces.map((p) => (holds(p.id) ? "●" : "·")).join("");

/** A book of undated or dated scenes, one chapter, and events. `when`s as front matter has them. */
function made(scenes: (string | undefined)[], events: (string | undefined)[] = [], calendar = ""): Record<string, string> {
  const id = (n: number) => `sc_aa${String(n).padStart(4, "0")}`;
  return {
    "book.yaml": `schema_version: 3\nkind: novel\nid: nv_aaaaaa\ntitle: T\n${calendar}entity_types:\n${TYPES}`,
    "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
    "manuscript/01-one/_chapter.yaml": `id: ch_aaaaaa\nscenes: [${scenes.map((_, i) => id(i)).join(", ")}]\n`,
    ...Object.fromEntries(scenes.map((w, i) => [`manuscript/01-one/${String(i + 1).padStart(2, "0")}-s.md`, `---\nid: ${id(i)}\ntitle: S${i}\n${w ? `when: ${w}\n` : ""}---\nText.\n`])),
    ...Object.fromEntries(events.map((w, i) => [`bible/occasions/e${i}.md`, event(`hap_aa${String(i).padStart(4, "0")}`, `E${i}`, w)])),
  };
}
/** The order by short names: S0, E1. */
const names = (book: Book) => [...storyOrder(book).keys()].map((id) => `${id.startsWith("sc_") ? "S" : "E"}${Number(id.slice(-4))}`).join(" ");

describe("the story order (D32)", () => {
  it("reads the spike's seven facts right at each of the sample novel's scenes, the flashback among them", async () => {
    const book = await load(
      sample({
        "bible/occasions/storm.md": event("hap_5t0rm0", "The storm", "{ at: 2009-10 }"),
        "bible/occasions/leaves.md": event("hap_1eave0", "Ada leaves", "{ at: 2012-09-01 }"),
        "bible/occasions/theft.md": event("hap_thef70", "The plans go missing", "{ day: -5 }"),
        "bible/facts/bridge.md": fact("fct_br1dg0", "The bridge has flooded", `changes:\n  - { field: state, value: "yes", since: ${FLOOD} }\n`),
        "bible/facts/pier.md": fact("fct_p1er00", "The pier", 'fields:\n  state: sound\nchanges:\n  - { field: state, value: "yes", since: hap_5t0rm0 }\n'),
        "bible/facts/trade.md": fact("fct_trade0", "Her trade", 'changes:\n  - { field: state, value: "yes", since: hap_1eave0 }\n'),
        "bible/facts/plans.md": fact("fct_p1ans0", "The plans are missing", 'changes:\n  - { field: state, value: "yes", since: hap_thef70 }\n'),
      }),
    );
    const linked = (from: string, to: string | undefined, label: RegExp) => across(book, (at) => linksAt(book, at).some((l) => l.from === from && (!to || l.to === to) && label.test(l.label)));
    const state = (id: string) => across(book, (at) => fieldsAt(book, book.entities.find((e) => e.id === id)!, at).fields["state"] === "yes");
    expect({
      rivals: linked(ADA, BEN, /rival/i),
      allied: linked(ADA, BEN, /all(y|ie)/i),
      plans: linked(MIRELA, undefined, /hold/i),
      flooded: state("fct_br1dg0"),
      pier: state("fct_p1er00"),
      trade: state("fct_trade0"),
      missing: state("fct_p1ans0"),
    }).toEqual({
      rivals: "····●·●·",
      allied: "●●●●·●·●",
      plans: "····●·●●",
      flooded: "●●●●●●●●",
      pier: "●●●●●●●●",
      trade: "●●●●●·●●",
      missing: "●●●●●·●●",
    });
    // As the graph at The Flood has it, in the sample as it is.
    const flood = graphAt(await load(SAMPLE), FLOOD).list.map((l) => l.text);
    expect(flood.filter((t) => /Ada Varn.*Ben Varn|Ben Varn.*Ada Varn/.test(t) && /rival/i.test(t))).toEqual([]);
  });

  it("puts an undated piece at the furthest point reached, an undated opening at the book's first time, and an event before a piece at one moment", async () => {
    const at = (d: string) => `{ at: ${d} }`;
    // S0 undated opening; S2 a flashback; S3 undated after it, back where the story was.
    const book = await load(made([undefined, at("2020-01-10"), at("2001-05-01"), undefined, at("2020-01-12")], [at("2020-01-10"), at("2020-01-11"), at("2001-05-02"), undefined]));
    expect(names(book)).toBe("S2 E2 E0 S0 S1 S3 E1 S4");
    // A year, then its January, then its first day.
    expect(names(await load(made([at("1390-01-01")], [at("1390-01-01"), at("1390-01"), at('"1390"')])))).toBe("E2 E1 E0 S0");
  });

  it("puts a dated event before a book with no times, or with days and no date for Day 1, and among them once it has one", async () => {
    const event = ["{ at: 2024-03-02 }"];
    expect(names(await load(made([undefined, undefined], event)))).toBe("E0 S0 S1");
    const days = ["{ day: 1 }", "{ day: 3 }", undefined];
    expect(names(await load(made(days, event)))).toBe("E0 S0 S1 S2");
    expect(names(await load(made(days, ["{ day: 2 }"])))).toBe("S0 E0 S1 S2");
    expect(names(await load(made(days, event, "calendar:\n  start: 2024-03-01\n")))).toBe("S0 E0 S1 S2");
  });

  it("is total, keeps the reading order in a book with no times, and places each undated piece no earlier than what's before it", async () => {
    const when = fc.option(fc.oneof(fc.integer({ min: -400, max: 400 }).map((d) => `{ day: ${d} }`), fc.integer({ min: 1000, max: 2100 }).map((y) => `{ at: "${y}" }`), fc.integer({ min: 1, max: 28 }).map((d) => `{ at: 2024-02-${String(d).padStart(2, "0")} }`)), { nil: undefined });
    await fc.assert(
      fc.asyncProperty(fc.array(when, { minLength: 1, maxLength: 8 }), fc.array(when, { maxLength: 5 }), fc.boolean(), async (scenes, events, dated) => {
        const files = (ws: typeof scenes) => made(ws, events, dated ? "calendar:\n  start: 2024-02-10\n" : "");
        const book = await load(files(scenes));
        const order = storyOrder(book);
        expect([...order.keys()].sort()).toEqual([...book.pieces.map((p) => p.id), ...book.entities.filter((e) => e.when).map((e) => e.id)].sort());
        const first = scenes.findIndex((w) => w);
        scenes.forEach((w, i) => {
          if (!w && first >= 0 && i > first) for (let j = 0; j < i; j++) if (scenes[j] || j > first) expect(order.get(book.pieces[j]!.id)!).toBeLessThan(order.get(book.pieces[i]!.id)!);
        });
        const plain = await load(files(scenes.map(() => undefined)));
        expect([...storyOrder(plain).keys()].filter((id) => id.startsWith("sc_"))).toEqual(plain.pieces.map((p) => p.id));
      }),
      { numRuns: 60 },
    );
  });
});

describe("a span that starts or ends at an event (D32)", () => {
  const files = (about: string, more: Record<string, string> = {}) =>
    sample({
      "bible/occasions/quarrel.md": event("hap_r0wr0w", "The quarrel", "{ day: 2, time: \"12:00\" }"),
      "bible/occasions/oath.md": event("hap_0ath00", "The oath"),
      "bible/facts/debt.md": fact("fct_debt00", "The debt", `fields:\n  about:\n${about}`),
      ...more,
    });
  const said = async (f: Record<string, string>) => (await validate(memorySource(f))).diagnostics.filter((d) => /^(E_|W_LINK|W_SPAN|W_FIELD)/.test(d.code)).map((d) => `${d.code} ${d.pointer}`);

  it("holds from the event and up to one, is named by it, and is found when it's deleted", async () => {
    const f = files(`    - { id: ${ADA}, since: hap_r0wr0w }\n    - { id: ${BEN}, until: hap_r0wr0w }\n`);
    expect(await said(f)).toEqual([]);
    const book = await load(f);
    const holding = (to: string) => across(book, (at) => linksOf(book, "fct_debt00", at).some((l) => l.other === to));
    expect(holding(ADA)).toBe("···●●·●●");
    expect(holding(BEN)).toBe("●●●··●··");
    expect(graphAt(book, BETRAYAL, { types: ["fact", "character"] }).list.map((l) => l.text)).toContain("The debt: About Ada Varn, from “The quarrel”, but not in “The Flood”");
    expect(spansNaming(book, "hap_r0wr0w").entries.map((e) => e.name)).toEqual(["The debt"]);
    expect(spansNaming(book, "hap_0ath00").entries).toEqual([]);
  });

  it("holds at the start of the book from an event before it, and not up to one", async () => {
    const book = await load(
      files(`    - { id: ${ADA}, since: hap_01d000 }\n    - { id: ${BEN}, until: hap_01d000 }\n    - { id: ${MIRELA}, until: sc_br1dg3 }\n`, { "bible/occasions/old.md": event("hap_01d000", "Long ago", '{ at: "1390" }') }),
    );
    expect(linksOf(book, "fct_debt00", { start: true }).map((l) => l.other)).toEqual([ADA, MIRELA]);
  });

  it("is refused at any other entry, warned of at an event with no time, and where it ends before it starts in the story", async () => {
    expect(await said(files(`    - { id: ${ADA}, since: ${BEN} }\n`))).toEqual(["E_REF_TYPE /fields/about/0/since"]);
    expect(await said(files(`    - { id: ${ADA}, since: hap_0ath00 }\n`))).toEqual(["W_SPAN_TIME /fields/about/0/since"]);
    expect(await said(files(`    - { id: ${ADA}, since: ${BETRAYAL}, until: hap_r0wr0w }\n`))).toEqual(["W_LINK_RANGE /fields/about/0"]);
    expect(await said(files(`    - { id: ${ADA}, since: ${BETRAYAL}, until: ${FLOOD} }\n`))).toEqual(["W_LINK_RANGE /fields/about/0"]);
    // Twice over spans that share none of the story, which they would by reading order.
    expect(await said(files(`    - { id: ${ADA}, until: ${BETRAYAL} }\n    - { id: ${ADA}, since: ${RIVET} }\n`))).toEqual([]);
  });

  it("a relationship that's backwards only by a flashback is a warning, so a book written before still compiles", async () => {
    const rel = (since: string, until: string) => ({
      ...made(["{ day: 2 }", "{ day: 1 }", "{ day: 3 }"]),
      "bible/characters/a.md": "---\nid: char_aaaaaa\nname: A\n---\n",
      "bible/characters/b.md": "---\nid: char_bbbbbb\nname: B\n---\n",
      "book.yaml": made([])["book.yaml"]! + "relationship_types:\n  - { key: knows, label: Knows }\n",
      "bible/relationships.yaml": `relationships:\n  - { id: rel_aaaaaa, from: char_aaaaaa, to: char_bbbbbb, type: knows, since: ${since}, until: ${until} }\n`,
    });
    expect(await said(rel("sc_aa0000", "sc_aa0001"))).toEqual(["W_LINK_RANGE /relationships/0"]);
    expect(await said(rel("sc_aa0002", "sc_aa0001"))).toEqual(["E_REL_RANGE /relationships/0"]);
    expect(await said(rel("sc_aa0001", "sc_aa0000"))).toEqual([]);
  });
});

it("reads 500 entries' fields at a scene within 100 ms, with 500 events", async () => {
  const id = (i: number) => String(i).padStart(4, "0");
  const files = made(Array.from({ length: 60 }, (_, i) => `{ day: ${i + 1} }`), Array.from({ length: 500 }, (_, i) => `{ at: "${1200 + i}" }`), "calendar:\n  start: 2024-03-01\n");
  for (let i = 0; i < 500; i++) files[`bible/facts/f${i}.md`] = fact(`fct_aa${id(i)}`, `F${i}`, `fields:\n  state: before\nchanges:\n  - { field: state, value: then, since: hap_aa${id(i)} }\n  - { field: state, value: later, since: sc_aa${id(i % 60)} }\n`);
  const book = await load(files);
  const facts = book.entities.filter((e) => e.type === "fact");
  const times = Array.from({ length: 5 }, () => {
    // A book as a change to it makes one: its order worked out afresh.
    const now = { ...book };
    const start = performance.now();
    for (const e of facts) fieldsAt(now, e, "sc_aa0030");
    return performance.now() - start;
  });
  expect(facts).toHaveLength(500);
  expect(fieldsAt(book, facts.find((e) => e.name === "F40")!, "sc_aa0030").fields["state"]).toBe("then");
  expect(Math.min(...times)).toBeLessThan(100);
});
