import { readLines } from "./judgements.ts";
import type { Diagnostic } from "./types.ts";

/*
 * The descriptions of pictures that nothing describes where it shows them (D36, #527): those on the
 * Pictures page that no text and no board uses. One picture per line, so git's union driver merges
 * two devices' additions without a conflict, and read leniently, as the index's judgements are (D19).
 * A picture that's described where it's shown has its description there, and no line here.
 */

export const PICTURE_DESCRIPTIONS_FILE = "images/_descriptions.yaml";

/** What the file says about itself on its first line, for whoever reads it without the app. */
export const PICTURE_DESCRIPTIONS_HEADER = "# What the pictures nothing describes yet show. One per line; kept by Writer.\n";

/** The line a book's .gitattributes needs so two devices' descriptions merge line by line. */
export const PICTURE_DESCRIPTIONS_UNION = `${PICTURE_DESCRIPTIONS_FILE} merge=union`;

export interface PictureDescription {
  /** The picture's path in the book: images/… */
  picture: string;
  description: string;
  /** Its line in the file, from 1. */
  line: number;
}

export function readPictureDescriptions(text: string): { items: PictureDescription[]; diagnostics: Diagnostic[] } {
  return readLines(
    text,
    PICTURE_DESCRIPTIONS_FILE,
    (v, line) => {
      if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
      const { picture, description } = v as Record<string, unknown>;
      if (typeof picture !== "string" || !picture.startsWith("images/") || typeof description !== "string" || !description.trim()) return undefined;
      return { picture, description: description.trim(), line };
    },
    "a picture's description ({ picture, description })",
    "W_PICTURE_DESCRIPTION",
  );
}

/** A description as its line in the file: both quoted as JSON is, which YAML reads the same, and always on one line. */
const descriptionLine = (picture: string, description: string) => `- { picture: ${JSON.stringify(picture)}, description: ${JSON.stringify(description)} }`;

/**
 * The file's text with `picture` described as `description`, or with no line for it (null): its own line
 * changes where it is, a new one goes at the end, and every other line stays byte for byte.
 */
export function setPictureDescription(text: string | undefined, picture: string, description: string | null): string {
  const said = description?.trim();
  const mine = new Set(readPictureDescriptions(text ?? "").items.filter((i) => i.picture === picture).map((i) => i.line));
  if (!mine.size) {
    if (!said) return text ?? "";
    const before = text || PICTURE_DESCRIPTIONS_HEADER;
    return `${before}${before.endsWith("\n") ? "" : "\n"}${descriptionLine(picture, said)}\n`;
  }
  const last = Math.max(...mine);
  return text!
    .split(/(?<=\n)/)
    .flatMap((raw, i) => {
      if (!mine.has(i + 1)) return [raw];
      // The last of several is the one that's read: it's kept, and the others go.
      return said && i + 1 === last ? [`${descriptionLine(picture, said)}${/\r?\n$/.exec(raw)?.[0] ?? ""}`] : [];
    })
    .join("");
}
