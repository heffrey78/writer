import { entryNotesMove } from "./entry-notes-move.ts";
import { shapeMove } from "./shape-move.ts";
import { inOlderFormat, MANIFEST, OLDER_FORMAT, readManifest, SCHEMA_VERSION } from "./manifest.ts";
import type { FileSource } from "./source.ts";

/*
 * Moving a book in format 3 on, within it: a kind's earlier shape to its newest (D23: a campaign's
 * sessions to sessions with scenes), and each entry's own notes into the book's notes (D20). No format
 * number says whether a book needs either, so each is looked for. The result is the files to write, for
 * the caller to commit as one change.
 */

/** A file to write, or to remove (content null). */
export interface MigrationWrite {
  path: string;
  content: string | null;
}

export type Migration =
  | { status: "current" }
  | { status: "refused"; reason: string }
  | { status: "migrate"; writes: MigrationWrite[]; message: string };

export interface MigrationOptions {
  /** Move entries' own notes into the book's notes (D20). */
  entryNotes?: boolean;
  /** The moment the moved notes are dated (now by default). */
  now?: Date;
  /** Move a book in its kind's earlier shape to the newest (D23: a campaign's sessions to sessions with scenes). */
  shape?: boolean;
}

/**
 * What moving the book in `source` on would write, or why it can't be: its shape (with `shape`) and its
 * entries' notes (with `entryNotes`). A book with nothing to move is current.
 */
export async function migration(source: FileSource, { entryNotes = false, now, shape = false }: MigrationOptions = {}): Promise<Migration> {
  const manifest = await readManifest(source);
  if (!manifest) return { status: "refused", reason: (await inOlderFormat(source)) ? OLDER_FORMAT : `There's no ${MANIFEST} here.` };
  if (manifest.version > SCHEMA_VERSION) return { status: "refused", reason: `This book is in format v${manifest.version}, newer than this Writer (v${SCHEMA_VERSION}).` };
  const moved = shape ? await shapeMove(source) : undefined;
  const writes: MigrationWrite[] = moved?.moved ? moved.writes : [];
  const move = entryNotes ? await entryNotesMove(overlay(source, writes), now) : undefined;
  if (!move?.moved && !writes.length) return { status: "current" };
  if (move?.moved) writes.push(...move.writes);
  const message = [moved?.moved ? moved.message : undefined, move?.moved ? move.message : undefined].filter(Boolean).join("; and ");
  return { status: "migrate", writes, message };
}

/** `source` as it will be once `writes` are made (a removed file reads as nothing; listings unchanged but for added files). */
function overlay(source: FileSource, writes: readonly MigrationWrite[]): FileSource {
  const changed = new Map(writes.map((w) => [w.path, w.content]));
  return {
    async list(dir) {
      const prefix = dir ? `${dir}/` : "";
      const entries = new Map((await source.list(dir)).map((e) => [e.name, e.dir]));
      for (const [path, content] of changed) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash >= 0) entries.set(rest.slice(0, slash), true);
        else if (content === null) entries.delete(rest);
        else entries.set(rest, false);
      }
      return [...entries].map(([name, isDir]) => ({ name, dir: isDir })).sort((a, b) => a.name.localeCompare(b.name));
    },
    async read(path) {
      return changed.has(path) ? (changed.get(path) ?? undefined) : source.read(path);
    },
  };
}
