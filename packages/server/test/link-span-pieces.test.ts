import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ManuscriptOperations } from "../src/index.ts";
import { bookRepo, gitIn, scratch } from "./fixtures.ts";

/*
 * A link's span follows its pieces (D29, #436): merging a scene into the one before, or deleting a
 * scene or a chapter, rewrites the `since` and `until` of link items in entry files, and of a field's
 * changes, as relationships.yaml's are, so no span names a piece that's gone. A detail that happens to
 * be called `until` is the field's own, and is left alone.
 */

const NOVEL = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-novel", import.meta.url));
const STATION = "sc_5tat1n", BRIDGE = "sc_br1dg3", WORKSHOP = "sc_w0rk5h", LEDGER = "sc_1edger", RIVET = "sc_r1vet8", OFFER = "sc_0ffer5";
const ADA = "bible/characters/ada.md";

const FIELDS = `entity_fields:
  character:
    - { key: age, holds: number, card: true }
    - { key: occupation, holds: text, card: true, changes: true }
    - { key: allies, holds: entries, type: character }
    - key: debts
      holds: entries
      type: character
      item:
        - { key: until, kind: text }
`;

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;

beforeAll(() => ({ fresh, cleanUp } = scratch("link-span-pieces")));
afterAll(() => cleanUp());

const read = (path: string) => readFileSync(join(dir, path), "utf8");
const ops = () => new ManuscriptOperations(dir, (fn) => fn());

function give(fields: string) {
  writeFileSync(join(dir, ADA), read(ADA).replace(/\n---\n/, `\n${fields}---\n`));
  gitIn(dir, "commit", "-qam", "Ada's links");
}

beforeEach(() => {
  dir = bookRepo(fresh("novel"), NOVEL);
  writeFileSync(join(dir, "book.yaml"), read("book.yaml") + FIELDS);
  gitIn(dir, "commit", "-qam", "Fields");
});

async function clean() {
  const book = await loadBook(nodeSource(dir));
  expect(validateBook(book).filter((d) => d.code === "E_DANGLING_REF")).toEqual([]);
}

describe("a link's span follows its pieces", () => {
  it("merged: a span at the scene merged away starts or ends at the scene it went into; a detail called until stays", async () => {
    const links = (at: string) =>
      `fields:\n  allies:\n    - { id: char_b3n0vs, since: ${at} } # since the bridge\n    - id: char_t0ma5h\n      until: ${at}\n  debts:\n    - { id: char_b3n0vs, until: ${BRIDGE} }\nchanges:\n  - { field: occupation, value: Unemployed, since: ${at} }\n`;
    // Ada's front matter ends with her fields: hers are replaced with these.
    writeFileSync(join(dir, ADA), read(ADA).replace(/\nfields:\n[\s\S]*?\n---\n/, "\n---\n"));
    give(links(BRIDGE));
    const before = read(ADA);
    await ops().merge(STATION);
    expect(read(ADA)).toBe(before.replace(links(BRIDGE), links(STATION).replace(`until: ${STATION} }`, `until: ${BRIDGE} }`)));
    await clean();
  });

  it("deleted: a span at a deleted scene moves to the scene after it; at the last one, an end goes and a start moves to the scene before", async () => {
    writeFileSync(join(dir, ADA), read(ADA).replace(/\nfields:\n[\s\S]*?\n---\n/, "\n---\n"));
    give(`fields:\n  allies:\n    - { id: char_b3n0vs, since: ${WORKSHOP}, until: ${RIVET} }\n    - { id: char_t0ma5h, since: ${RIVET} }\n`);
    await ops().delete(WORKSHOP);
    expect(read(ADA)).toContain(`    - { id: char_b3n0vs, since: ${LEDGER}, until: ${RIVET} }\n`);
    await ops().delete(RIVET);
    expect(read(ADA)).toContain(`  allies:\n    - { id: char_b3n0vs, since: ${LEDGER} }\n    - { id: char_t0ma5h, since: ${OFFER} }\n`);
    await clean();
  });

  it("deleted with its chapter: a span at any of its scenes moves to the first scene after the chapter", async () => {
    writeFileSync(join(dir, ADA), read(ADA).replace(/\nfields:\n[\s\S]*?\n---\n/, "\n---\n"));
    give(`fields:\n  allies:\n    - { id: char_b3n0vs, until: ${STATION} }\n    - { id: char_t0ma5h, since: ${BRIDGE} }\n`);
    await ops().delete("ch_arr1va", { notes: "delete" });
    expect(read(ADA)).toContain(`  allies:\n    - { id: char_b3n0vs, until: ${WORKSHOP} }\n    - { id: char_t0ma5h, since: ${WORKSHOP} }\n`);
    await clean();
  });

  it("a field naming the scene that tells it (D31) names the one it was merged into, and none once it's deleted", async () => {
    writeFileSync(join(dir, "book.yaml"), read("book.yaml").replace("    - { key: allies", "    - { key: told_in, holds: piece, changes: true }\n    - { key: also_in, holds: piece }\n    - { key: allies"));
    writeFileSync(join(dir, ADA), read(ADA).replace(/\nfields:\n[\s\S]*?\n---\n/, "\n---\n"));
    give(`fields:\n  told_in: ${BRIDGE} # her first\n  also_in: ${WORKSHOP}\nchanges:\n  - { field: told_in, value: ${BRIDGE}, since: ${WORKSHOP} }\n`);
    await ops().merge(STATION);
    expect(read(ADA)).toContain(`fields:\n  told_in: ${STATION} # her first\n  also_in: ${WORKSHOP}\nchanges:\n  - { field: told_in, value: ${STATION}, since: ${WORKSHOP} }\n`);
    await ops().delete(WORKSHOP);
    expect(read(ADA)).toContain(`fields:\n  told_in: ${STATION} # her first\nchanges:\n`);
    await ops().delete(STATION, { notes: "delete" });
    expect(read(ADA)).not.toContain("fields:\n");
    expect(read(ADA)).toContain(`{ field: told_in, value: null, since: ${LEDGER} }`);
    await clean();
  });

  it("a chapter deleted with every scene an entry names takes the fields off, not leaving an empty list of them", async () => {
    writeFileSync(join(dir, "book.yaml"), read("book.yaml").replace("    - { key: allies", "    - { key: told_in, holds: piece }\n    - { key: also_in, holds: piece }\n    - { key: allies"));
    writeFileSync(join(dir, ADA), read(ADA).replace(/\nfields:\n[\s\S]*?\n---\n/, "\n---\n"));
    const before = read(ADA);
    give(`fields:\n  told_in: ${STATION}\n  also_in: ${BRIDGE}\n`);
    await ops().delete("ch_arr1va", { notes: "delete" });
    expect(read(ADA)).toBe(before);
    await clean();
  });
});
