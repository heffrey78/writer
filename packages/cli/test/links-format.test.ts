import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { nodeSource } from "@writer/core/node";
import { loadBook, migration, readManifest, validateBook } from "@writer/core";

/*
 * Format 4 (D29, amended 2026-12-21): a book whose relationships moved into its entries is raised to
 * format 4 in the move's own commit, so a copy of Writer from before it refuses the book, saying to
 * update, rather than misreading its links. The fixture is the campaign template's vendored validator
 * as main had it at 880fdc4, the last format 3 Writer.
 */

const sample = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-campaign", import.meta.url));
const older = fileURLToPath(new URL("./fixtures/format-3-validate.mjs", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "writer-format-4-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

async function moved(): Promise<string> {
  const dir = join(tmp, `campaign-${Math.random().toString(36).slice(2)}`);
  cpSync(sample, dir, { recursive: true });
  const m = await migration(nodeSource(dir), { links: true });
  if (m.status !== "migrate") throw new Error(`not moved: ${m.status}`);
  for (const w of m.writes) {
    if (w.content === null) rmSync(join(dir, w.path));
    else writeFileSync(join(dir, w.path), w.content);
  }
  return dir;
}

describe("a moved book", () => {
  it("is format 4, and this version reads it and finds nothing wrong", async () => {
    const dir = await moved();
    expect((await readManifest(nodeSource(dir)))!.version).toBe(4);
    expect(validateBook(await loadBook(nodeSource(dir))).filter((d) => d.severity === "error")).toEqual([]);
  });

  it("is refused by main's format 3 validator, which says to update Writer", async () => {
    const dir = await moved();
    const run = spawnSync("node", [older, dir], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
    expect(`${run.stdout}${run.stderr}`).toMatch(/E_SCHEMA_VERSION +schema_version 4 is newer than this validator supports \(3\); update Writer/);
    // The same validator reads the book before the move as it always did.
    const before = spawnSync("node", [older, sample], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
    expect(before.stdout).toMatch(/0 errors/);
  });
});

/** The CLI, on Node, with plain output and a scratch library. */
const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const cli = (...args: string[]) => {
  const { FORCE_COLOR: _, ...rest } = process.env;
  const r = spawnSync("node", [main, ...args], { encoding: "utf8", env: { ...rest, NO_COLOR: "1", WRITER_CONFIG_DIR: join(tmp, "config") } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const repoOf = (dir: string) => {
  for (const args of [["init", "-q"], ["config", "user.name", "t"], ["config", "user.email", "t@t"], ["add", "-A"], ["commit", "-qm", "Draft"]]) spawnSync("git", ["-C", dir, ...args]);
  return dir;
};

describe("writer migrate and validate --links (#443)", () => {
  it("moves the sample campaign to format 4 in one commit, which main's validator refuses; validate --links says where Marta is linked from", () => {
    const dir = repoOf(join(tmp, "cli-campaign"));
    cpSync(sample, dir, { recursive: true });
    repoOf(dir);
    const r = cli("migrate", dir);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toMatch(/^Moved, in commit [0-9a-f]{7}: “4 relationships moved into 3 entries as links”\.\n/);
    expect(spawnSync("node", [older, dir], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } }).stdout).toMatch(/E_SCHEMA_VERSION/);
    expect(cli("validate", dir)).toMatchObject({ code: 0, out: expect.stringContaining("0 errors, 0 warnings") });
    expect(cli("validate", dir, "--links", "npc_ma7ra1").out).toBe(
      "Marta Hollin (npc_ma7ra1): 2 links\n" +
        "  Factions The Watch, until “Prep, in Session 2”  codex/npcs/marta.md\n" +
        "  Factions The Tide Choir, from “Prep, in Session 2”  codex/npcs/marta.md\n",
    );
    expect(cli("validate", dir, "--links", "fac_t1de00").out).toBe(
      "The Tide Choir (fac_t1de00): 2 links\n" + "  Members Marta Hollin, from “Prep, in Session 2”  codex/npcs/marta.md\n" + "  Members Voss  codex/npcs/voss.md\n",
    );
    expect(cli("migrate", dir)).toMatchObject({ code: 0, out: "Already in the newest format: nothing to do.\n" });
  });

  it("refuses a campaign whose NPC's faction and Member of disagree, listing where; moves it with a choice for each", () => {
    const dir = join(tmp, "cli-disagree");
    cpSync(sample, dir, { recursive: true });
    const marta = join(dir, "codex/npcs/marta.md");
    writeFileSync(marta, readFileSync(marta, "utf8").replace("name: Marta Hollin\n", "name: Marta Hollin\nfields:\n  faction: fac_t1de00\n"));
    repoOf(dir);
    const refused = cli("migrate", dir);
    expect(refused.code).toBe(1);
    expect(refused.err).toBe(
      "One place where an entry's field and its relationships say different things: choose which holds at each, then move the book.\n" +
        "  npc_ma7ra1.factions@start  the field says fac_t1de00; the relationships say fac_watch0, until scn_tw0002\n" +
        "Choose with --choose <place>=field or --choose <place>=links for each.\n",
    );
    expect(spawnSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" }).stdout).toBe("");
    const moved = cli("migrate", dir, "--choose", "npc_ma7ra1.factions@start=field");
    expect(moved.code, moved.err).toBe(0);
    expect(readFileSync(marta, "utf8")).toContain("fields:\n  factions:\n    - fac_t1de00\n");
  });

  it("folds the novel's own Allied with into the novel's under its own key, or the novel's with --label, or keeps them apart; refuses any other way (#442)", () => {
    const novel = fileURLToPath(new URL("../../../packages/core/test/fixtures/format-3/sample-novel", import.meta.url));
    const allied = (how?: string) => {
      const dir = join(tmp, `cli-allied-${how ?? "unchosen"}`);
      cpSync(novel, dir, { recursive: true });
      repoOf(dir);
      const r = cli("migrate", dir, ...(how ? ["--label", `allies=${how}`] : []));
      expect(r.code, r.err).toBe(0);
      const manifest = readFileSync(join(dir, "book.yaml"), "utf8");
      return [...manifest.matchAll(/- key: (\w+)\n\s+label: Allied with\n/g)].map((m) => m[1]);
    };
    expect(allied()).toEqual(["allies"]);
    expect(allied("own")).toEqual(["allies"]);
    expect(allied("default")).toEqual(["ally"]);
    expect(allied("apart")).toEqual(["allies"]);
    expect(cli("migrate", join(tmp, "nowhere"), "--label", "allies=both")).toMatchObject({ code: 1, err: '--label needs <name>=own or default or apart, not "allies=both"\n' });
  });
});

