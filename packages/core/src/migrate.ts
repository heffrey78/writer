import { entryNotesMove } from "./entry-notes-move.ts";
import type { Disagreement, FoldChoice, LabelFold } from "./link-folds.ts";
import { relationshipsMove, type LinkSide, type RelationshipReference } from "./relationships-move.ts";
import { shapeMove } from "./shape-move.ts";
import { inOlderFormat, MANIFEST, OLDER_FORMAT, readManifest, SCHEMA_VERSION } from "./manifest.ts";
import { overlaySource, type FileSource } from "./source.ts";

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
  | { status: "refused"; reason: string; references?: RelationshipReference[]; disagreements?: Disagreement[] }
  | { status: "migrate"; writes: MigrationWrite[]; message: string };

export interface MigrationOptions {
  /** Move entries' own notes into the book's notes (D20). */
  entryNotes?: boolean;
  /** The moment the moved notes are dated (now by default). */
  now?: Date;
  /** Move a book in its kind's earlier shape to the newest (D23: a campaign's sessions to sessions with scenes). */
  shape?: boolean;
  /** Move the book's relationships into its entries as links, raising it to format 4 (D29, #441). */
  links?: boolean;
  /** Kinds of link (relationship types' keys) to write in the other end's entries. */
  sides?: Readonly<Record<string, LinkSide>>;
  /** Where an entry's field and its relationships disagree (#442), which holds: by each disagreement's choice key. */
  choices?: Readonly<Record<string, FoldChoice>>;
  /** For each of the book's kinds of relationship called what a default field is: fold it under its own key, the default's, or keep it apart. */
  labels?: Readonly<Record<string, LabelFold>>;
  /** Kinds of relationship with none written, by key, not to keep. */
  leaveOut?: readonly string[];
}

/**
 * What moving the book in `source` on would write, or why it can't be: its shape (with `shape`) and its
 * entries' notes (with `entryNotes`). A book with nothing to move is current.
 */
export async function migration(source: FileSource, { entryNotes = false, now, shape = false, links = false, sides, choices, labels, leaveOut }: MigrationOptions = {}): Promise<Migration> {
  const manifest = await readManifest(source);
  if (!manifest) return { status: "refused", reason: (await inOlderFormat(source)) ? OLDER_FORMAT : `There's no ${MANIFEST} here.` };
  if (manifest.version > SCHEMA_VERSION) return { status: "refused", reason: `This book is in format v${manifest.version}, newer than this Writer (v${SCHEMA_VERSION}).` };
  const moved = shape ? await shapeMove(source, now) : undefined;
  const writes: MigrationWrite[] = moved?.moved ? moved.writes : [];
  const move = entryNotes ? await entryNotesMove(overlaySource(source, writes), now) : undefined;
  if (move?.moved) writes.push(...move.writes);
  // Last: the links move reads the entries as the moves before left them.
  const linked = links ? await relationshipsMove(overlaySource(source, writes), { ...(sides ? { sides } : {}), ...(choices ? { choices } : {}), ...(labels ? { labels } : {}), ...(leaveOut ? { leaveOut } : {}) }) : undefined;
  if (linked && !linked.moved && linked.disagreements?.length) {
    const n = linked.disagreements.length;
    return { status: "refused", reason: `${n === 1 ? "One place" : `${n} places`} where an entry's field and its relationships say different things: choose which holds at each, then move the book.`, disagreements: linked.disagreements };
  }
  if (linked && !linked.moved && linked.references) {
    const named = linked.references.map((r) => r.path).join(", ");
    return { status: "refused", reason: `Relationships are named by their IDs in ${named}: once they're links, those would point nowhere. Take them out, then move the book.`, references: linked.references };
  }
  if (linked?.moved) for (const w of linked.writes) {
    const i = writes.findIndex((x) => x.path === w.path);
    if (i >= 0) writes[i] = w;
    else writes.push(w);
  }
  if (!writes.length) return { status: "current" };
  const message = [moved?.moved ? moved.message : undefined, move?.moved ? move.message : undefined, linked?.moved ? linked.message : undefined].filter(Boolean).join("; and ");
  return { status: "migrate", writes, message };
}

