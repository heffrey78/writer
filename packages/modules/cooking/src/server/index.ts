import { appendLogLine, editFrontMatter, isDay, logUnionLine } from "@writer/core";
import { body, hashText, operation, OperationError, unionWrites, type BibleOperations, type FileWrite, type OperationResult, type ServerModule } from "@writer/server/engine";
import { COOKED, cookingLine } from "../core/index.ts";

/**
 * Keep a recipe cooked on the day `on` (the cook's, YYYY-MM-DD), all in one commit: its line in
 * cooked.yaml, a note on the recipe where there are `words` of how it went, and the recipe's status
 * where `status` is another. BibleOperations.undo takes it back, given the commit and `files`.
 */
export async function keepCooking(bible: BibleOperations, { recipe: id, on, made, words, status }: Record<string, unknown>): Promise<OperationResult & { note: string | null }> {
  if (!isDay(on)) throw new OperationError("BAD_REQUEST", "A day is a date, YYYY-MM-DD.");
  const done = await bible.change(
    async (book, read) => {
      const recipe = book.allPieces.find((p) => p.id === id);
      if (!recipe) throw new OperationError("NOT_FOUND", "There's no such recipe in this book: it may have been deleted.");
      if (status !== undefined && !book.kind.statuses.some((s) => s.key === status)) throw new OperationError("BAD_REQUEST", "That isn't one of a recipe's statuses.");
      const text = typeof words === "string" ? words.trim() : "";
      const note = text ? bible.newNote(book, { title: `Cooked: ${recipe.title}`, note: text, scenes: [recipe.id] }) : undefined;
      const log = await read(COOKED.file);
      const line = cookingLine({ recipe: recipe.id, on, ...(typeof made === "string" && made.trim() ? { made: made.trim() } : {}), ...(note ? { note: note.id } : {}) });
      const writes: FileWrite[] = [{ path: COOKED.file, content: appendLogLine(COOKED, log ?? "", line), base: log === undefined ? null : hashText(log) }];
      if (note) writes.push(note.write);
      if (typeof status === "string" && status !== recipe.status) {
        const file = (await read(recipe.file)) ?? "";
        writes.push({ path: recipe.file, content: editFrontMatter(file, [{ path: ["status"], value: status }]), base: hashText(file) });
      }
      return { writes: [...writes, ...(await unionWrites(bible.root, [logUnionLine(COOKED)]))], message: `Cooked “${recipe.title}”`, extra: { note: note?.id ?? null } };
    },
    { undoable: true },
  );
  // Undo leaves .gitattributes: the log merges line by line from now on, whatever's in it.
  return { ...done, files: done.files.filter((f) => !f.startsWith(".")) };
}

/**
 * Cooking's server half (#495), under /api/novels/:id/cooking:
 *
 * POST /cooked  { recipe, on, made?, words?, status? } → 201 { commit, files, note }
 */
export const cookingServer: ServerModule = {
  id: "cooking",
  routes(routes) {
    routes.post("/cooked", async (c) => {
      const fields = await body(c);
      return operation(c, () => keepCooking(c.var.ws.bible, fields), 201);
    });
  },
};
