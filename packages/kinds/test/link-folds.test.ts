import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { campaign, journal, nonfiction, novel } from "../src/index.ts";

/** A kind's default link fields (#442's fold table) are its template's, as a new book reads them. */
describe("each kind's default link fields", () => {
  for (const kind of [campaign, journal, novel, nonfiction]) {
    it(`${kind.key}: as its template declares them`, async () => {
      const book = await loadBook(nodeSource(fileURLToPath(new URL(`../../../templates/${kind.key}`, import.meta.url))));
      for (const [type, fields] of Object.entries(kind.linkFolds!.fields)) {
        const declared = book.entityTypes.find((t) => t.key === type)!.fields ?? [];
        for (const f of fields) expect(declared.find((d) => d.key === f.key), `${type}.${f.key}`).toEqual(f);
      }
      // Each fold names a default field.
      for (const f of kind.linkFolds!.folds) expect(Object.values(kind.linkFolds!.fields).some((list) => list.some((d) => d.key === f.into)), f.into).toBe(true);
    });
  }
});
