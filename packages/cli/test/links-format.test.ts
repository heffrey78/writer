import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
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
