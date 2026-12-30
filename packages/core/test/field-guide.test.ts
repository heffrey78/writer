import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { compareNovels } from "../src/compare.ts";
import { backlinks, compileBook, editFrontMatter, editYaml, entriesInPiece, entriesOf, fieldAt, fieldSection, loadBook, memorySource, pieceValues, notesOfScene, pieceSections, readFrontMatter, registerKind, sceneFacts, schemaFor, sectionsAt, textValue, validate, vocabulary, withModules, type Book, type Piece } from "../src/index.ts";
import fc from "fast-check";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { nodeSource } from "../src/node.ts";
import { fieldGuide } from "./kinds.ts";

/**
 * A kind that isn't a novel proves the base (#35): a field guide of regions, habitats and families of
 * species, with an atlas of observers and sites and a field of its own, and no modules. Its sample
 * book loads, validates and compiles with nothing in the base written for it.
 */

const SAMPLE = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-field-guide", import.meta.url));
let book: Book;

beforeAll(async () => {
  registerKind(fieldGuide);
  book = await loadBook(nodeSource(SAMPLE));
});

describe("a field guide", () => {
  it("is read as its kind, from book.yaml, with no modules", () => {
    expect(book.kind.key).toBe("field-guide");
    expect(withModules(fieldGuide)).toBe(fieldGuide);
    expect(book.kind.fields.map((f) => f.key)).toEqual(["seen_at", "length"]);
    expect(book.moduleRecords).toEqual([]);
  });

  it("loads its three levels from its own folders, each section before what it holds", () => {
    expect(book.levels).toEqual(["region", "habitat", "family"]);
    expect(book.sections.map((s) => [s.level, s.title])).toEqual([
      ["region", "The Estuary"],
      ["habitat", "Mudflats"],
      ["family", "Waders"],
      ["habitat", "Reedbeds"],
      ["family", "Warblers"],
    ]);
    expect(sectionsAt(book, "habitat").map((s) => s.title)).toEqual(["Mudflats", "Reedbeds"]);
    expect(pieceSections(book).map((s) => s.childIds)).toEqual([["spc_c0r1ew", "spc_redsh4"], ["spc_sedge9"]]);
    expect(book.pieces.map((p) => [p.title, p.status, p.file])).toEqual([
      ["Curlew", "described", "guide/01-the-estuary/01-mudflats/01-waders/01-curlew.md"],
      ["Redshank", "sketched", "guide/01-the-estuary/01-mudflats/01-waders/02-redshank.md"],
      ["Sedge Warbler", "checked", "guide/01-the-estuary/02-reedbeds/01-warblers/01-sedge-warbler.md"],
    ]);
  });

  it("reads its own field, its atlas, its relationships and its notes", () => {
    expect(entriesOf(book, book.pieces[1]!, "site")).toEqual(["site_n0rth5", "site_s1v1ce"]);
    expect(book.entities.map((e) => [e.type, e.name, e.file])).toEqual([
      ["observer", "Mira Hale", "atlas/observers/mira.md"],
      ["site", "The North Spit", "atlas/sites/north-spit.md"],
      ["site", "The Old Sluice", "atlas/sites/old-sluice.md"],
    ]);
    expect(backlinks(book, "site_s1v1ce").scenes.map((s) => [s.scene.title, s.via])).toEqual([["Redshank", ["seen_at"]], ["Sedge Warbler", ["seen_at", "mention"]]]);
    expect(book.relationships.map((r) => [r.from, r.type, r.to])).toEqual([["obs_m1ra00", "watches", "site_n0rth5"]]);
    expect(notesOfScene(book, "spc_sedge9").map((n) => n.title)).toEqual(["A hide at the sluice?"]);
  });

  it("validates clean: its prefixes, its field's entries, and notes and relationships on its own pieces", async () => {
    expect((await validate(nodeSource(SAMPLE))).diagnostics).toEqual([]);
    expect(schemaFor("family", book.kind)).toMatchObject({ title: "_family.yaml", required: ["id", "species"] });
    expect(Object.keys((schemaFor("scene", book.kind) as { properties: object }).properties)).toEqual(["id", "title", "synopsis", "status", "seen_at", "length", "tags"]);
  });

  it("says its own words, the facts of a piece too", () => {
    // Its people are its observers, by what the type is: Mira is first seen in the first species.
    expect(sceneFacts(book, "spc_c0r1ew")).toEqual(["The book's first species.", "First appearance of Mira Hale."]);
    expect(sceneFacts(book, "spc_sedge9")).toEqual(["The book's last species."]);
    const w = vocabulary(book.kind);
    expect([w.book.one, w.piece.count(3), w.level("family").count(2), w.content.One, w.codex.a, w.entity.many]).toEqual(["field guide", "3 species", "2 families", "Guide", "an atlas", "landmarks"]);
  });

  it("compiles, its families as the book's chapters, in the plain layout", async () => {
    const compiled = await compileBook(book, nodeSource(SAMPLE));
    expect(compiled.title).toBe("Birds of the Varn Estuary");
    // In the plain layout: families by their titles, and the habitats they open, as parts, by theirs.
    expect(compiled.chapters.map((c) => [c.heading, c.part?.heading])).toEqual([["Waders", "Mudflats"], ["Warblers", "Reedbeds"]]);
    expect(compiled).toMatchObject({ runningHead: "", spacing: 1.5, titlePage: { contact: [], wordCount: undefined } });
    expect(compiled.end).toBeUndefined();
    expect(compiled.words).toBeGreaterThan(40);
  });
});

describe("a level with a status and fields (D23)", () => {
  const MUDFLATS = "guide/01-the-estuary/01-mudflats/_habitat.yaml";
  const REEDBEDS = "guide/01-the-estuary/02-reedbeds/_habitat.yaml";
  const files = (): Record<string, string> =>
    Object.fromEntries(
      readdirSync(SAMPLE, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => {
          const path = join(e.parentPath, e.name);
          return [path.slice(SAMPLE.length + 1), readFileSync(path, "utf8")];
        }),
    );

  it("reads a section's status and values from its file, the level's first status where it has none", () => {
    const [mudflats, reedbeds] = sectionsAt(book, "habitat");
    expect([mudflats!.status, mudflats!.fields]).toEqual(["surveyed", { surveyed_by: ["obs_m1ra00"] }]);
    expect([reedbeds!.status, reedbeds!.fields]).toEqual(["unsurveyed", {}]);
    // Levels that declare nothing have no status.
    expect(sectionsAt(book, "family").map((s) => s.status)).toEqual([undefined, undefined]);
  });

  it("is read through by its pieces, from their nearest section of the level, and not written in them", () => {
    const [curlew, , sedge] = book.pieces;
    expect(fieldAt(book, curlew!, "surveyed_by")).toEqual(["obs_m1ra00"]);
    expect(curlew!.fields).not.toHaveProperty("surveyed_by");
    expect(fieldSection(book, curlew!, "surveyed_by")?.title).toBe("Mudflats");
    expect(fieldAt(book, sedge!, "surveyed_by")).toBeUndefined();
    expect(fieldSection(book, curlew!, "seen_at")).toBeUndefined();
    // What's in a piece, and who names it, read it too, saying where it's from.
    expect(entriesOf(book, curlew!, "observer")).toEqual(["obs_m1ra00"]);
    expect(entriesInPiece(book, curlew!.id).find((x) => x.id === "obs_m1ra00")).toEqual({ id: "obs_m1ra00", via: "surveyed_by", role: "surveying, from the habitat" });
    expect(backlinks(book, "obs_m1ra00").scenes.map((x) => [x.scene.title, x.via])).toEqual([["Curlew", ["surveyed_by", "mention"]], ["Redshank", ["surveyed_by"]]]);
  });

  it("agrees with a reading that walks every section, over any values", async () => {
    const habitats = [MUDFLATS, REEDBEDS];
    const base = files();
    const brute = (b: Book, p: Piece) => {
      let s = b.allSections.find((x) => x.id === p.sectionId);
      while (s && s.level !== "habitat") s = b.allSections.find((x) => x.id === s!.parentId);
      return s?.fields["surveyed_by"];
    };
    await fc.assert(
      fc.asyncProperty(fc.tuple(fc.boolean(), fc.boolean()), async (has) => {
        const changed = { ...base };
        habitats.forEach((h, i) => {
          if (!has[i]) changed[h] = changed[h]!.replace(/surveyed_by: .*\n/, "");
          else if (!changed[h]!.includes("surveyed_by")) changed[h] = changed[h]!.replace("families:", "surveyed_by: [obs_m1ra00]\nfamilies:");
        });
        const b = await loadBook(memorySource(changed));
        for (const p of b.allPieces) expect(pieceValues(b, p)["surveyed_by"]).toEqual(brute(b, p));
      }),
      { numRuns: 8 },
    );
  });

  it("validates its values as a piece's: a status it doesn't have, an entry of another type or none", async () => {
    const said = async (text: string) => (await validate(memorySource({ ...files(), [MUDFLATS]: text }))).diagnostics.map((d) => [d.code, d.file, d.pointer ?? ""]);
    const base = files()[MUDFLATS]!;
    expect(await said(base.replace("status: surveyed", "status: flooded"))).toEqual([["E_SCHEMA", MUDFLATS, "/status"]]);
    expect(await said(base.replace("[obs_m1ra00]", "[site_n0rth5]"))).toEqual([["E_REF_TYPE", MUDFLATS, "/surveyed_by/0"]]);
    expect(await said(base.replace("[obs_m1ra00]", "[obs_zzzzzz]"))).toEqual([["E_DANGLING_REF", MUDFLATS, "/surveyed_by/0"]]);
    expect(schemaFor("habitat", book.kind)).toMatchObject({ properties: { status: { enum: ["unsurveyed", "surveyed"] }, surveyed_by: {} } });
  });

  it("round-trips byte for byte through an edit of a section's values, comments kept", () => {
    const text = "id: hab_m0dfa7\ntitle: Mudflats\n# walked in March\nstatus: surveyed   # twice\nsurveyed_by: [obs_m1ra00]\nfamilies: [fam_wader5]\n";
    fc.assert(
      fc.property(fc.constantFrom("unsurveyed", "surveyed"), (status) => {
        const edited = editYaml(text, [{ path: ["status"], value: status }]);
        expect(edited.replace(/status: \w+/, "status: surveyed")).toBe(text);
        expect(editYaml(edited, [{ path: ["status"], value: "surveyed" }])).toBe(text);
      }),
    );
  });

  it("is declared on a level or on the piece, never both", () => {
    const both = { ...fieldGuide, key: "both", levels: fieldGuide.levels.map((l) => (l.key === "habitat" ? { ...l, fields: [...(l.fields ?? []), fieldGuide.fields[0]!] } : l)) };
    expect(() => registerKind(both)).toThrow("The Field guide kind declares the field “seen_at” on the habitat and on the species: a field is declared once");
  });
});

describe("a field of text (D34)", () => {
  const CURLEW = "guide/01-the-estuary/01-mudflats/01-waders/01-curlew.md";
  const WADERS = "guide/01-the-estuary/01-mudflats/01-waders/_family.yaml";
  const files = (): Record<string, string> =>
    Object.fromEntries(
      readdirSync(SAMPLE, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => [join(e.parentPath, e.name).slice(SAMPLE.length + 1), readFileSync(join(e.parentPath, e.name), "utf8")]),
    );
  /** The sample with a curlew's length and the waders' best months written as `length` and `months`. */
  const written = (length: string, months = "October to March") => {
    const base = files();
    return { ...base, [CURLEW]: base[CURLEW]!.replace("status: described", `status: described\nlength: ${length}`), [WADERS]: `${base[WADERS]!}best_months: ${months}\n` };
  };

  it("holds a piece's line of text, and a section's its pieces read through", async () => {
    const source = memorySource(written("50 to 60 cm"));
    expect((await validate(source)).diagnostics).toEqual([]);
    const b = await loadBook(source);
    const curlew = b.pieces[0]!;
    expect(textValue(fieldAt(b, curlew, "length"))).toBe("50 to 60 cm");
    expect(textValue(fieldAt(b, curlew, "best_months"))).toBe("October to March");
    expect(fieldSection(b, curlew, "best_months")?.title).toBe("Waders");
    // It names nothing: who's in the piece is as it was.
    expect(entriesOf(b, curlew)).toEqual(entriesOf(book, book.pieces[0]!));
  });

  it("reads a number written by hand without quotes as its text, and refuses a list or a map", async () => {
    const number = memorySource(written("55"));
    expect((await validate(number)).diagnostics).toEqual([]);
    expect(textValue(fieldAt(await loadBook(number), (await loadBook(number)).pieces[0]!, "length"))).toBe("55");
    const said = async (length: string, months?: string) => [...new Set((await validate(memorySource(written(length, months)))).diagnostics.map((d) => `${d.code} ${d.file} ${d.pointer}`))];
    expect(await said("[50, 60]")).toEqual([`E_SCHEMA ${CURLEW} /length`]);
    expect(await said("{ min: 50 }")).toEqual([`E_SCHEMA ${CURLEW} /length`]);
    expect(await said("55", "[10, 3]")).toEqual([`E_SCHEMA ${WADERS} /best_months`]);
    for (const nothing of [undefined, null, ["a"], { a: 1 }, true]) expect(textValue(nothing)).toBe("");
  });

  it("shows its change between two states of the book", async () => {
    const before = await loadBook(memorySource(written("50 cm")));
    const after = await loadBook(memorySource(written("60 cm")));
    const scenes = (a: Book, b: Book) => compareNovels(a, b).chapters[0]!.scenes[0]!.fields;
    expect(scenes(before, after)).toEqual([{ label: "Length", before: "50 cm", after: "60 cm" }]);
    expect(scenes(book, after)).toEqual([{ label: "Length", after: "60 cm" }]);
    expect(scenes(after, after)).toEqual([]);
  });

  it("round-trips any line of text, the rest of the front matter byte for byte", () => {
    const text = "---\nid: spc_c0r1ew\n# measured in March\ntitle: Curlew   # the big one\nlength: 50 cm\nseen_at: [site_n0rth5]\n---\nWords.\n";
    fc.assert(
      fc.property(fc.string({ minLength: 1 }).filter((v) => v.trim() === v && !/[\p{Cc}\u2028\u2029\u0085]/u.test(v)), (value) => {
        const edited = editFrontMatter(text, [{ path: ["length"], value }]);
        expect(textValue(readFrontMatter(edited)?.["length"])).toBe(value);
        expect(editFrontMatter(edited, [{ path: ["length"], value: "50 cm" }]).replace(/length: .*/, "length: 50 cm")).toBe(text);
      }),
    );
  });
});
