import { parentOf } from "./book-paths.ts";
import { hasGitIdentity, IDENTITY_MESSAGE } from "./committer.ts";
import { atomicWrite, GITATTRIBUTES, hashText, readBytes, readToolBytes, writableImagePath, writablePath, writableToolPath } from "./files.ts";
import { withDescriptions } from "./picture-descriptions.ts";
import { filesPort, gitPort } from "./ports.ts";

/** One file an operation writes (new text, or an image's bytes) or deletes (null). */
export interface FileWrite {
  path: string;
  content: string | Uint8Array | null;
  /** The hash the caller read: the change is refused if the file is different now. Null: must not exist. Omitted: not checked. */
  base?: string | null;
  /** One of the book's generated files (its tools in .github/writer/, workflows, diagram snapshots), written only by a migration or conversion. */
  tool?: true;
}

export type OperationErrorCode = "BAD_REQUEST" | "NOT_FOUND" | "STALE" | "REFERENCED" | "BLOCKED" | "NOTES_LEFT";

export class OperationError extends Error {
  readonly code: OperationErrorCode;
  /** More for the client: the references that block a delete, the file that changed. */
  readonly details: Record<string, unknown>;

  constructor(code: OperationErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "OperationError";
    this.code = code;
    this.details = details;
  }
}

export interface OperationResult {
  /** The commit that recorded it, or null if nothing changed. */
  commit: string | null;
  /** The files written or deleted. */
  files: string[];
}

/**
 * Apply `changes` to the novel at `root` as one unit and commit them as `message`. Every file is
 * checked against its base first; then they're written one by one (each atomically), and if any write
 * fails, the ones already made are put back as they were. Only these paths are committed: other saved
 * work stays for the background committer. `undoable`: their own saved work is committed first, so
 * the notice's Undo puts it back too. The pictures' own descriptions move with the change (D36). Run it inside the workspace's exclusive section.
 */
export async function transaction(root: string, changes: FileWrite[], message: string, { undoable = false }: { undoable?: boolean } = {}): Promise<OperationResult> {
  if (!changes.length) return { commit: null, files: [] };
  if (!(await hasGitIdentity(root))) throw new OperationError("BLOCKED", IDENTITY_MESSAGE);
  const all = await withDescriptions(root, changes);
  if (undoable) await keepFirst(root, all, message);
  const paths = await applyWrites(root, all);
  await gitPort().stage(root, { paths });
  return { commit: await gitPort().commit(root, message, { paths }), files: paths };
}

/**
 * The files `changes` touch, where they hold saved work not yet committed (or a picture no commit has
 * yet), committed first on their own: the change's commit then holds only the change, and undoing it
 * brings back what was there, that work included, rather than the last commit's.
 */
async function keepFirst(root: string, changes: FileWrite[], message: string): Promise<void> {
  const paths = [...new Set(changes.map((c) => c.path))];
  const pending = (await gitPort().status(root, { paths })).map((e) => e.path);
  if (!pending.length) return;
  await gitPort().stage(root, { paths: pending });
  await gitPort().commit(root, `Saved before: ${message}`, { paths: pending });
}

/**
 * Write `changes` as one unit, checked and put back on a failure as `transaction` does, and leave
 * them for the background committer, as a save is (tasks, D26: a habit ticked daily isn't a commit
 * of its own each day). Returns the paths written. Run it inside the workspace's exclusive section.
 */
export async function applyWrites(root: string, changes: FileWrite[]): Promise<string[]> {
  // What's there now, for the base checks and to put back: as bytes, since images are among them.
  const before = new Map<string, Uint8Array | null>();
  for (const change of changes) {
    const current = change.tool ? await readToolBytes(root, change.path) : await readBytes(root, change.path);
    if (change.base !== undefined && (current?.hash ?? null) !== change.base) {
      throw new OperationError("STALE", `“${change.path}” changed since it was read.`, { path: change.path });
    }
    before.set(change.path, current?.bytes ?? null);
  }

  const done: string[] = [];
  try {
    for (const change of changes) {
      const { content } = change;
      if (content === null) await remove(root, change.path);
      else if (change.tool) await atomicWrite(await writableToolPath(root, change.path), content);
      else if (typeof content === "string") await atomicWrite(await writablePath(root, change.path, content), content);
      else await atomicWrite(await writableImagePath(root, change.path, content), content);
      done.push(change.path);
    }
  } catch (e) {
    for (const path of done.reverse()) {
      const old = before.get(path)!;
      if (old === null) await remove(root, path).catch(() => {});
      else await atomicWrite(filesPort().join(root, path), old).catch(() => {});
    }
    throw e;
  }
  return [...new Set(changes.map((c) => c.path))];
}

/**
 * The book's .gitattributes with `lines` added (files git merges with its union driver, line by line:
 * D19's judgements, D26's ticks), if it doesn't say so yet; nothing when it does.
 */
export async function unionWrites(root: string, lines: string[]): Promise<FileWrite[]> {
  const bytes = await filesPort().read(filesPort().join(root, GITATTRIBUTES));
  const text = bytes === undefined ? "" : new TextDecoder().decode(bytes);
  const have = new Set(text.split(/\r?\n/).map((l) => l.trim()));
  const missing = lines.filter((l) => !have.has(l));
  if (!missing.length) return [];
  const content = `${text}${text && !text.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`;
  return [{ path: GITATTRIBUTES, content, base: bytes === undefined ? null : hashText(bytes), tool: true }];
}

/** Delete a file, and the folders it leaves empty up to the novel's root. */
async function remove(root: string, path: string): Promise<void> {
  const files = filesPort();
  await files.remove(files.join(root, path));
  for (let dir = parentOf(path); dir !== ""; dir = parentOf(dir)) {
    if (!(await files.removeEmptyDir(files.join(root, dir)))) break;
  }
}
