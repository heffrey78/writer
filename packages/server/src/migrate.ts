import { migration, type FileSource, type Migration, type MigrationOptions } from "@writer/core";
import { filesUnder, readToolBytes, sameBytes, TOOLS_DIR } from "./files.ts";
import { templateOf } from "./new-book.ts";
import { transaction, type FileWrite, type OperationResult } from "./operations.ts";
import { bookSource, filesPort } from "./ports.ts";
import { hasOldTools, oldToolWrites } from "./writer-folders.ts";

/*
 * Moving a book on (writer migrate, the app's command) as one commit: core's migration of its files (a
 * kind's earlier shape, D23; entries' notes into the book's notes, D20), and the novel template's
 * vendored tools (.github/writer/), so the book's own workflows read what was moved.
 */

/** What migrating the book at `root` would write, with the tools from `templateDir` where the book has them. */
export async function migrationWrites(root: string, templateDir = templateOf("novel"), options: MigrationOptions = {}): Promise<{ migration: Migration; writes: FileWrite[] }> {
  const m = await migration(bookSource(root), options);
  if (m.status !== "migrate") return { migration: m, writes: [] };
  return { migration: m, writes: [...m.writes, ...(await toolWrites(root, templateDir))] };
}

/**
 * Migrate the book at `root` in one commit, as `options` ask (its shape, its entries' notes). Nothing is
 * written unless the migration's status is "migrate".
 */
export async function migrateBook(root: string, templateDir = templateOf("novel"), options: MigrationOptions = {}): Promise<{ migration: Migration; result?: OperationResult }> {
  const { migration: m, writes } = await migrationWrites(root, templateDir, options);
  if (m.status !== "migrate") return { migration: m };
  return { migration: m, result: await transaction(root, writes, m.message) };
}

/**
 * `base` as it will be once `writes` are made: their text read in place of what's on disk, files they
 * remove gone, and files they add listed. (Binary writes read as nothing: no model reads them.)
 */
export function overlay(base: FileSource, writes: FileWrite[]): FileSource {
  const changed = new Map(writes.map((w) => [w.path, w.content]));
  return {
    async list(dir) {
      const prefix = dir ? `${dir}/` : "";
      const entries = new Map((await base.list(dir)).map((e) => [e.name, e.dir]));
      for (const [path, content] of changed) {
        if (!path.startsWith(prefix) || path.split("/").some((s) => s.startsWith("."))) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash >= 0) entries.set(rest.slice(0, slash), true);
        else if (content === null) entries.delete(rest);
        else entries.set(rest, false);
      }
      return [...entries].map(([name, isDir]) => ({ name, dir: isDir })).sort((a, b) => a.name.localeCompare(b.name));
    },
    async read(path) {
      if (!changed.has(path)) return base.read(path);
      const content = changed.get(path);
      return typeof content === "string" ? content : undefined;
    },
  };
}

/**
 * The template's tools that differ from the novel's, for a novel that carries tools at all: written by a
 * migration, and before a book's first field declaration or list of entries (D18), so its Action reads them.
 * A book with its tools still in gh-writer's folder has them moved too (#335).
 */
export async function toolWrites(root: string, templateDir = templateOf("novel")): Promise<FileWrite[]> {
  const files = filesPort();
  const theirs = await filesUnder(files.join(root, TOOLS_DIR));
  const moving = await oldToolWrites(root);
  if (!theirs.length && !moving.length) return [];
  const writes: FileWrite[] = [];
  for (const name of await filesUnder(files.join(templateDir, TOOLS_DIR))) {
    const path = `${TOOLS_DIR}/${name}`;
    const bytes = (await files.read(files.join(templateDir, TOOLS_DIR, name)))!;
    const current = await readToolBytes(root, path);
    if (!current || !sameBytes(current.bytes, bytes)) writes.push({ path, content: new Uint8Array(bytes), tool: true });
  }
  return [...writes, ...moving];
}

/**
 * Move the book's tools out of gh-writer's folder (.github/gh-writer/) into .github/writer/, in one
 * commit: the template's tools written at the new path, the old folder removed, and the workflows and
 * .gitattributes that name it made to name the new. Done when a book is opened; nothing for a book
 * already moved.
 */
export async function moveTools(root: string, templateDir = templateOf("novel")): Promise<OperationResult | undefined> {
  if (!(await hasOldTools(root))) return undefined;
  return transaction(root, await toolWrites(root, templateDir), "Move Writer's tools to .github/writer/");
}

