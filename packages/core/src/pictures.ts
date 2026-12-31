import { replaceBracketed, type BracketRule } from "./bracketed.ts";
import { picturePath, pictures, type Book } from "./model.ts";
import { fileTypesOf } from "./modules.ts";

/*
 * Where each picture in a book is used (#370, #369): the pieces, notes, entries and modules' records
 * whose prose shows it, the entries it's the portrait of, the book's cover, and the modules' files
 * (a mood board) that show it. What Delete from the book removes, what the gallery lists and what
 * Copy to… adds to, as edits to a file's text that leave the rest of it byte for byte.
 */

/** What kind of thing uses a picture: a module's record or file by its type's key ("event", "board"). */
export type PictureUseKind = "piece" | "note" | "entry" | "record" | "file" | "cover";

export interface PictureUse {
  kind: PictureUseKind;
  /** The piece's, note's, entry's, record's or file's ID; the cover's is "book". */
  id: string;
  title: string;
  /** The file that names the picture. */
  file: string;
  /** A record's or a module file's type key. */
  type?: string;
  /** An entry's own picture (its portrait), rather than one in its words. */
  portrait?: true;
  /** The picture's description there, where it has one. */
  alt?: string;
}

/** A picture the book uses, with every use of it in reading order: pieces, notes, entries, records, files, then the cover. */
export interface BookPicture {
  path: string;
  /** Its description: the first a text or a board gives it, else its own line in images/_descriptions.yaml (D36), else what it's the picture of. */
  alt: string;
  caption?: string;
  uses: PictureUse[];
}

/** Every picture the book uses, by path, with its uses: the gallery's and Delete from the book's. */
export function bookPictures(book: Book): BookPicture[] {
  const found = new Map<string, BookPicture>();
  const use = (path: string, u: PictureUse, caption?: string) => {
    const picture = found.get(path) ?? { path, alt: "", uses: [] };
    if (!picture.caption && caption) picture.caption = caption;
    picture.uses.push(u);
    found.set(path, picture);
  };
  const prose = (body: string, u: Omit<PictureUse, "alt">) => {
    const seen = new Set<string>();
    for (const p of pictures(body)) {
      const path = picturePath(p.src);
      if (!path || seen.has(path)) continue;
      seen.add(path);
      use(path, { ...u, ...(p.alt ? { alt: p.alt } : {}) }, p.caption);
    }
  };
  for (const piece of book.allPieces) prose(piece.body, { kind: "piece", id: piece.id, title: piece.title, file: piece.file });
  for (const note of book.notes) prose(note.body, { kind: "note", id: note.id, title: note.title, file: note.file });
  for (const entry of book.entities) {
    if (entry.image) use(entry.image, { kind: "entry", id: entry.id, title: entry.name, file: entry.file, portrait: true, alt: entry.name });
    prose(entry.body, { kind: "entry", id: entry.id, title: entry.name, file: entry.file });
  }
  for (const record of book.moduleRecords) prose(record.body, { kind: "record", id: record.id, title: record.title, file: record.file, type: record.type });
  const fileTypes = new Map(fileTypesOf(book.kind).map((t) => [t.key, t]));
  for (const f of book.moduleFiles) {
    const described = fileTypes.get(f.type)?.descriptions?.(f.data) ?? {};
    for (const path of new Set(f.pictures)) use(path, { kind: "file", id: f.id, title: f.title, file: f.file, type: f.type, ...(described[path] ? { alt: described[path] } : {}) });
  }
  if (book.config?.cover) use(book.config.cover, { kind: "cover", id: "book", title: book.config.title ?? "", file: book.manifest, alt: book.config.title ? `The cover of ${book.config.title}` : "The cover" });
  const own = ownDescriptions(book);
  for (const p of found.values()) p.alt = p.uses.find(describedByUse)?.alt ?? own.get(p.path) ?? p.uses.find((u) => u.alt)?.alt ?? "";
  return [...found.values()];
}

/** Whether a use says what the picture shows: a text or a board does; an entry's portrait and the cover are only named after what they're of. */
export const describedByUse = (use: PictureUse): boolean => !!use.alt && !use.portrait && use.kind !== "cover";

/** The descriptions kept for pictures nothing describes (D36), by path: the last, where a merge left two. */
export const ownDescriptions = (book: Pick<Book, "pictureDescriptions">): Map<string, string> => new Map(book.pictureDescriptions.map((d) => [d.picture, d.description]));

/** Every use of the picture at `path` (images/…), in reading order; none if nothing uses it. */
export function pictureUses(book: Book, path: string): PictureUse[] {
  return bookPictures(book).find((p) => p.path === path)?.uses ?? [];
}

/** A picture, its description's brackets escaped: one after an odd number of backslashes doesn't end it. */
const PICTURE: BracketRule = { open: "![", stop: /\n|(?<=(?:^|[^\\])(?:\\\\)*)\]/g, close: /\]\(\s*(?:<(?=[^\s)>]))?(?=[^\s)>])/y, targetEnd: /[\s)>]/g, rest: />?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/y, empty: true };

const blank = (line: string) => line.trim() === "";

/**
 * `text` (a Markdown file, front matter and all) without the picture at `path` (images/…): a line that
 * shows only it goes, with the blank line after it (or before, at the end), and on a line with words
 * it's cut out of them. Everything else stays byte for byte.
 */
export function removePictureFromText(text: string, path: string): string {
  const lines = text.split(/(?<=\n)/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let hit = false;
    const rest = replaceBracketed(line, PICTURE, (p) => (picturePath(p.target) === path ? ((hit = true), "") : line.slice(p.start, p.end)));
    if (!hit) continue;
    if (!blank(rest)) {
      lines[i] = rest;
      continue;
    }
    lines.splice(i, 1);
    // The blank line that set it apart goes with it: the one after, or at the end the one before.
    if (i < lines.length && blank(lines[i]!)) lines.splice(i, 1);
    else if (i > 0 && blank(lines[i - 1]!)) {
      lines.splice(i - 1, 1);
      i--;
      // What was the last line ends the file as the text did: with its newline, or without.
      if (i === lines.length && i > 0 && !text.endsWith("\n")) lines[i - 1] = lines[i - 1]!.replace(/\n$/, "");
    }
    i--;
  }
  return lines.join("");
}

/** `text` with every picture at `from` showing the picture at `to` instead: each one's address alone changes. */
export function replacePictureInText(text: string, from: string, to: string): string {
  return replaceBracketed(text, PICTURE, (p) => (picturePath(p.target) === from ? `${text.slice(p.start, p.targetStart)}/${encodeURI(to)}${text.slice(p.targetStart + p.target.length, p.end)}` : text.slice(p.start, p.end)));
}

/** Markdown for a picture: `![alt](/images/…)`, the description's brackets escaped. */
export const pictureMarkdown = ({ path, alt }: { path: string; alt: string }) => `![${alt.replace(/([\\[\]])/g, "\\$1")}](/${encodeURI(path)})`;

/** `text` (a Markdown file) with a picture added at its end, a paragraph of its own: Copy to… (#372). */
export function appendPicture(text: string, picture: { path: string; alt: string }): string {
  const line = `${pictureMarkdown(picture)}\n`;
  // Nothing yet, or only front matter: the picture is the body's first line.
  if (text === "") return line;
  if (/^---\n[\s\S]*?\n---\n?$/.test(text)) return `${text.endsWith("\n") ? text : `${text}\n`}${line}`;
  return `${text}${text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n"}${line}`;
}
