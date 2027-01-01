import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bookLinks, linkChoices, loadBook, pieceName, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BibleOperations, hashText } from "../src/index.ts";
import { bookRepo, gitIn, scratch } from "./fixtures.ts";

/** Writing links (D29, #437): the writer names the kind and the ends, and the link is written once, where its kind lives. */

const CAMPAIGN = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
const MARTA = "npc_ma7ra1", VOSS = "npc_v0ss01", KITH = "pc_k1th00", CHOIR = "fac_t1de00", WATCH = "fac_watch0";
const S2 = "scn_tw0002";
const MARTA_FILE = "codex/npcs/marta.md", VOSS_FILE = "codex/npcs/voss.md", KITH_FILE = "codex/player-characters/kith.md";

const FIELDS = `entity_fields:
  npc:
    - key: factions
      holds: entries
      type: faction
      reverse: Members
      item:
        - { key: role, kind: choice, values: [leader, member, agent] }
    - { key: allied, label: Allied with, holds: entries, type: [npc, pc, faction], symmetric: true }
    - { key: home, holds: entry, type: location, changes: true }
  pc:
    - { key: allied, label: Allied with, holds: entries, type: [npc, pc, faction], symmetric: true }
`;

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let bible: BibleOperations;

beforeAll(() => ({ fresh, cleanUp } = scratch("links")));
afterAll(() => cleanUp());

beforeEach(() => {
  dir = bookRepo(fresh("campaign"), CAMPAIGN);
  writeFileSync(join(dir, "book.yaml"), readFileSync(join(dir, "book.yaml"), "utf8") + FIELDS);
  // Marta's file says her faction with a comment, which a link added after it keeps.
  writeFileSync(join(dir, MARTA_FILE), readFileSync(join(dir, MARTA_FILE), "utf8").replace(/\n---\n$/, `\nfields:\n  factions:\n    - ${WATCH} # since the flood\n---\n`));
  gitIn(dir, "commit", "-qam", "Fields");
  bible = new BibleOperations(dir, (fn) => fn());
});

const read = (path: string) => readFileSync(join(dir, path), "utf8");
const lastCommit = () => gitIn(dir, "log", "-1", "--format=%s").trim();
const changed = () => gitIn(dir, "show", "--name-only", "--format=", "HEAD").trim().split("\n");
const head = () => gitIn(dir, "rev-parse", "HEAD").trim();
const clean = () => expect(gitIn(dir, "status", "--porcelain")).toBe("");
const book = () => loadBook(nodeSource(dir));
async function valid() {
  const b = await book();
  expect(validateBook(b).filter((d) => d.severity === "error" || d.code === "W_FIELD_DUPLICATE" || d.code === "W_FIELD_VALUE")).toEqual([]);
  return b;
}

describe("adding a link", () => {
  it("writes the holding entry's file only, whichever end it's added from, after what's there", async () => {
    const before = read(MARTA_FILE);
    const { file } = await bible.addLink({ kind: "npc.factions", from: MARTA, to: CHOIR, since: S2, details: { role: "agent" }, note: "Turned by Voss." });
    expect(file).toBe(MARTA_FILE);
    expect(changed()).toEqual([MARTA_FILE]);
    expect(lastCommit()).toBe("Codex: Marta Hollin Factions The Tide Choir");
    expect(read(MARTA_FILE)).toBe(before.replace(`    - ${WATCH} # since the flood\n`, `    - ${WATCH} # since the flood\n    - { id: ${CHOIR}, role: agent, since: ${S2}, note: Turned by Voss. }\n`));
    clean();
    const b = await valid();
    expect(bookLinks(b).filter((l) => l.from === MARTA && l.field).map((l) => [l.to, l.since, l.details, l.note])).toEqual([
      [WATCH, undefined, "", undefined],
      [CHOIR, S2, " (agent)", "Turned by Voss."],
    ]);
  });

  it("says a link already there over a shared span, and writes nothing; over a span apart, it's added", async () => {
    const was = head();
    await expect(bible.addLink({ kind: "npc.factions", from: MARTA, to: WATCH })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "That's there already: Marta Hollin: Factions The Watch." });
    expect(head()).toBe(was);
    await bible.endLink(`${MARTA}:factions:${WATCH}:`, S2);
    await bible.addLink({ kind: "npc.factions", from: MARTA, to: WATCH, since: S2 });
    expect((await valid()).entities.find((e) => e.id === MARTA)!.fields["factions"]).toEqual([{ id: WATCH, until: S2 }, { id: WATCH, since: S2 }]);
  });

  it("writes a two-way link in the file of the end it was added from, or the other where that end's type hasn't it, and once only", async () => {
    await bible.addLink({ kind: "*.allied", from: KITH, to: VOSS });
    expect(changed()).toEqual([KITH_FILE]);
    expect(read(KITH_FILE)).toContain(`fields:\n  allied:\n    - ${VOSS}\n`);
    await expect(bible.addLink({ kind: "*.allied", from: VOSS, to: KITH })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "That's there already: Voss: Allied with Kith." });
    // A faction hasn't the field: added from the Choir, it's written in Voss's file.
    await bible.addLink({ kind: "*.allied", from: CHOIR, to: VOSS });
    expect(changed()).toEqual([VOSS_FILE]);
    expect(read(VOSS_FILE)).toContain(`allied:\n    - ${CHOIR}\n`);
    await valid();
  });

  it("refuses what the kind can't hold, a piece there isn't, and an end before its start", async () => {
    for (const req of [
      { kind: "npc.factions", from: MARTA, to: KITH },
      { kind: "npc.factions", from: CHOIR, to: MARTA },
      { kind: "npc.factions", from: MARTA, to: CHOIR, since: "scn_n0n0n0" },
      { kind: "npc.factions", from: MARTA, to: CHOIR, since: S2, until: "scn_0ne001" },
      { kind: "npc.nothing", from: MARTA, to: CHOIR },
      { kind: "npc.factions", from: MARTA, to: MARTA },
    ])
      await expect(bible.addLink(req)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    clean();
  });

  it("sets a one-entry field, or from a piece on as its change; one there already is refused", async () => {
    await bible.addLink({ kind: "npc.home", from: VOSS, to: "loc_tw0wn1" });
    expect(read(VOSS_FILE)).toContain("fields:\n  home: loc_tw0wn1\n");
    await expect(bible.addLink({ kind: "npc.home", from: VOSS, to: "loc_be1fry" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await bible.addLink({ kind: "npc.home", from: MARTA, to: "loc_be1fry", since: S2 });
    expect(read(MARTA_FILE)).toContain(`changes:\n  - field: home\n    value: loc_be1fry\n    since: ${S2}\n`);
  });

  it("of a relationship type, still writes relationships.yaml until the book is moved", async () => {
    await bible.addLink({ kind: "member-of", from: KITH, to: CHOIR });
    expect(changed()).toEqual(["codex/relationships.yaml"]);
    expect(read("codex/relationships.yaml")).toMatch(new RegExp(`from: ${KITH}, to: ${CHOIR}, type: member-of`));
    await expect(bible.addLink({ kind: "member-of", from: KITH, to: CHOIR })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("adding several links at once (#554)", () => {
  it("writes those one entry holds in its file, in order, after what's there", async () => {
    const before = read(KITH_FILE);
    const commit = head();
    const { heldIn } = await bible.addLinks([VOSS, CHOIR, MARTA].map((to) => ({ kind: "*.allied", from: KITH, to, since: S2 })));
    expect(heldIn).toEqual([KITH_FILE]);
    expect(gitIn(dir, "rev-list", "--count", `${commit}..HEAD`).trim()).toBe("1");
    expect(lastCommit()).toBe("Codex: Kith Allied with Voss, and 2 more");
    expect(read(KITH_FILE)).toBe(before.replace(/\n---\n/, `\nfields:\n  allied:\n${[VOSS, CHOIR, MARTA].map((id) => `    - id: ${id}\n      since: ${S2}\n`).join("")}---\n`));
    clean();
    await valid();
  });

  it("writes those several entries hold each in its own file, comments kept, in one commit", async () => {
    const before = read(MARTA_FILE);
    const commit = head();
    await bible.addLinks([MARTA, VOSS].map((from) => ({ kind: "npc.factions", from, to: CHOIR })));
    expect(gitIn(dir, "rev-list", "--count", `${commit}..HEAD`).trim()).toBe("1");
    expect(changed().sort()).toEqual([MARTA_FILE, VOSS_FILE].sort());
    expect(read(MARTA_FILE)).toBe(before.replace("# since the flood\n", `# since the flood\n    - ${CHOIR}\n`));
    expect(read(VOSS_FILE)).toContain(`fields:\n  factions:\n    - ${CHOIR}\n`);
    await valid();
  });

  it("writes relationships one after another, each with an ID of its own", async () => {
    await bible.addLinks([KITH, VOSS].map((from) => ({ kind: "member-of", from, to: WATCH })));
    expect(changed()).toEqual(["codex/relationships.yaml"]);
    const made = (await valid()).relationships.slice(-2);
    expect(made.map((r) => r.from)).toEqual([KITH, VOSS]);
    expect(new Set(made.map((r) => r.id)).size).toBe(2);
  });

  it("writes nothing where one is refused: there already, twice in the list, a field that's full, or none at all", async () => {
    const was = head();
    for (const links of [
      [{ kind: "npc.factions", from: MARTA, to: CHOIR }, { kind: "npc.factions", from: MARTA, to: WATCH }],
      [{ kind: "*.allied", from: KITH, to: VOSS }, { kind: "*.allied", from: VOSS, to: KITH }],
      [{ kind: "npc.home", from: VOSS, to: "loc_tw0wn1" }, { kind: "npc.home", from: VOSS, to: "loc_be1fry" }],
      [],
    ])
      await expect(bible.addLinks(links)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(head()).toBe(was);
    clean();
  });
});

describe("changing a link where it's written", () => {
  it("ends, notes, details and removes, each one commit, and removed leaves the file as it was", async () => {
    const before = read(MARTA_FILE);
    const id = `${MARTA}:factions:${WATCH}:`;
    await bible.endLink(id, S2);
    const b = await book();
    expect(lastCommit()).toBe(`Codex: Marta Hollin Factions The Watch ends at “${pieceName(b, b.pieces[1]!)}”`);
    expect(read(MARTA_FILE)).toContain(`    - { id: ${WATCH}, until: ${S2} } # since the flood\n`);
    await bible.changeLink(id, { note: "Left in anger.", details: { role: "leader" } });
    expect((await book()).entities.find((e) => e.id === MARTA)!.fields["factions"]).toEqual([{ id: WATCH, until: S2, note: "Left in anger.", role: "leader" }]);
    await bible.changeLink(id, { until: null, note: null, details: { role: null } });
    expect(read(MARTA_FILE)).toBe(before);
    await bible.removeLink(id);
    expect(read(MARTA_FILE)).toContain("fields:\n  factions: []\n");
    clean();
  });

  it("refuses when its file changed since the caller read it", async () => {
    const stale = hashText("something else");
    await expect(bible.endLink(`${MARTA}:factions:${WATCH}:`, S2, stale)).rejects.toMatchObject({ code: "STALE" });
    await bible.endLink(`${MARTA}:factions:${WATCH}:`, S2, hashText(read(MARTA_FILE)));
    await expect(bible.removeLink("npc_ma7ra1:factions:fac_zzzzzz:")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("of a relationship, edits relationships.yaml", async () => {
    await bible.endLink("rel_v0sst0", S2);
    expect(read("codex/relationships.yaml")).toContain(`{id: rel_v0sst0, from: ${VOSS}, to: ${CHOIR}, type: member-of, until: ${S2}}`);
    await bible.removeLink("rel_v0sst0");
    expect(read("codex/relationships.yaml")).not.toContain("rel_v0sst0");
  });
});

describe("the kinds of link that fit an entry, from either end", () => {
  it("lists a field from its holder and from the type it names, a two-way field once, and relationship types", async () => {
    const b = await book();
    const say = (id: string) => linkChoices(b, id).map((c) => `${c.side}:${c.kind.key}:${c.label}`);
    expect(say(MARTA)).toEqual(expect.arrayContaining(["from:npc.factions:Factions", "from:*.allied:Allied with", "from:member-of:Member of", "from:npc.home:Home"]));
    expect(say(CHOIR)).toEqual(expect.arrayContaining(["to:npc.factions:Members", "from:*.allied:Allied with", "to:member-of:Has member"]));
    expect(say(CHOIR)).not.toContain("from:npc.factions:Factions");
    expect(say(KITH).filter((s) => s.includes("allied")).sort()).toEqual(["from:*.allied:Allied with", "from:allied:Allied with"]);
  });
});
