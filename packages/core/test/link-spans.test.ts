import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cardFields, changesOverBook, duplicateIds, heldValue, itemSpan, loadBook, memorySource, validate, writtenField, type Book, type Entity, type EntryFieldDef, type FieldValue, type Piece } from "../src/index.ts";
import { graphAt, graphKinds } from "../src/diagrams.ts";
import { bookLinks, linkKinds, linksAt, linksOf, linkStyle } from "../src/links.ts";
import "./kinds.ts";

/*
 * D29 (#408, #436): a link field's items hold over spans of their own, a link field may be two-way and
 * hold several types, and it says whether and how the graph draws it and whether its reverse is on cards.
 */

const dir = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
const CAMPAIGN: Record<string, string> = Object.fromEntries(
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.parentPath.includes(".github"))
    .map((e) => {
      const path = join(e.parentPath, e.name);
      return [path.slice(dir.length + 1), readFileSync(path, "utf8")];
    }),
);

const MARTA = "npc_ma7ra1", VOSS = "npc_v0ss01", KITH = "pc_k1th00", AYA = "pc_aya000";
const CHOIR = "fac_t1de00", WATCH = "fac_watch0";
const [S1, S2] = ["scn_0ne001", "scn_tw0002"];

/** book.yaml with these lines added under `entity_fields:`. */
const declaring = (lines: string) => CAMPAIGN["book.yaml"]! + `entity_fields:\n${lines}`;
/** An entry's file with these lines under `fields:`. */
const withFields = (path: string, lines: string) => CAMPAIGN[path]!.replace(/\n---\n?$/, `\nfields:\n${lines}---\n`);
const NPC_FACTIONS = `  npc:
    - key: factions
      holds: entries
      type: faction
      reverse: Member of
      item:
        - { key: role, kind: choice, values: [leader, member, agent] }
`;
const book = (files: Record<string, string>) => memorySource({ ...CAMPAIGN, ...files });
const said = async (files: Record<string, string>) => (await validate(book(files))).diagnostics.map((d) => [d.code, d.file, d.pointer]);

describe("a link field's declaration (D29)", () => {
  const ALLIED = `  npc:
    - { key: allied, label: Allied with, holds: entries, type: [npc, pc, faction], symmetric: true, style: { color: series-3, line: dashed } }
  pc:
    - { key: allied, label: Allied with, holds: entries, type: [npc, pc, faction], symmetric: true }
  faction:
    - { key: leader, holds: entry, type: npc, card: true, changes: true }
    - { key: goal, holds: long-text }
    - { key: patrons, holds: entries, type: npc, reverse: Patron of, reverse_card: true, graph: false }
`;

  it("reads a list of types, two-way, a style, the graph's say and a reverse on cards, and writes them back as read", async () => {
    const b = await loadBook(book({ "book.yaml": declaring(ALLIED) }));
    const npc = b.entityTypes.find((t) => t.key === "npc")!.fields!;
    expect(npc[0]).toEqual({ key: "allied", label: "Allied with", holds: "entries", type: ["npc", "pc", "faction"], symmetric: true, style: { color: "series-3", line: "dashed" } });
    const patrons = b.entityTypes.find((t) => t.key === "faction")!.fields!.find((f) => f.key === "patrons")!;
    expect(patrons).toEqual({ key: "patrons", holds: "entries", type: "npc", reverse: "Patron of", reverseCard: true, graph: false });
    expect(writtenField(patrons)).toEqual({ key: "patrons", holds: "entries", type: "npc", reverse: "Patron of", reverse_card: true, graph: false });
    expect(writtenField(npc[0]!)).toEqual({ key: "allied", label: "Allied with", holds: "entries", type: ["npc", "pc", "faction"], symmetric: true, style: { color: "series-3", line: "dashed" } });
    expect(await said({ "book.yaml": declaring(ALLIED) })).toEqual([]);
  });

  it("refuses a two-way field with a reverse, the new keys on a field that names no entries, and a type there isn't in a list", async () => {
    const bad = `  npc:
    - { key: allied, holds: entries, symmetric: true, reverse: Allied with }
    - { key: voice, holds: text, graph: false }
    - { key: kin, holds: entries, type: [npc, dragon] }
`;
    const codes = await said({ "book.yaml": declaring(bad) });
    expect(codes.filter(([c]) => c === "E_SCHEMA").length).toBeGreaterThanOrEqual(2);
    expect(codes).toContainEqual(["E_ENTITY_TYPE", "book.yaml", "/entity_fields/npc/2/type/1"]);
  });

  it("is one kind of link across the types that declare it, read the same from both ends, drawn undirected in its style", async () => {
    const b = await loadBook(book({ "book.yaml": declaring(ALLIED), "codex/npcs/voss.md": withFields("codex/npcs/voss.md", `  allied: [${KITH}, ${CHOIR}]\n`) }));
    const kinds = linkKinds(b).filter((k) => k.key === "*.allied");
    expect(kinds).toHaveLength(1);
    expect(kinds[0]).toMatchObject({ label: "Allied with", reverse: "Allied with", title: "Allied with", symmetric: true });
    expect(linksOf(b, KITH).filter((l) => l.link.field).map((l) => [l.label, l.other])).toEqual([["Allied with", VOSS]]);
    expect(linksOf(b, CHOIR).filter((l) => l.link.field).map((l) => [l.label, l.other])).toEqual([["Allied with", VOSS]]);
    expect(linkStyle(b, "*.allied")).toEqual({ slot: "series-3", line: "dashed" });
    const edge = graphAt(b, S1).edges.find((e) => e.source === VOSS && e.target === KITH)!;
    expect(edge).toMatchObject({ directed: false, tone: "series-3", line: "dashed", label: "Allied with" });
  });

  it("is said twice when both ends write it over a shared span, once otherwise", async () => {
    const both = {
      "book.yaml": declaring(ALLIED),
      "codex/npcs/voss.md": withFields("codex/npcs/voss.md", `  allied: [${KITH}]\n`),
      "codex/player-characters/kith.md": withFields("codex/player-characters/kith.md", `  allied: [${VOSS}]\n`),
    };
    expect((await said(both)).filter(([c]) => c === "W_FIELD_DUPLICATE")).toEqual([["W_FIELD_DUPLICATE", "codex/npcs/voss.md", "/fields/allied/0"]]);
    // One end ended it at session 2, the other took it up there: two spans, said once each.
    const apart = { ...both, "codex/npcs/voss.md": withFields("codex/npcs/voss.md", `  allied: [{ id: ${KITH}, until: ${S2} }]\n`), "codex/player-characters/kith.md": withFields("codex/player-characters/kith.md", `  allied: [{ id: ${VOSS}, since: ${S2} }]\n`) };
    expect((await said(apart)).filter(([c]) => c === "W_FIELD_DUPLICATE")).toEqual([]);
  });

  it("keeps a field's links off the graph with graph: false", async () => {
    const b = await loadBook(book({ "book.yaml": declaring(ALLIED), "codex/factions/tide-choir.md": withFields("codex/factions/tide-choir.md", `  patrons: [${MARTA}]\n`) }));
    expect(bookLinks(b).some((l) => l.kind === "faction.patrons")).toBe(true);
    expect(graphKinds(b).map((k) => k.key)).not.toContain("faction.patrons");
    expect(graphAt(b, S1).edges.filter((e) => e.source === CHOIR && e.target === MARTA)).toEqual([]);
  });
});

describe("a list link's items, each with its own span (D29)", () => {
  const marta = (items: string) => ({ "book.yaml": declaring(NPC_FACTIONS), "codex/npcs/marta.md": withFields("codex/npcs/marta.md", `  factions:\n${items}`) });

  it("hold from since up to until, with a note, and one entry may be named twice over spans that don't share a piece", async () => {
    const b = await loadBook(book(marta(`    - { id: ${WATCH}, role: member, until: ${S2} }\n    - { id: ${CHOIR}, role: agent, since: ${S2}, note: Turned by Voss. }\n    - { id: ${WATCH}, since: ${S2} }\n`)));
    const mine = linksOf(b, MARTA).filter((l) => l.link.field);
    expect(mine.map((l) => [l.other, l.link.since, l.link.until, l.link.details, l.link.note])).toEqual([
      [WATCH, undefined, S2, " (member)", undefined],
      [CHOIR, S2, undefined, " (agent)", "Turned by Voss."],
      [WATCH, S2, undefined, "", undefined],
    ]);
    expect(linksAt(b, S1).filter((l) => l.field && l.from === MARTA).map((l) => l.to)).toEqual([WATCH]);
    expect(linksAt(b, S2).filter((l) => l.field && l.from === MARTA).map((l) => l.to)).toEqual([CHOIR, WATCH]);
    expect(new Set(mine.map((l) => l.link.id)).size).toBe(3);
    expect(await said(marta(`    - { id: ${WATCH}, role: member, until: ${S2} }\n    - { id: ${WATCH}, since: ${S2} }\n`))).toEqual([]);
  });

  it("change over the book, and a card shows those holding there: at the end, without one", async () => {
    const b = await loadBook(book(marta(`    - { id: ${WATCH}, until: ${S2} }\n    - { id: ${CHOIR}, since: ${S2} }\n`)));
    const e = b.entities.find((x) => x.id === MARTA)!;
    expect(changesOverBook(b, e)).toBe(true);
    const shows = (at?: string) => heldValue(b, e.fields["factions"], at);
    expect(shows(S1)).toEqual([{ id: WATCH, until: S2 }]);
    expect(shows(S2)).toEqual([{ id: CHOIR, since: S2 }]);
    expect(shows()).toEqual([{ id: CHOIR, since: S2 }]);
    // Shown at a piece, the file is untouched: what's written back keeps both.
    expect(e.fields["factions"]).toHaveLength(2);
    const card = { ...b, entityTypes: b.entityTypes.map((t) => (t.key === "npc" ? { ...t, fields: t.fields!.map((f) => (f.key === "factions" ? { ...f, card: true } : f)) } : t)) };
    expect(cardFields(card, e, S1)).toEqual(["The Watch"]);
    expect(cardFields(card, e)).toEqual(["The Tide Choir"]);
  });

  it("are checked: a piece there isn't, an end at or before the start, and one entry twice over a shared span", async () => {
    const codes = await said(marta(`    - { id: ${WATCH}, since: ${S2}, until: ${S1} }\n    - { id: ${CHOIR}, since: scn_n0n0n0 }\n    - { id: ${CHOIR} }\n`));
    expect(codes).toContainEqual(["W_LINK_RANGE", "codex/npcs/marta.md", "/fields/factions/0"]);
    expect(codes).toContainEqual(["E_DANGLING_REF", "codex/npcs/marta.md", "/fields/factions/1/since"]);
    expect(codes).toContainEqual(["W_FIELD_DUPLICATE", "codex/npcs/marta.md", "/fields/factions"]);
    expect(codes.filter(([c]) => c === "W_FIELD_VALUE")).toEqual([]);
  });

  it("leave a detail declared as since (D28's time) a detail, not a span", async () => {
    const decl = `  npc:\n    - key: factions\n      holds: entries\n      type: faction\n      item:\n        - { key: since, kind: time }\n`;
    const files = { "book.yaml": declaring(decl), "codex/npcs/marta.md": withFields("codex/npcs/marta.md", `  factions:\n    - { id: ${WATCH}, since: the flood }\n    - { id: ${CHOIR}, since: ${S2} }\n`) };
    const b = await loadBook(book(files));
    expect(linksAt(b, S1).filter((l) => l.field && l.from === MARTA).map((l) => [l.to, l.details])).toEqual([
      [WATCH, " (the flood)"],
      [CHOIR, ` (${S2})`],
    ]);
    expect(itemSpan({ id: CHOIR, since: S2 }, [{ key: "since", label: "Since", kind: "time" }])).toEqual({});
    expect((await said(files)).filter(([c]) => c === "W_FIELD_VALUE" || c === "E_DANGLING_REF")).toEqual([]);
  });

  it("hold exactly over their own spans, for any spans over any reading order (property)", async () => {
    const base = await loadBook(book({ "book.yaml": declaring(NPC_FACTIONS) }));
    const pieces = Array.from({ length: 12 }, (_, i) => ({ id: `scn_p${String(i).padStart(4, "0")}a` }) as Piece);
    const bound = fc.option(fc.integer({ min: 0, max: pieces.length - 1 }), { nil: undefined });
    const item = fc.record({ to: fc.constantFrom(WATCH, CHOIR), since: bound, until: bound, role: fc.constantFrom(undefined, "member", "agent") });
    fc.assert(
      fc.property(fc.array(item, { maxLength: 6 }), (items) => {
        const factions = items.map((x) => ({ id: x.to, ...(x.role ? { role: x.role } : {}), ...(x.since !== undefined ? { since: pieces[x.since]!.id } : {}), ...(x.until !== undefined ? { until: pieces[x.until]!.id } : {}) }));
        const entities = base.entities.map((e): Entity => (e.id === MARTA ? { ...e, fields: { factions } } : e));
        const b: Book = { ...base, pieces, entities };
        // An item written twice alike is one link; an entry named again with no span of its own, the first says it (D28).
        const seen = new Set<string>(), plain = new Set<string>();
        const read = items.filter((x, i) => {
          const same = JSON.stringify(factions[i]);
          if (seen.has(same)) return false;
          seen.add(same);
          if (x.since !== undefined || x.until !== undefined) return true;
          if (plain.has(x.to)) return false;
          plain.add(x.to);
          return true;
        });
        pieces.forEach((p, here) => {
          // Plainly: an item holds at a piece within its span (an empty span, nowhere), and an entry held twice there reads twice.
          const expected = read.filter((x) => (x.since ?? -1) <= here && here < (x.until ?? Infinity)).map((x) => x.to).sort();
          const got = linksAt(b, p.id).filter((l) => l.field && l.from === MARTA).map((l) => l.to).sort();
          expect(got).toEqual(expected);
        });
      }),
    );
  });

  it("aren't repeats where one entry is named over spans apart, given the reading order", () => {
    const order = new Map([S1, S2].map((id, i) => [id, i]));
    const list: FieldValue = [{ id: WATCH, until: S2 }, { id: WATCH, since: S2 }];
    expect(duplicateIds(list, order)).toEqual([]);
    expect(duplicateIds(list)).toEqual([WATCH]);
    expect(duplicateIds([{ id: WATCH }, { id: WATCH, since: S2 }], order)).toEqual([WATCH]);
  });
});

describe("the server keeps D29's keys when a type's fields are saved", () => {
  it("writes them back as book.yaml has them", () => {
    const f: EntryFieldDef = { key: "allied", holds: "entries", type: ["npc", "pc"], symmetric: true, graph: false, style: { line: "dotted" } };
    expect(writtenField(f)).toEqual({ key: "allied", holds: "entries", type: ["npc", "pc"], symmetric: true, graph: false, style: { line: "dotted" } });
  });
});
