import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook, validateBook, type EntryFieldDef } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BibleOperations, hashText } from "../src/index.ts";
import { bookRepo, gitIn, scratch } from "./fixtures.ts";

/** No place is ever written within itself (D30, #463), however it's asked for. */

const CAMPAIGN = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
const TOWN = "loc_tw0wn1", BELFRY = "loc_be1fry", ROOM = "loc_r00m00";
const FILES: Record<string, string> = { [TOWN]: "codex/locations/saltmere.md", [BELFRY]: "codex/locations/belfry.md", [ROOM]: "codex/locations/room.md" };
const WITHIN: EntryFieldDef = { key: "within", holds: "entry", type: "location", reverse: "Contains", nests: true };

const NESTS = "entity_fields:\n  location:\n    - { key: within, holds: entry, type: location, reverse: Contains, nests: true }\n";

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let bible: BibleOperations;

beforeAll(() => ({ fresh, cleanUp } = scratch("nesting")));
afterAll(() => cleanUp());

const read = (path: string) => readFileSync(join(dir, path), "utf8");
const base = (id: string) => hashText(read(FILES[id]!));
const commits = () => gitIn(dir, "rev-list", "--count", "HEAD").trim();
const book = () => loadBook(nodeSource(dir));
const within = async () => Object.fromEntries((await book()).entities.filter((e) => e.type === "location").map((e) => [e.id, e.fields["within"]]));
const start = (yaml: string) => {
  dir = bookRepo(fresh("campaign"), CAMPAIGN);
  writeFileSync(join(dir, "book.yaml"), read("book.yaml") + yaml);
  writeFileSync(join(dir, FILES[BELFRY]!), read(FILES[BELFRY]!).replace(/\n---\n?$/, `\nfields:\n  within: ${TOWN}\n---\n`));
  writeFileSync(join(dir, FILES[ROOM]!), `---\nid: ${ROOM}\nname: The Bell Room\nfields:\n  within: ${BELFRY}\n---\n`);
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-qm", "Places");
  bible = new BibleOperations(dir, (fn) => fn());
};

beforeEach(() => start(NESTS));

/** Refused with this said, and nothing written. */
async function refused(asked: Promise<unknown>, said: RegExp) {
  const before = commits();
  await expect(asked).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(said) });
  expect(commits()).toBe(before);
  expect(gitIn(dir, "status", "--porcelain")).toBe("");
}

describe("putting a place within one that's within it", () => {
  it("is refused as a link, from either end", async () => {
    await refused(bible.addLink({ kind: "location.within", from: TOWN, to: ROOM }), /Saltmere can't be within The Bell Room: .*\(Saltmere › The Belfry › The Bell Room\)/);
  });

  it("is refused as a field, and another change to the entry isn't", async () => {
    await refused(bible.updateEntity(TOWN, base(TOWN), { fields: { within: BELFRY } }), /Change The Belfry's “Within” first/);
    await refused(bible.updateEntity(TOWN, base(TOWN), { fields: { within: TOWN } }), /can't be within itself/);
    await bible.updateEntity(TOWN, base(TOWN), { summary: "A town." });
  });

  it("is refused among many edits at once, and turning two round in one isn't", async () => {
    await refused(bible.editEntries([{ id: TOWN, base: base(TOWN), changes: { fields: { within: ROOM } } }]), /can't be within/);
    await bible.editEntries([
      { id: TOWN, base: base(TOWN), changes: { fields: { within: BELFRY } } },
      { id: BELFRY, base: base(BELFRY), changes: { fields: {} } },
    ]);
    expect(await within()).toEqual({ [TOWN]: BELFRY, [BELFRY]: undefined, [ROOM]: BELFRY });
  });
});

describe("merging places", () => {
  const merge = (keep: string, other: string) => bible.mergeEntries(keep, other, { keep: base(keep), other: base(other) });
  const clean = async () => expect(validateBook(await book()).filter((d) => d.severity === "error")).toEqual([]);

  it("one into what it's within leaves that where it was, and takes what was within along", async () => {
    await merge(TOWN, BELFRY);
    expect(await within()).toEqual({ [TOWN]: undefined, [ROOM]: TOWN });
    await clean();
  });

  it("one into what was within it takes the outer one's place", async () => {
    await merge(BELFRY, TOWN);
    expect(await within()).toEqual({ [BELFRY]: undefined, [ROOM]: BELFRY });
    expect(read(FILES[BELFRY]!)).not.toContain("fields:");
    await clean();
    start(NESTS);
    await merge(ROOM, BELFRY);
    expect(await within()).toEqual({ [TOWN]: undefined, [ROOM]: TOWN });
    await clean();
  });

  it("the outermost and the innermost keeps what was between them within the one kept", async () => {
    await merge(TOWN, ROOM);
    expect(await within()).toEqual({ [TOWN]: undefined, [BELFRY]: TOWN });
    await clean();
    start(NESTS);
    await merge(ROOM, TOWN);
    expect(await within()).toEqual({ [ROOM]: undefined, [BELFRY]: ROOM });
    await clean();
  });

  it("two side by side: the one kept stays where it is, or goes where the other was if it was nowhere", async () => {
    await bible.updateEntity(ROOM, base(ROOM), { fields: { within: TOWN } });
    await merge(ROOM, BELFRY);
    expect(await within()).toEqual({ [TOWN]: undefined, [ROOM]: TOWN });
    start(NESTS);
    await bible.updateEntity(ROOM, base(ROOM), { fields: {} });
    await merge(ROOM, BELFRY);
    expect(await within()).toEqual({ [TOWN]: undefined, [ROOM]: TOWN });
    await clean();
  });
});

describe("saying a type's field nests", () => {
  it("is written, and a field that can't is refused", async () => {
    start("");
    await bible.setTypeFields("location", [WITHIN]);
    expect(read("book.yaml")).toContain("nests: true");
    expect((await book()).entityTypes.find((t) => t.key === "location")!.fields).toEqual([WITHIN]);
    await refused(bible.setTypeFields("location", [{ ...WITHIN, changes: true }]), /says what each location is within, so it holds one location/);
    await refused(bible.setTypeFields("location", [{ ...WITHIN, type: "npc" }]), /holds one location/);
    await refused(bible.setTypeFields("location", [WITHIN, { ...WITHIN, key: "under" }]), /only one field can/);
  });

  it("is refused while entries are within each other by it already, renamed or not", async () => {
    start("");
    writeFileSync(join(dir, FILES[TOWN]!), read(FILES[TOWN]!).replace(/\n---\n?$/, `\nfields:\n  within: ${BELFRY}\n---\n`));
    gitIn(dir, "commit", "-qam", "Round");
    await refused(bible.setTypeFields("location", [WITHIN]), /can't say what's within what yet: .*Saltmere is within/);
    await refused(bible.setTypeFields("location", [{ ...WITHIN, key: "in" }], [{ from: "within", to: "in" }]), /can't say what's within what yet/);
    await refused(bible.addLinkKind(["location"], WITHIN), /can't say what's within what yet/);
  });
});

describe("the first place put within another in a book from before (#465)", () => {
  const plain = () => {
    start("");
    for (const id of [BELFRY, ROOM]) writeFileSync(join(dir, FILES[id]!), read(FILES[id]!).replace(/\nfields:\n  within: .*\n/, "\n"));
    gitIn(dir, "commit", "-qam", "Nowhere yet");
  };

  it("declares the kind's field and writes the link in one commit, the book's other fields and comments as they were", async () => {
    plain();
    writeFileSync(join(dir, "book.yaml"), `${read("book.yaml")}# The end.\n`);
    gitIn(dir, "commit", "-qam", "A comment");
    const before = Number(commits());
    const was = (await book()).entityTypes;
    await bible.addLink({ kind: "location.within", from: BELFRY, to: TOWN });
    expect(Number(commits())).toBe(before + 1);
    expect(await within()).toEqual({ [TOWN]: undefined, [BELFRY]: TOWN, [ROOM]: undefined });
    expect(read("book.yaml")).toContain("# The end.");
    const now = (await book()).entityTypes;
    const at = (types: typeof was, type: string) => types.find((t) => t.key === type)!.fields ?? [];
    expect(at(now, "location")).toEqual([...at(was, "location"), { ...WITHIN, card: true }]);
    expect(now.filter((t) => t.key !== "location")).toEqual(was.filter((t) => t.key !== "location"));
    expect(validateBook(await book()).filter((d) => d.severity === "error")).toEqual([]);
    // The next one writes only its own file.
    await bible.addLink({ kind: "location.within", from: ROOM, to: BELFRY });
    expect(gitIn(dir, "show", "--name-only", "--format=").trim()).toBe(FILES[ROOM]);
  });

  it("is declared once for several added together, and a circle among them is refused (#554)", async () => {
    plain();
    const before = Number(commits());
    await refused(bible.addLinks([{ kind: "location.within", from: BELFRY, to: TOWN }, { kind: "location.within", from: TOWN, to: BELFRY }]), /can't be within/);
    expect(Number(commits())).toBe(before);
    await bible.addLinks([BELFRY, ROOM].map((from) => ({ kind: "location.within", from, to: TOWN })));
    expect(Number(commits())).toBe(before + 1);
    expect(await within()).toEqual({ [TOWN]: undefined, [BELFRY]: TOWN, [ROOM]: TOWN });
    expect(validateBook(await book()).filter((d) => d.severity === "error")).toEqual([]);
  });

  it("isn't offered where entries hold something else by that name, and nothing is written", async () => {
    plain();
    writeFileSync(join(dir, FILES[ROOM]!), `---\nid: ${ROOM}\nname: The Bell Room\nfields:\n  within: the old tower\n---\n`);
    gitIn(dir, "commit", "-qam", "In words");
    await refused(bible.addLink({ kind: "location.within", from: BELFRY, to: TOWN }), /no kind of link/);
  });
});
