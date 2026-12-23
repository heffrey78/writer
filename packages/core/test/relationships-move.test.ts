import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bookLinks, linksAt, linkStyle, loadBook, memorySource, migration, readManifest, relationshipsMove, relationshipsMovePlan, validateBook, type Book, type Link, type LinksAt } from "../src/index.ts";

/*
 * The move (D29, #441): a book's relationships become links in its entries, and its relationship types
 * link fields, raising it to format 4. The links at every piece, and at the start and the end, are the
 * same before and after: the same pairs, the same way round as their labels read, the same notes.
 */

const examples = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3", import.meta.url));

/** A book's files, as text, from disk. */
function filesOf(dir: string, at = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(dir, at))) {
    if (name === ".git") continue;
    const path = at ? `${at}/${name}` : name;
    if (statSync(join(dir, path)).isDirectory()) Object.assign(out, filesOf(dir, path));
    else if (/\.(md|ya?ml|txt|json)$/.test(name)) out[path] = readFileSync(join(dir, path), "utf8");
  }
  return out;
}

/** The files once `writes` are made. */
function applied(files: Record<string, string>, writes: readonly { path: string; content: string | null }[]): Record<string, string> {
  const out = { ...files };
  for (const w of writes) {
    if (w.content === null) delete out[w.path];
    else out[w.path] = w.content;
  }
  return out;
}

/** A link as the move must keep it: its ends and labels, the same whichever end writes it; its note and details. */
function comparable(book: Book, l: Link): string {
  const label = (id: string) => book.entities.find((e) => e.id === id)?.name ?? id;
  const tail = `${l.note ?? ""}|${l.details}`;
  if (l.symmetric) return `${[label(l.from), label(l.to)].sort().join(" ~ ")} : ${l.label} : ${tail}`;
  const one = `${label(l.from)} > ${label(l.to)} : ${l.label} / ${l.reverse}`;
  const other = `${label(l.to)} > ${label(l.from)} : ${l.reverse} / ${l.label}`;
  return `${one < other ? one : other} : ${tail}`;
}

/**
 * The links at every piece, and at the start and end, each as `comparable` says. The same pair twice at
 * a piece, which relationships.yaml allowed and a field can't hold, is one link there, its notes joined.
 */
function everywhere(book: Book): Record<string, string[]> {
  const ats: [string, LinksAt][] = [["start", { start: true }], ...book.pieces.map((p): [string, LinksAt] => [p.id, p.id]), ["end", { end: true }]];
  return Object.fromEntries(ats.map(([name, at]) => [name, [...new Set(linksAt(book, at).map((l) => comparable(book, { ...l, note: undefined })))].sort()]));
}

/** Each note at each piece, by its pair, merged ones split again. */
function notesEverywhere(book: Book): Record<string, string[]> {
  const ats: [string, LinksAt][] = [["start", { start: true }], ...book.pieces.map((p): [string, LinksAt] => [p.id, p.id]), ["end", { end: true }]];
  return Object.fromEntries(ats.map(([name, at]) => [name, [...new Set(linksAt(book, at).flatMap((l) => (l.note ?? "").split(/(?<=\.) /).filter(Boolean).map((n) => `${comparable(book, { ...l, note: undefined })} :: ${n}`)))].sort()]));
}

/** The pairs of entries linked at every piece, and at the start and end, whichever end holds each and whatever it's called: the same under a fold (#442). */
function pairsEverywhere(book: Book): Record<string, string[]> {
  const ats: [string, LinksAt][] = [["start", { start: true }], ...book.pieces.map((p): [string, LinksAt] => [p.id, p.id]), ["end", { end: true }]];
  return Object.fromEntries(ats.map(([name, at]) => [name, [...new Set(linksAt(book, at).map((l) => [l.from, l.to].sort().join(" ~ ")))].sort()]));
}

/** The sample campaign with Member of renamed to a kind no default field takes, so it moves as a field of its own (#441). */
function unfolded(files: Record<string, string>): Record<string, string> {
  return { ...files, "book.yaml": files["book.yaml"]!.replace("key: member-of", "key: sworn-to"), "codex/relationships.yaml": files["codex/relationships.yaml"]!.replaceAll("type: member-of", "type: sworn-to") };
}

async function move(files: Record<string, string>, sides?: Record<string, "from" | "to">) {
  const before = await loadBook(memorySource(files));
  const moved = await relationshipsMove(memorySource(files), sides ? { sides } : {});
  if (!moved.moved) throw new Error("nothing moved");
  const after = applied(files, moved.writes);
  return { before, moved, files: after, book: await loadBook(memorySource(after)) };
}

/** Every line of `was`, in order, in `now`: nothing taken out or changed, only added. */
function onlyAdded(was: string, now: string) {
  const lines = now.split("\n");
  let i = 0;
  for (const line of was.split("\n")) {
    while (i < lines.length && lines[i] !== line) i++;
    expect(i, `“${line}” kept`).toBeLessThan(lines.length);
    i++;
  }
}

describe("the move", () => {
  it("moves the sample campaign: format 4, no relationship types or store, the same links everywhere, and entry files only added to", async () => {
    const files = unfolded(filesOf(join(examples, "sample-campaign")));
    const { before, moved, files: after, book } = await move(files);
    expect((await readManifest(memorySource(after)))!.version).toBe(4);
    expect(after["book.yaml"]).not.toMatch(/relationship_types/);
    expect(after["codex/relationships.yaml"]).toBeUndefined();
    expect(book.relationships).toEqual([]);
    expect(book.relationshipTypes).toEqual([]);
    expect(everywhere(book)).toEqual(everywhere(before));
    expect(validateBook(book).filter((d) => d.severity === "error")).toEqual([]);
    for (const w of moved.writes) if (w.content !== null && w.path.endsWith(".md")) onlyAdded(files[w.path]!, w.content);
    expect(after["codex/npcs/marta.md"]).toContain("  sworn_to:\n    - id: fac_watch0\n      until: scn_tw0002\n    - id: fac_t1de00\n      since: scn_tw0002\n");
    expect(moved.message).toBe("4 relationships moved into 3 entries as links");
  });

  it("moves every sample book with relationships, each keeping its links everywhere, drawn in their colours, and validating clean", async () => {
    // Each pair of entries' links, by the colours the graph draws them in: a kind without a colour of
    // its own takes its place's, and the move changes the places, so it writes down any that would move.
    const colours = (book: Book) => {
      const out: Record<string, string[]> = {};
      for (const l of bookLinks(book)) (out[[l.from, l.to].sort().join(" ~ ")] ??= []).push(linkStyle(book, l.kind).slot);
      return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.sort()]));
    };
    for (const name of readdirSync(examples)) {
      const files = filesOf(join(examples, name));
      const was = await loadBook(memorySource(files));
      if (!was.relationships.length && !was.relationshipTypes.length) continue;
      const { before, book } = await move(files);
      expect(pairsEverywhere(book), name).toEqual(pairsEverywhere(before));
      expect(colours(book), name).toEqual(colours(before));
      expect(validateBook(book).filter((d) => d.severity === "error"), name).toEqual([]);
    }
  });

  it("lists the kinds of relationship with none written, and leaves out those the writer says, never one with a relationship (#458)", async () => {
    const files = unfolded(filesOf(join(examples, "sample-campaign")));
    files["book.yaml"] += "  - key: mentor\n    label: Mentor of\n    from_types: [npc]\n    to_types: [npc]\n  - key: loves\n    label: Loves\n    from_types: [npc]\n    to_types: [npc]\n";
    const plan = await relationshipsMovePlan(memorySource(files), {});
    expect(plan!.unused).toEqual(expect.arrayContaining([{ key: "mentor", label: "Mentor of" }, { key: "loves", label: "Loves" }]));
    expect(plan!.unused.map((k) => k.key)).not.toContain("sworn-to");
    const before = await loadBook(memorySource(files));
    const moved = await relationshipsMove(memorySource(files), { leaveOut: ["mentor", "sworn-to"] });
    if (!moved.moved) throw new Error("nothing moved");
    const book = await loadBook(memorySource(applied(files, moved.writes)));
    const keys = book.entityTypes.find((t) => t.key === "npc")!.fields!.map((f) => f.key);
    expect(keys).toContain("loves");
    expect(keys).toContain("sworn_to");
    expect(keys).not.toContain("mentor");
    expect(moved.message).toContain("left out, with none written: Mentor of");
    expect(everywhere(book)).toEqual(everywhere(before));
  });

  it("writes a two-way relationship recorded from both ends once, in one end's file (#458)", async () => {
    const files = unfolded(filesOf(join(examples, "sample-campaign")));
    files["book.yaml"] += "  - key: partner\n    label: Partner of\n    symmetric: true\n    from_types: [npc]\n    to_types: [npc]\n";
    files["codex/relationships.yaml"] += "  - { id: rel_par001, from: npc_ma7ra1, to: npc_v0ss01, type: partner, note: Since the flood. }\n  - { id: rel_par002, from: npc_v0ss01, to: npc_ma7ra1, type: partner }\n";
    const { before, files: after, book } = await move(files);
    expect(bookLinks(book).filter((l) => l.label === "Partner of")).toHaveLength(1);
    expect(after["codex/npcs/marta.md"]).toContain("  partner:\n    - id: npc_v0ss01\n      note: Since the flood.\n");
    expect(after["codex/npcs/voss.md"]).not.toContain("partner");
    expect(everywhere(book)).toEqual(everywhere(before));
    expect(validateBook(book).map((d) => d.code)).not.toContain("W_FIELD_DUPLICATE");
  });

  it("writes a kind of link in its other end's entries, under its reverse, where the writer says so", async () => {
    const files = unfolded(filesOf(join(examples, "sample-campaign")));
    const { before, files: after, book } = await move(files, { "sworn-to": "to" });
    expect(after["codex/factions/tide-choir.md"]).toMatch(/ {2}has_member:\n {4}- id: npc_ma7ra1\n {6}since: scn_tw0002\n {4}- npc_v0ss01\n/);
    expect(after["codex/npcs/marta.md"]).toBe(files["codex/npcs/marta.md"]);
    expect(everywhere(book)).toEqual(everywhere(before));
  });

  it("folds owns into the item's Held by and gives into the quest's Given by; one that can't be held there keeps a field of its own, in the item, as the kind says", async () => {
    const files = filesOf(join(examples, "sample-campaign"));
    files["book.yaml"] += "  - key: owns\n    label: Owns\n    inverse_label: Owned by\n    to_types: [item]\n  - key: gives\n    label: Gives the quest\n    inverse_label: Given by\n    from_types: [npc]\n    to_types: [quest]\n";
    files["codex/items/lantern.md"] = "---\nid: itm_1ant00\nname: The Lantern\n---\n";
    files["codex/relationships.yaml"] +=
      "  - {id: rel_own001, from: npc_v0ss01, to: itm_c1apr0, type: owns}\n" +
      "  - {id: rel_g1ve01, from: npc_v0ss01, to: qst_be11s0, type: gives}\n" +
      // A note a one-entry field can't hold: kept in a field of its own.
      "  - {id: rel_own002, from: npc_ma7ra1, to: itm_1ant00, type: owns, note: Lent by her mother.}\n";
    const { before, files: after, book } = await move(files);
    expect(after["codex/items/clapper.md"]).toContain("fields:\n  held_by: npc_v0ss01\n");
    expect(after["codex/quests/the-bell.md"]).toContain("fields:\n  given_by: npc_v0ss01\n");
    expect(after["codex/items/lantern.md"]).toContain("fields:\n  owned_by:\n    - id: npc_ma7ra1\n      note: Lent by her mother.\n");
    expect(book.entityTypes.find((t) => t.key === "item")!.fields!.find((f) => f.key === "owned_by")).toMatchObject({ label: "Owned by", reverse: "Owns" });
    // Owns names no type it starts from: an item may be owned by any entry.
    expect(book.entityTypes.find((t) => t.key === "item")!.fields!.find((f) => f.key === "owned_by")!.type).toBeUndefined();
    expect(pairsEverywhere(book)).toEqual(pairsEverywhere(before));
  });

  it("a two-way kind folds into the kind's default field, declared on each type it links", async () => {
    const files = filesOf(join(examples, "sample-campaign"));
    const { files: after, book } = await move(files);
    const allied = book.entityTypes.filter((t) => (t.fields ?? []).some((f) => f.key === "allied"));
    expect(allied.map((t) => t.key)).toEqual(["npc", "pc", "faction"]);
    for (const t of allied) expect(t.fields!.find((f) => f.key === "allied")).toMatchObject({ key: "allied", label: "Allied with", holds: "entries", type: ["npc", "pc", "faction"], symmetric: true });
    expect(Object.entries(after).filter(([, text]) => text.includes("allied:\n    - pc_")).map(([path]) => path)).toHaveLength(1);
  });

  it("puts a kind of relationship naming no types, with none written, on the kind's people where its graph names no types", async () => {
    const files = filesOf(join(examples, "sample-journal"));
    files["book.yaml"] = files["book.yaml"]!.replace("relationship_types:\n", "relationship_types:\n  - key: knows-of\n    label: Knows of\n");
    const moved = await relationshipsMove(memorySource(files));
    if (!moved.moved) throw new Error("not moved");
    expect(moved.unplaced).toEqual([]);
    expect(moved.fields.filter((f) => f.field.label === "Knows of").map((f) => f.type)).toEqual(["person"]);
  });

  it("writes the same pair twice over spans that share a scene as one item over both, keeping both notes", async () => {
    const files = filesOf(join(examples, "sample-campaign"));
    // Marta in the Watch until Session 2, written with a note, and again from Session 1 on, with another.
    files["codex/relationships.yaml"] = files["codex/relationships.yaml"]!.replace("type: member-of, until: scn_tw0002}", "type: member-of, until: scn_tw0002, note: Sworn at the bell.}");
    files["codex/relationships.yaml"] += "  - id: rel_dup001\n    from: npc_ma7ra1\n    to: fac_watch0\n    type: member-of\n    since: scn_tw0001\n    note: Sworn in again.\n";
    const { files: after } = await move(unfolded(files));
    expect(after["codex/npcs/marta.md"]).toContain("  sworn_to:\n    - id: fac_t1de00\n      since: scn_tw0002\n    - id: fac_watch0\n      note: Sworn at the bell. Sworn in again.\n---\n");
  });

  it("refuses, writing nothing, while anything names a relationship by its ID", async () => {
    const files = filesOf(join(examples, "sample-campaign"));
    files["notes/about-marta.md"] = "---\nid: note_ab0ut1\ntitle: About Marta\n---\n\nSee rel_ma7w01 for when she left.\n";
    const result = await migration(memorySource(files), { links: true });
    expect(result).toMatchObject({ status: "refused", references: [{ path: "notes/about-marta.md", ids: ["rel_ma7w01"] }] });
  });

  it("leaves a book with no relationships or relationship types as it is, in format 3", async () => {
    const files = filesOf(join(examples, "sample-campaign"));
    files["book.yaml"] = files["book.yaml"]!.replace(/relationship_types:\n(?: {2}.*\n)+/, "");
    delete files["codex/relationships.yaml"];
    expect(await migration(memorySource(files), { links: true })).toEqual({ status: "current" });
    expect((await readManifest(memorySource(files)))!.version).toBe(3);
  });
});

/** A generated book: the sample campaign's entries and scenes, with relationship types and relationships of its own. */
const TYPES = ["npc", "pc", "faction", "location"] as const;
const book = fc
  .record({
    types: fc.array(
      fc.record({
        symmetric: fc.boolean(),
        from: fc.subarray([...TYPES]),
        to: fc.subarray([...TYPES]),
        inverse: fc.option(fc.constantFrom("Has member", "Served by", "Owed by"), { nil: undefined }),
        label: fc.option(fc.constantFrom("Member of", "Serves", "Owes"), { nil: undefined }),
      }),
      { minLength: 1, maxLength: 4 },
    ),
    rels: fc.array(fc.record({ type: fc.nat(), from: fc.nat(), to: fc.nat(), since: fc.option(fc.nat(), { nil: undefined }), until: fc.option(fc.nat(), { nil: undefined }), note: fc.option(fc.constantFrom("Sworn at dawn.", "Unsure."), { nil: undefined }) }), { maxLength: 12 }),
    sides: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
  })
  .map(({ types, rels, sides }) => ({ types, rels, sides }));

describe("the move, on generated books", () => {
  const sample = filesOf(join(examples, "sample-campaign"));
  it("keeps the links at every piece, and at the start and end", async () => {
    const base = await loadBook(memorySource(sample));
    const pieces = base.pieces.map((p) => p.id);
    await fc.assert(
      fc.asyncProperty(book, async ({ types, rels, sides }) => {
        const typeLines = types.map((t, i) => {
          const lines = [`  - key: kind-${i}`];
          if (t.label) lines.push(`    label: ${t.label} ${i}`);
          if (t.symmetric) lines.push("    symmetric: true");
          else if (t.inverse) lines.push(`    inverse_label: ${t.inverse} ${i}`);
          if (t.from.length) lines.push(`    from_types: [${t.from.join(", ")}]`);
          if (t.to.length) lines.push(`    to_types: [${t.to.join(", ")}]`);
          return lines.join("\n");
        });
        const written: string[] = [];
        rels.forEach((r, n) => {
          const t = types[r.type % types.length]!;
          const ti = r.type % types.length;
          const fits = (allowed: string[]) => base.entities.filter((e) => !allowed.length || allowed.includes(e.type));
          const froms = fits(t.from), tos = fits(t.to);
          if (!froms.length || !tos.length) return;
          const from = froms[r.from % froms.length]!, to = tos[r.to % tos.length]!;
          if (from.id === to.id) return;
          const since = r.since === undefined ? undefined : r.since % pieces.length;
          const until = r.until === undefined ? undefined : r.until % pieces.length;
          if (since !== undefined && until !== undefined && until <= since) return;
          const fields = [`id: rel_g${String(n).padStart(5, "0")}`, `from: ${from.id}`, `to: ${to.id}`, `type: kind-${ti}`, ...(since !== undefined ? [`since: ${pieces[since]}`] : []), ...(until !== undefined ? [`until: ${pieces[until]}`] : []), ...(r.note ? [`note: ${r.note}`] : [])];
          written.push(`  - {${fields.join(", ")}}`);
        });
        const files = {
          ...sample,
          "book.yaml": sample["book.yaml"]!.replace(/relationship_types:\n(?: {2}.*\n)+/, `relationship_types:\n${typeLines.join("\n")}\n`),
          "codex/relationships.yaml": written.length ? `relationships:\n${written.join("\n")}\n` : "relationships: []\n",
        };
        const before = await loadBook(memorySource(files));
        const side = Object.fromEntries(types.map((_, i) => [`kind-${i}`, sides[i % sides.length] ? ("to" as const) : ("from" as const)]));
        const moved = await relationshipsMove(memorySource(files), { sides: side });
        if (!moved.moved) throw new Error("nothing moved");
        const after = await loadBook(memorySource(applied(files, moved.writes)));
        expect(everywhere(after)).toEqual(everywhere(before));
        // Every note still read at each piece it was (a merged item's note reads over both spans).
        const notes = notesEverywhere(after);
        for (const [at, was] of Object.entries(notesEverywhere(before))) expect(notes[at]).toEqual(expect.arrayContaining(was));
        expect(validateBook(after).filter((d) => d.severity === "error")).toEqual([]);
      }),
      { numRuns: Number(process.env.RUNS ?? 60) },
    );
  });
});
