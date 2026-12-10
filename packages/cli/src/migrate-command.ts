import { resolve } from "node:path";
import { migrateBook } from "@writer/server";

/** Move the book in `dir` on: its kind's newest shape (D23), entries' notes into its notes (D20), as one commit; return the process exit code. */
export async function runMigrate(dir: string, out: (s: string) => void = console.log, err: (s: string) => void = console.error): Promise<number> {
  const root = resolve(dir);
  const { migration, result } = await migrateBook(root, undefined, { entryNotes: true, shape: true });
  if (migration.status === "current") {
    out("Already in the newest format: nothing to do.");
    return 0;
  }
  if (migration.status === "refused") {
    err(migration.reason);
    return 1;
  }
  out(`Moved, ${result?.commit ? `in commit ${result.commit.slice(0, 7)}` : "with nothing to commit"}: “${migration.message}”.`);
  for (const path of result?.files ?? []) out(`  ${path}`);
  return 0;
}
