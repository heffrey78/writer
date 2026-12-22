import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BibleOperations } from "../src/index.ts";
import { migrateBook } from "../src/migrate.ts";
import { templateOf } from "../src/new-book.ts";
import { bookRepo, gitIn, scratch } from "./fixtures.ts";

/** The move in one commit (D29, #441): format 4, and after it no relationship is made again, so no relationship's ID is reused. */

const CAMPAIGN = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
let fresh: (name: string) => string;
let cleanUp: () => void;
beforeAll(() => ({ fresh, cleanUp } = scratch("relationships-move")));
afterAll(() => cleanUp());

describe("moving a book's relationships into its entries", () => {
  it("is one commit raising it to format 4; then a relationship is refused and a link is written in an entry", async () => {
    const dir = bookRepo(fresh("campaign"), CAMPAIGN);
    const { migration, result } = await migrateBook(dir, templateOf("campaign"), { links: true });
    expect(migration.status).toBe("migrate");
    expect(result?.commit).toBeTruthy();
    expect(gitIn(dir, "status", "--porcelain")).toBe("");
    expect(readFileSync(join(dir, "book.yaml"), "utf8")).toMatch(/^schema_version: 4$/m);
    expect(existsSync(join(dir, "codex/relationships.yaml"))).toBe(false);
    const bible = new BibleOperations(dir, (fn) => fn());
    await expect(bible.createRelationship({ from: "npc_v0ss01", to: "npc_ma7ra1", type: "allied" })).rejects.toThrow(/add a link instead/);
    expect((await loadBook(nodeSource(dir))).relationships).toEqual([]);
    // Marta back in the Watch from Session 2: written after her folded Factions, as they are.
    await bible.addLink({ kind: "npc.factions", from: "npc_ma7ra1", to: "fac_watch0", since: "scn_tw0002" });
    expect(readFileSync(join(dir, "codex/npcs/marta.md"), "utf8")).toContain("      since: scn_tw0002\n    - id: fac_watch0\n      since: scn_tw0002\n");
    // Undo is git's: the commit before the move is the book in format 3, its store back.
    gitIn(dir, "reset", "-q", "--hard", "HEAD~2");
    expect(readFileSync(join(dir, "book.yaml"), "utf8")).toMatch(/^schema_version: 3$/m);
    expect(existsSync(join(dir, "codex/relationships.yaml"))).toBe(true);
  });

  it("is planned, then moved by the app in one commit with this version's tools, and Undo takes the book's files back byte for byte, format 3 included", async () => {
    const dir = bookRepo(fresh("campaign-undo"), CAMPAIGN);
    // Its tools from before: brought up to date in the move's own commit.
    cpSync(fileURLToPath(new URL("../../../templates/campaign/.github", import.meta.url)), join(dir, ".github"), { recursive: true });
    writeFileSync(join(dir, ".github/writer/validate.mjs"), "// an older validator\n");
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-qm", "Tools");
    const files = (at = ""): Record<string, string> =>
      Object.assign(
        {},
        ...readdirSync(join(dir, at))
          .filter((n) => n !== ".git" && n !== ".github")
          .map((n) => {
            const path = at ? `${at}/${n}` : n;
            return statSync(join(dir, path)).isDirectory() ? files(path) : { [path]: readFileSync(join(dir, path), "utf8") };
          }),
      );
    const before = files();
    const bible = new BibleOperations(dir, (fn) => fn());
    const plan = await bible.linksMove();
    expect(plan).toMatchObject({ links: 4, entries: ["npc_ma7ra1", "npc_v0ss01", "pc_k1th00"], references: [], disagreements: [] });
    expect(plan!.sideable).toEqual([]);
    const done = await bible.migrate({ links: true });
    expect(done.migrated).toBe(true);
    expect(readFileSync(join(dir, "book.yaml"), "utf8")).toMatch(/^schema_version: 4$/m);
    expect(readFileSync(join(dir, ".github/writer/validate.mjs")).equals(readFileSync(fileURLToPath(new URL("../../../templates/campaign/.github/writer/validate.mjs", import.meta.url))))).toBe(true);
    expect(await bible.linksMove()).toBeUndefined();
    // Undone as the app does it: the book's own files; its tools, which read format 3 too, stay.
    await bible.undo(done.commit!, done.files.filter((f) => !f.startsWith(".github/")));
    expect(files()).toEqual(before);
  });
});

