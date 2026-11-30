import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { dictationFile, dictationRoutes, opening, readDictationFile } from "../src/dictation-routes.ts";
import { hashText, memoryFilesPort, setPorts, type GitPort, type Host } from "../src/engine-index.ts";
import { useNodePorts } from "../src/node-ports.ts";

/** Dictations not yet placed (D25, #257): files of their own in the config folder, on the files port. */

const host: Host = {
  env: () => ({}),
  configDir: () => "/config",
  booksDir: () => "/books",
  ghWriterConfigDir: () => undefined,
  templates: () => "/templates",
  absolute: (p) => p,
  shown: (p) => p,
};

let files: ReturnType<typeof memoryFilesPort>;
const routes = dictationRoutes();
const call = (method: string, path: string, body?: unknown) =>
  routes.request(path, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
const text = (path: string) => new TextDecoder().decode(files.files.get(path));

beforeEach(() => {
  files = memoryFilesPort();
  setPorts({ git: {} as GitPort, files, host });
});
afterAll(() => useNodePorts());

describe("dictations on the device", () => {
  it("writes a new one with its date and words, then each change over the hash it was read with", async () => {
    const first = await call("PUT", "/d1", { text: "The bridge at dawn.", base: null });
    expect(first.status).toBe(200);
    const { hash } = (await first.json()) as { hash: string };
    const written = text("/config/dictations/d1.md");
    expect(written).toMatch(/^---\ncreated: \d{4}-\d\d-\d\dT[\d:.]+Z\nwords: 4\n---\nThe bridge at dawn\.$/);
    expect(hash).toBe(hashText(written));
    const created = readDictationFile(written).created;

    const next = await call("PUT", "/d1", { text: "The bridge at dawn.\n\nIt was smaller.", base: hash });
    expect(next.status).toBe(200);
    const again = text("/config/dictations/d1.md");
    // Begun when it was begun, whatever's written after.
    expect(readDictationFile(again)).toEqual({ created, text: "The bridge at dawn.\n\nIt was smaller." });
    expect(again).toContain("words: 7\n");
  });

  it("refuses a write over a change, with what's there now, and a new one where one is already", async () => {
    const { hash } = (await (await call("PUT", "/d1", { text: "one", base: null })).json()) as { hash: string };
    await call("PUT", "/d1", { text: "one two", base: hash });
    const stale = await call("PUT", "/d1", { text: "one three", base: hash });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { current: { text: string } }).current.text).toBe("one two");
    expect((await call("PUT", "/d1", { text: "fresh", base: null })).status).toBe(409);
    // Gone underneath: the current is null.
    await call("DELETE", "/d1");
    const gone = await call("PUT", "/d1", { text: "x", base: hash });
    expect(gone.status).toBe(409);
    expect(((await gone.json()) as { current: unknown }).current).toBeNull();
  });

  it("lists them newest first with their first words and counts, and reads and deletes one", async () => {
    await files.write("/config/dictations/older.md", dictationFile("2026-11-28T22:10:00.000Z", "Idea for chapter nine: Ben finds the ledger."));
    await files.write("/config/dictations/newer.md", dictationFile("2026-11-29T07:42:00.000Z", "The bridge at dawn\nlooked smaller."));
    // Not a dictation: left out.
    await files.write("/config/dictations/notes.txt", "x");
    const { dictations } = (await (await call("GET", "/")).json()) as { dictations: { id: string; words: number; first: string; created: string }[] };
    expect(dictations.map((d) => [d.id, d.words, d.first])).toEqual([
      ["newer", 6, "The bridge at dawn looked smaller."],
      ["older", 8, "Idea for chapter nine: Ben finds the ledger."],
    ]);

    const one = (await (await call("GET", "/older")).json()) as { text: string; created: string };
    expect(one).toMatchObject({ text: "Idea for chapter nine: Ben finds the ledger.", created: "2026-11-28T22:10:00.000Z" });
    expect((await call("DELETE", "/older")).status).toBe(204);
    expect(files.files.has("/config/dictations/older.md")).toBe(false);
    expect((await call("GET", "/older")).status).toBe(404);
    expect((await call("DELETE", "/older")).status).toBe(404);
  });

  it("lists none before the first, and refuses an ID that would leave the folder", async () => {
    expect(await (await call("GET", "/")).json()).toEqual({ dictations: [] });
    for (const id of ["..", "a.b", "a%2F..%2Fb"]) expect([400, 404]).toContain((await call("PUT", `/${id}`, { text: "x", base: null })).status);
    expect([...files.files.keys()]).toEqual([]);
  });

  it("reads a file written by hand, without front matter, as all text", () => {
    expect(readDictationFile("Just words.\n")).toEqual({ text: "Just words.\n" });
    expect(opening(`${"word ".repeat(40)}end`)).toMatch(/^word( word)+…$/);
  });
});
