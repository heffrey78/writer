import { parseYaml } from "./parse.ts";
import type { FileSource } from "./source.ts";

/*
 * A book's manifest: its settings, and what kind of book it is (D15), in book.yaml. A folder without
 * one isn't a book. Formats 1 and 2 kept a novel's settings in novel.yaml, which this Writer no longer
 * reads: such a folder is refused, saying how to move it.
 */

/** The manifest. */
export const MANIFEST = "book.yaml";

/**
 * The newest format this build reads and writes: 4, a book whose links are its entries' fields (D29).
 * Format 3 (book.yaml naming the book's kind, links still in relationships.yaml) is read too, and
 * written as it is until it's moved (#441).
 */
export const SCHEMA_VERSION = 4;

/** The format a book is in once its relationships moved into its entries as links (D29, #441). */
export const LINKS_FORMAT = 4;

/** The oldest format this build reads: 3. A book without a schema_version is in it. */
export const FIRST_FORMAT = 3;

/** Where formats 1 and 2 kept a novel's settings: only to recognize such a folder, and refuse it. */
const OLDER_MANIFEST = "novel.yaml";

/** Why a folder in format 1 or 2 isn't opened, and what to do about it. */
export const OLDER_FORMAT =
  "This book is in an older format, which this Writer no longer opens. Open it in gh-writer or an earlier Writer, move it to the new format there (Move this book to the new format…), sync, and open it here again.";

export interface Manifest {
  text: string;
  /** Its schema_version (FIRST_FORMAT, 3, when it has none). */
  version: number;
  /** The kind it names; undefined when it names none. */
  kind: string | undefined;
}

/** The book's manifest, book.yaml; undefined in a folder without one. */
export async function readManifest(source: Pick<FileSource, "read">): Promise<Manifest | undefined> {
  const text = await source.read(MANIFEST);
  if (text === undefined) return undefined;
  const data = parseYaml(text, MANIFEST).data;
  const fields = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const version = typeof fields["schema_version"] === "number" ? fields["schema_version"] : FIRST_FORMAT;
  const kind = typeof fields["kind"] === "string" ? fields["kind"] : undefined;
  return { text, version, kind };
}

/** Whether `source` is a book in format 1 or 2: novel.yaml, and no book.yaml. */
export async function inOlderFormat(source: Pick<FileSource, "read">): Promise<boolean> {
  return (await source.read(MANIFEST)) === undefined && (await source.read(OLDER_MANIFEST)) !== undefined;
}
