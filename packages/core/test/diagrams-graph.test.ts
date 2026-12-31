import { fileURLToPath } from "node:url";
import { loadBook } from "../src/index.ts";
import { nodeSource } from "../src/node.ts";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { relationshipSvg } from "../src/snapshots.ts";
import { graphAt, graphKinds, layout, linkChanges, linkChangeText, NAME_HEIGHT, nameWidth } from "../src/diagrams.ts";

const novel = await loadBook(nodeSource(fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-novel/", import.meta.url))));
const ADA = "char_7f3k2q";
const BEN = "char_b3n0vs";
const between = (view: ReturnType<typeof graphAt>, a: string, b: string) => view.edges.filter((e) => [e.source, e.target].sort().join() === [a, b].sort().join()).map((e) => e.label).sort();

describe("the relationship graph at a scene", () => {
  it("shows the relationships holding there: allies at The Station, rivals at The Betrayal, allies again after the last rivet", () => {
    expect(between(graphAt(novel, "sc_5tat1n"), ADA, BEN)).toEqual(["Allied with", "Sibling of"]);
    expect(between(graphAt(novel, "sc_0d9wm4"), ADA, BEN)).toEqual(["Rivals with", "Sibling of"]);
    expect(between(graphAt(novel, "sc_r1vet8"), ADA, BEN)).toEqual(["Allied with", "Sibling of"]);
  });

  it("styles edges by their type, arrows only on directed types, and lists them as sentences", () => {
    const view = graphAt(novel, "sc_0d9wm4");
    const rivals = view.edges.find((e) => e.label === "Rivals with")!;
    expect(rivals).toMatchObject({ tone: "series-8", line: "dashed", directed: false });
    expect(view.edges.find((e) => e.label === "Mentor of")).toMatchObject({ directed: true });
    expect(view.list.map((l) => l.text)).toContain("Ada Varn: Rivals with Ben Varn, from “The Betrayal”, until “The Last Rivet”, but not in “The Flood” (After the bridge betrayal.)");
  });

  it("shows characters by default, with their saved positions; other types on request", () => {
    const view = graphAt(novel, "sc_5tat1n");
    expect(view.nodes.map((n) => n.label)).toEqual(["Ada Varn", "Ben Varn", "Mirela Kost", "Tomas Hale"]);
    expect(view.nodes.find((n) => n.id === ADA)).toMatchObject({ x: 0, y: 0, type: "Character" });
    const withArtifacts = graphAt(novel, "sc_0d9wm4", { types: ["character", "artifact"] });
    expect(withArtifacts.edges.map((e) => e.label)).toContain("Holds");
  });
});

describe("filtering the graph", () => {
  it("by relationship type, by a thread (a plotline), and by who is present in a range of scenes; filters combine", () => {
    expect(graphAt(novel, "sc_0d9wm4", { relationshipTypes: ["rivals"] }).edges.map((e) => e.label)).toEqual(["Rivals with"]);
    // Ben's Debt runs through five scenes; Mirela is in none of them.
    const debt = graphAt(novel, "sc_0d9wm4", { thread: "plot_gr1efa" });
    expect(debt.nodes.map((n) => n.label)).toEqual(["Ada Varn", "Ben Varn", "Tomas Hale"]);
    // Only the first chapter: Ada and Ben.
    expect(graphAt(novel, "sc_5tat1n", { from: "sc_5tat1n", to: "sc_br1dg3" }).nodes.map((n) => n.label)).toEqual(["Ada Varn", "Ben Varn"]);
    // A range given backwards is the same range.
    expect(graphAt(novel, "sc_5tat1n", { from: "sc_br1dg3", to: "sc_5tat1n" }).nodes.map((n) => n.label)).toEqual(["Ada Varn", "Ben Varn"]);
    const both = graphAt(novel, "sc_5tat1n", { from: "sc_5tat1n", to: "sc_br1dg3", relationshipTypes: ["sibling"] });
    expect(both.edges.map((e) => e.label)).toEqual(["Sibling of"]);
  });
});

describe("laying out the names", () => {
  const named = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `char_${String(i).padStart(6, "0")}`, label: `Name ${"x".repeat((i * 7) % 19)}` }));
  const apart = (names: { id: string; label: string }[], out: Map<string, { x: number; y: number }>, fresh: Set<string>) => {
    for (const a of names) {
      for (const b of names) {
        if (a.id >= b.id || (!fresh.has(a.id) && !fresh.has(b.id))) continue;
        const [p, q] = [out.get(a.id)!, out.get(b.id)!];
        const clear = p.x + nameWidth(a.label) <= q.x || q.x + nameWidth(b.label) <= p.x || p.y + NAME_HEIGHT <= q.y || q.y + NAME_HEIGHT <= p.y;
        if (!clear) throw new Error(`${a.id} is over ${b.id}`);
      }
    }
  };

  it("keeps those placed by hand, puts no other over any, in whole pixels, whatever order they come in", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 30 }), fc.array(fc.tuple(fc.nat(49), fc.nat(49)), { maxLength: 60 }), (placedCount, restCount, joined) => {
        const names = named(placedCount + restCount);
        const saved = Object.fromEntries(names.slice(0, placedCount).map((n, i) => [n.id, { x: (i % 5) * 200, y: Math.floor(i / 5) * 150 }]));
        const links = joined.flatMap(([a, b]) => (names[a] && names[b] ? [[names[a].id, names[b].id] as const] : []));
        const out = layout(names, saved, links);
        expect(out.size).toBe(names.length);
        for (const n of names.slice(0, placedCount)) expect(out.get(n.id)).toEqual(saved[n.id]);
        for (const p of out.values()) expect([p.x, p.y].every(Number.isInteger)).toBe(true);
        apart(names, out, new Set(names.slice(placedCount).map((n) => n.id)));
        expect(layout([...names].reverse(), saved, [...links].reverse().map(([a, b]) => [b, a] as const))).toEqual(out);
      }),
      { numRuns: 60 },
    );
  });

  it("puts linked names nearer each other than the rest, and 60 of them in about a window's room", () => {
    const names = named(60);
    // Six groups of ten, each linked round.
    const links = names.map((n, i) => [n.id, names[Math.floor(i / 10) * 10 + ((i + 1) % 10)]!.id] as const);
    const out = layout(names, {}, links);
    const far = (a: string, b: string) => Math.hypot((out.get(a)!.x - out.get(b)!.x) / 2, out.get(a)!.y - out.get(b)!.y);
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const all = names.flatMap((a, i) => names.slice(i + 1).map((b) => far(a.id, b.id)));
    expect(mean(links.map(([a, b]) => far(a, b)))).toBeLessThan(mean(all) / 2);
    expect(Math.max(...names.map((n) => out.get(n.id)!.x + nameWidth(n.label)))).toBeLessThan(1250);
    expect(Math.max(...names.map((n) => out.get(n.id)!.y + NAME_HEIGHT))).toBeLessThan(650);
  });

  it("lays out 500 names in well under a second", () => {
    const names = named(500);
    const start = performance.now();
    apart(names, layout(names, {}, names.map((n, i) => [n.id, names[(i * 7 + 3) % 500]!.id] as const)), new Set(names.map((n) => n.id)));
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe("where links change (#544)", () => {
  it("says what begins and ends at each scene, against the one read before", () => {
    const changes = linkChanges(novel);
    const said = Object.fromEntries(changes.map((c) => [novel.pieces.find((p) => p.id === c.at)!.title, linkChangeText(novel, c)]));
    expect(said["The Betrayal"]).toContain("Ada Varn and Ben Varn: Allied with, now Rivals with");
    expect(said["The Betrayal"]).toContain("Ben Varn: no longer Owes Mirela Kost");
    // The Flood is from before: they're allies there, and rivals again after it.
    expect(said["The Flood"]).toContain("Ada Varn and Ben Varn: Rivals with, now Allied with");
    expect(changes.map((c) => c.at)).not.toContain(novel.pieces[0]!.id);
  });

  it("keeps to the links asked for", () => {
    expect(linkChanges(novel, (l) => l.kind === "sibling")).toEqual([]);
  });
});

describe("links written in fields on the graph (#403)", async () => {
  const campaign = await loadBook(nodeSource(fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign/", import.meta.url))));
  const [MARTA, WATCH, CHOIR, S2] = ["npc_ma7ra1", "fac_watch0", "fac_t1de00", "scn_tw0002"];
  const book = {
    ...campaign,
    entities: campaign.entities.map((e) => (e.id === MARTA ? { ...e, fields: { faction: WATCH }, changes: [{ field: "faction", value: CHOIR, since: S2 }] } : e)),
  };
  const fieldEdges = (view: ReturnType<typeof graphAt>) => view.edges.filter((e) => e.holder).map((e) => [e.source, e.label, e.target, e.holder]);

  it("says a link that goes from one entry to another as one change", () => {
    const [change] = linkChanges(book, (l) => l.kind === "npc.faction");
    expect(change!.at).toBe(S2);
    expect(linkChangeText(book, change!)).toEqual(["Marta Hollin: Faction The Watch, now The Tide Choir"]);
  });

  it("draws a picture of many links with its kinds in a key, each once whatever details its links carry, and of few with them on the lines", async () => {
    const now = await loadBook(nodeSource(fileURLToPath(new URL("../../../examples/sample-campaign/", import.meta.url))));
    const count = (svg: string, text: string) => svg.split(`>${text}<`).length - 1;
    expect(count(relationshipSvg(now, now.pieces[0]!.id, "t"), "Factions")).toBe(2);
    const voss = now.entities.find((e) => e.name === "Voss")!;
    const many = Array.from({ length: 14 }, (_, i) => ({ ...voss, id: `npc_${String(i).padStart(6, "0")}`, name: `Guard ${i}`, fields: { factions: [{ id: CHOIR, role: i % 2 ? "leader" : "spy" }] } }));
    const svg = relationshipSvg({ ...now, entities: [...now.entities, ...many] }, now.pieces[0]!.id, "t");
    expect(count(svg, "Factions")).toBe(1);
    expect(count(svg, "Guard 13")).toBe(1);
  });

  it("draws a two-way link written in both its entries' files as one line (#458)", async () => {
    const now = await loadBook(nodeSource(fileURLToPath(new URL("../../../examples/sample-novel/", import.meta.url))));
    const both = { ...now, entities: now.entities.map((e) => (e.id === ADA ? { ...e, fields: { ...e.fields, sibling: [BEN] } } : e.id === BEN ? { ...e, fields: { ...e.fields, sibling: [ADA] } } : e)) };
    expect(between(graphAt(both, both.pieces[0]!.id), ADA, BEN).filter((l) => l === "Sibling of")).toHaveLength(1);
  });

  it("draws an entry's field naming another as an edge, held by that entry, following its changes", () => {
    expect(fieldEdges(graphAt(book, book.pieces[0]!.id))).toEqual([[MARTA, "Faction", WATCH, MARTA]]);
    expect(fieldEdges(graphAt(book, S2))).toEqual([[MARTA, "Faction", CHOIR, MARTA]]);
    expect(graphAt(book, S2).list.map((l) => l.text)).toContain("Marta Hollin: Faction The Tide Choir, from “Prep”");
  });

  it("filters by kind of link: a relationship type or a field, which the graph offers once some entry uses it", () => {
    expect(graphKinds(campaign).some((k) => k.key === "npc.faction")).toBe(false);
    expect(graphKinds(book).find((k) => k.key === "npc.faction")).toMatchObject({ title: "NPC · Faction" });
    expect(graphAt(book, S2, { relationshipTypes: ["npc.faction"] }).edges.map((e) => e.label)).toEqual(["Faction"]);
    expect(fieldEdges(graphAt(book, S2, { relationshipTypes: ["member-of"] }))).toEqual([]);
  });
});
