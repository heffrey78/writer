import { resolve } from "node:path";
import type { FoldChoice, LabelFold, LinkSide } from "@writer/core";
import { migrateBook } from "@writer/server";

/**
 * Move the book in `dir` on: its kind's newest shape (D23), entries' notes into its notes (D20), its
 * relationships into its entries as links (D29, format 4), with the writer's `sides`, `choices` and `labels`, leaving out the unused kinds in `leaveOut`, as
 * one commit; return the process exit code.
 */
export async function runMigrate(
  dir: string,
  { sides = {}, choices = {}, labels, leaveOut }: { sides?: Record<string, LinkSide>; choices?: Record<string, FoldChoice>; labels?: Record<string, LabelFold>; leaveOut?: string[] } = {},
  out: (s: string) => void = console.log,
  err: (s: string) => void = console.error,
): Promise<number> {
  const root = resolve(dir);
  const { migration, result } = await migrateBook(root, undefined, { entryNotes: true, shape: true, links: true, sides, choices, ...(labels ? { labels } : {}), ...(leaveOut ? { leaveOut } : {}) });
  if (migration.status === "current") {
    out("Already in the newest format: nothing to do.");
    return 0;
  }
  if (migration.status === "refused") {
    err(migration.reason);
    for (const r of migration.references ?? []) err(`  ${r.path}: ${r.ids.join(", ")}`);
    for (const d of migration.disagreements ?? [])
      err(`  ${d.choice}  the field says ${d.fieldSays.join(", ") || "nothing"}; the relationships say ${d.linksSay.join(", ") || "nothing"}${d.until ? `, until ${d.until}` : ""}`);
    if (migration.disagreements?.length) err(`Choose with --choose <place>=field or --choose <place>=links for each.`);
    return 1;
  }
  out(`Moved, ${result?.commit ? `in commit ${result.commit.slice(0, 7)}` : "with nothing to commit"}: “${migration.message}”.`);
  for (const path of result?.files ?? []) out(`  ${path}`);
  return 0;
}
