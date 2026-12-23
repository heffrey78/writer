import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bookLinks, linkChoices, linkKinds, loadBook, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BibleOperations } from "../src/index.ts";
import { bookRepo, gitIn, scratch } from "./fixtures.ts";

/** Kinds of link made, changed and removed (D29, #439): a field on the type that holds it, book.yaml's comments and layout kept. */

const CAMPAIGN = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
const VOSS = "npc_v0ss01", CHOIR = "fac_t1de00";

const FIELDS = `entity_fields:
  npc:
    # what the table agreed
    - { key: allied, label: Allied with, holds: entries, type: [npc, faction], symmetric: true }
`;

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let bible: BibleOperations;

beforeAll(() => ({ fresh, cleanUp } = scratch("link-kinds")));
afterAll(() => cleanUp());

beforeEach(() => {
  dir = bookRepo(fresh("campaign"), CAMPAIGN);
  writeFileSync(join(dir, "book.yaml"), readFileSync(join(dir, "book.yaml"), "utf8") + FIELDS);
  gitIn(dir, "commit", "-qam", "Fields");
  bible = new BibleOperations(dir, (fn) => fn());
});

const read = (path: string) => readFileSync(join(dir, path), "utf8");
const lastCommit = () => gitIn(dir, "log", "-1", "--format=%s").trim();
const book = () => loadBook(nodeSource(dir));

describe("a new kind of link", () => {
  it("is one field on the type that holds it, the rest of book.yaml as it was, and Add a link… offers it from both ends", async () => {
    const before = read("book.yaml");
    const { kind } = await bible.addLinkKind(["faction"], { key: "singers", label: "Singers", holds: "entries", type: "npc", reverse: "Sings in", item: [{ key: "role", label: "Role", kind: "choice", values: ["leader", "spy"] }] });
    expect(kind).toBe("faction.singers");
    expect(lastCommit()).toBe("Codex: a new kind of link, “Singers”");
    const after = read("book.yaml");
    expect(after.startsWith(before.trimEnd())).toBe(true);
    expect(after.slice(before.length)).toContain("  faction:\n");
    expect(after.slice(before.length)).toContain("reverse: Sings in");
    const b = await book();
    expect(validateBook(b).filter((d) => d.severity === "error")).toEqual([]);
    expect(linkChoices(b, VOSS).map((c) => c.label)).toContain("Sings in");
    expect(linkChoices(b, CHOIR).map((c) => c.label)).toContain("Singers");
    await bible.addLink({ kind, from: CHOIR, to: VOSS, details: { role: "spy" } });
    expect(read("codex/factions/tide-choir.md")).toContain("  singers:\n    - id: npc_v0ss01\n      role: spy\n");
  });

  it("two-way, is declared on each type it links, so a link between any two has a file to be written in", async () => {
    const { kind } = await bible.addLinkKind(["npc", "pc"], { key: "sworn", label: "Sworn to", holds: "entries", type: ["npc", "pc"], symmetric: true });
    expect(kind).toBe("*.sworn");
    const b = await book();
    expect(b.entityTypes.filter((t) => (t.fields ?? []).some((f) => f.key === "sworn")).map((t) => t.key).sort()).toEqual(["npc", "pc"]);
    expect(linkKinds(b).filter((k) => k.key === "*.sworn")).toHaveLength(1);
    expect(read("book.yaml")).toContain("    # what the table agreed\n");
  });

  it("refuses a key a holder has already, a field that isn't a link, and a two-way one on a type it doesn't link", async () => {
    await expect(bible.addLinkKind(["npc"], { key: "allied", holds: "entries", type: "npc" })).rejects.toThrow(/have a field “allied” already/);
    await expect(bible.addLinkKind(["npc"], { key: "mood", holds: "text" })).rejects.toThrow(/holding an entry/);
    await expect(bible.addLinkKind(["location"], { key: "pact", holds: "entries", type: ["npc"], symmetric: true })).rejects.toThrow(/held by the types it links/);
  });
});

describe("a kind of link changed and removed", () => {
  it("is renamed, restyled and kept off the graph on every type that declares it, in one commit", async () => {
    await bible.addLinkKind(["faction"], { key: "allied", label: "Allied with", holds: "entries", type: ["npc", "faction"], symmetric: true });
    await bible.changeLinkKind("*.allied", { label: "Sworn to", style: { color: "series-3", line: "dashed" }, graph: false });
    expect(lastCommit()).toBe("Codex: the kind of link “Sworn to”");
    const b = await book();
    for (const t of ["npc", "faction"]) {
      const f = b.entityTypes.find((x) => x.key === t)!.fields!.find((x) => x.key === "allied")!;
      expect([f.label, f.style, f.graph]).toEqual(["Sworn to", { color: "series-3", line: "dashed" }, false]);
    }
    await bible.changeLinkKind("*.allied", { graph: true, style: null });
    const f = (await book()).entityTypes.find((x) => x.key === "npc")!.fields!.find((x) => x.key === "allied")!;
    expect([f.graph, f.style]).toEqual([undefined, undefined]);
  });

  it("gets a reverse shown on cards, and its reverse changed", async () => {
    await bible.addLinkKind(["faction"], { key: "singers", label: "Singers", holds: "entries", type: "npc", reverse: "Sings in" });
    await bible.changeLinkKind("faction.singers", { reverse: "Voice of", reverseCard: true });
    expect(read("book.yaml")).toMatch(/reverse: Voice of[\s\S]*reverse_card: true|reverse_card: true[\s\S]*reverse: Voice of/);
  });

  it("is removed while no link of it is written, and refused, saying how many, while some are", async () => {
    await bible.addLink({ kind: "*.allied", from: VOSS, to: CHOIR });
    await expect(bible.removeLinkKind("*.allied")).rejects.toThrow("One link of “Allied with” is written: remove it first.");
    const [link] = bookLinks(await book()).filter((l) => l.kind === "*.allied");
    await bible.removeLink(link!.id);
    const before = read("book.yaml");
    await bible.removeLinkKind("*.allied");
    expect(lastCommit()).toBe("Codex: remove the kind of link “Allied with”");
    // The type's last field taken out: an empty list, so it has none (not its kind's).
    expect(read("book.yaml")).toBe(before.replace(/    - \{ key: allied.*\n/, "    []\n"));
    await expect(bible.removeLinkKind("member-of")).rejects.toThrow(/relationship type/);
  });
});
