import { describe, expect, it } from "vitest";
import { loadBook, memorySource, migration, OLDER_FORMAT, unreadable, validate } from "../src/index.ts";

const BOOK = "schema_version: 3\nkind: novel\nid: nv_4k8h2c\ntitle: Tiny\n";

describe("migration", () => {
  // What it moves (a kind's shape, entries' notes) is tested with those moves.
  it("has nothing to do for a book with nothing to move", async () => {
    expect(await migration(memorySource({ "book.yaml": BOOK }))).toEqual({ status: "current" });
    expect(await migration(memorySource({ "book.yaml": BOOK }), { entryNotes: true, shape: true })).toEqual({ status: "current" });
  });

  it("refuses a newer format, a book in format 1 or 2, and a folder with no manifest", async () => {
    const reason = async (files: Record<string, string>) => {
      const m = await migration(memorySource(files));
      return m.status === "refused" ? m.reason : m.status;
    };
    expect(await reason({ "book.yaml": BOOK.replace("3", "4") })).toMatch(/format v4, newer than this Writer/);
    expect(await reason({ "novel.yaml": "schema_version: 2\nid: nv_4k8h2c\ntitle: Tiny\n" })).toBe(OLDER_FORMAT);
    expect(await reason({})).toBe("There's no book.yaml here.");
  });
});

describe("a book in format 1 or 2 (novel.yaml)", () => {
  const OLD = { "novel.yaml": "schema_version: 2\nid: nv_4k8h2c\ntitle: Tiny\n", "manuscript/_order.yaml": "chapters: []\n" };

  it("isn't read: the loader says only that, in the writer's words, and what to do", async () => {
    const book = await loadBook(memorySource(OLD));
    expect(unreadable(book)).toBe(true);
    expect(book.config).toBeUndefined();
    expect(book.diagnostics).toEqual([{ severity: "error", code: "E_OLDER_FORMAT", file: "novel.yaml", message: OLDER_FORMAT }]);
    expect(OLDER_FORMAT).toMatch(/older format/);
    expect(OLDER_FORMAT).toMatch(/gh-writer or an earlier Writer/);
    expect(OLDER_FORMAT).toMatch(/Move this book to the new format/);
  });

  it("is an error to the validator, with nothing else checked", async () => {
    const r = await validate(memorySource(OLD));
    expect(r.errors).toBe(1);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["E_OLDER_FORMAT"]);
  });

  it("is a book when book.yaml is there too: novel.yaml is then just a file", async () => {
    const book = await loadBook(memorySource({ ...OLD, "book.yaml": BOOK }));
    expect(unreadable(book)).toBe(false);
    expect(book.config?.title).toBe("Tiny");
  });
});
