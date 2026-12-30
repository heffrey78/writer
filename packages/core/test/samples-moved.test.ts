import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { bookLinks, linksAt, linkStyle, registerKind, validate, type Book, type LinksAt } from "../src/index.ts";
import { nodeSource } from "../src/node.ts";
import { fieldGuide } from "./kinds.ts";

/*
 * #444: the five sample books, moved with writer migrate (D29, format 4), against the copies kept as
 * they were (fixtures/format-3): each links the same entries at every piece, and at the start and the
 * end, and each validates clean; each link is drawn in the colour it was. (The diagram snapshots,
 * checked current by the template's tests, list the edges in the entries' order now, not
 * relationships.yaml's, and the campaign's Member of reads Factions, the field it folded into.)
 */

const examples = fileURLToPath(new URL("../../../examples", import.meta.url));
const before = fileURLToPath(new URL("./fixtures/format-3", import.meta.url));
beforeAll(() => registerKind(fieldGuide));

/** The colours each pair of entries' links are drawn in (a folded kind's name changes: Member of is Factions). */
function colours(book: Book): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const l of bookLinks(book)) (out[[l.from, l.to].sort().join(" ~ ")] ??= []).push(linkStyle(book, l.kind).slot);
  return Object.fromEntries(Object.entries(out).flatMap(([k, v]) => (/\bevt_/.test(k) ? [] : [[k, v.sort()]])));
}

// An event's links are left out of both: the novel's were its off-page events' lists, and the campaign had none (#474).

/** The pairs of entries linked at every piece, at the start and at the end, whichever end writes each and whatever it's called. */
function pairs(book: Book): Record<string, string[]> {
  const ats: [string, LinksAt][] = [["start", { start: true }], ...book.pieces.map((p): [string, LinksAt] => [p.id, p.id]), ["end", { end: true }]];
  return Object.fromEntries(ats.map(([name, at]) => [name, [...new Set(linksAt(book, at).map((l) => [l.from, l.to].sort().join(" ~ ")))].filter((p) => !/\bevt_/.test(p)).sort()]));
}

describe("the sample books, moved (#444)", () => {
  // The recipe book came after the move: it never had relationships to move.
  const names = readdirSync(examples).filter((name) => name !== "sample-recipes");
  it("are the five, each with a copy as it was", () => {
    expect(names).toEqual(["sample-campaign", "sample-field-guide", "sample-journal", "sample-nonfiction", "sample-novel"]);
    expect(readdirSync(before)).toEqual(names);
  });

  for (const name of names)
    it(`${name}: format 4, no relationships.yaml, the same links everywhere, and clean`, async () => {
      const moved = await validate(nodeSource(join(examples, name)));
      const was = await validate(nodeSource(join(before, name)));
      expect(moved.novel.config?.schema_version).toBe(4);
      expect(was.novel.config?.schema_version ?? 3).toBe(3);
      expect(moved.novel.relationships).toEqual([]);
      expect(moved.novel.relationshipTypes).toEqual([]);
      expect(existsSync(join(examples, name, moved.novel.kind.folders.codex, "relationships.yaml"))).toBe(false);
      expect(was.novel.relationships.length).toBeGreaterThan(0);
      expect(pairs(moved.novel)).toEqual(pairs(was.novel));
      expect(Object.values(pairs(moved.novel)).flat().length).toBeGreaterThan(0);
      expect(colours(moved.novel)).toEqual(colours(was.novel));
      expect(moved.diagnostics).toEqual([]);
      expect(was.diagnostics).toEqual([]);
    });
});
