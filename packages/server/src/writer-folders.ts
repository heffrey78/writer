import { filesUnder, GITATTRIBUTES, OLD_TOOLS_DIR, readToolBytes, TOOLS_DIR, WORKFLOWS_DIR } from "./files.ts";
import type { FileWrite } from "./operations.ts";
import { filesPort, gitPort } from "./ports.ts";

/*
 * A book's two folders that kept gh-writer's name (#335): its clone's caches, .git/gh-writer/ (the issues
 * and their offline outbox, the tasks' and the board's last-synced values, the writing stats, the
 * discarded versions), and its tools, .github/gh-writer/. Opening a book moves both: the caches before
 * anything reads them, the tools in one commit with the workflows and .gitattributes that name them.
 */

/** The clone's caches, in its git folder: never committed. */
const CACHES = "writer";
const OLD_CACHES = "gh-writer";

/** Each book's git folder, by its root: asked of git once. */
const gitDirs = new Map<string, string>();

/**
 * The folder of the clone's caches (.git/writer/), gh-writer's (.git/gh-writer/) moved there first if
 * it's there: in one rename, so the offline outbox and the last-synced values go together or not at all.
 * A clone that has both keeps the new folder, which this Writer has been writing, and leaves the old as
 * it is.
 */
export async function cacheDir(root: string): Promise<string> {
  const files = filesPort();
  let git = gitDirs.get(root);
  if (!git) gitDirs.set(root, (git = await gitPort().gitDir(root)));
  const [dir, old] = [files.join(git, CACHES), files.join(git, OLD_CACHES)];
  if ((await files.stat(old))?.kind === "dir" && !(await files.stat(dir))) {
    // Another reader may have moved it a moment before.
    await files.rename(old, dir).catch(async (e: unknown) => {
      if (!(await files.stat(dir))) throw e;
    });
  }
  return dir;
}

/** The path of the cache `name` (issues.json, tasks.json…) in the clone at `root`. */
export async function cacheFile(root: string, name: string): Promise<string> {
  return filesPort().join(await cacheDir(root), name);
}

/** Whether the book at `root` still has its tools in gh-writer's folder. */
export async function hasOldTools(root: string): Promise<boolean> {
  return (await filesUnder(filesPort().join(root, OLD_TOOLS_DIR))).length > 0;
}

/**
 * What moving the tools out of gh-writer's folder writes, besides the tools at the new one: every file in
 * the old folder deleted, and the book's workflows and .gitattributes made to name the new. Nothing for a
 * book without the old folder.
 */
export async function oldToolWrites(root: string): Promise<FileWrite[]> {
  const old = await filesUnder(filesPort().join(root, OLD_TOOLS_DIR));
  if (!old.length) return [];
  const writes: FileWrite[] = old.map((name) => ({ path: `${OLD_TOOLS_DIR}/${name}`, content: null, tool: true }));
  const workflows = (await filesUnder(filesPort().join(root, WORKFLOWS_DIR))).map((name) => `${WORKFLOWS_DIR}/${name}`);
  for (const path of [...workflows, GITATTRIBUTES]) {
    const current = await readToolBytes(root, path).catch(() => undefined);
    if (!current) continue;
    const text = decoder.decode(current.bytes);
    const moved = text.replaceAll(`${OLD_TOOLS_DIR}/`, `${TOOLS_DIR}/`);
    if (moved !== text) writes.push({ path, content: moved, base: current.hash, tool: true });
  }
  return writes;
}

const decoder = new TextDecoder();
