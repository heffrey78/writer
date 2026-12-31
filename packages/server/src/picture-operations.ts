import { appendPicture, describedByUse, editFrontMatter, editYaml, fileTypesOf, ownDescriptions, PICTURE_DESCRIPTIONS_FILE, PICTURE_DESCRIPTIONS_UNION, pictureUses, removePictureFromText, replacePictureInText, setPictureDescription, slugify, vocabulary, type Book, type FileTypeDef, type PictureUse } from "@writer/core";
import { checkImage, type BibleOperations } from "./bible.ts";
import { hashText, IMAGES_DIR } from "./files.ts";
import { OperationError, unionWrites, type FileWrite, type OperationResult } from "./operations.ts";
import { filesPort } from "./ports.ts";

/*
 * The picture menu's changes to the book (#372), each one commit, undone as one:
 *
 * - Copy to… another place: the picture added there (a piece's, a note's, an entry's or a record's
 *   words, or a module's file, a mood board), its file shared, with its description.
 * - Delete from the book: every use of it taken away (its lines in prose, an entry's portrait, the
 *   cover, a board's cards), and its file.
 * - Replace…, everywhere: every use shows another picture (one just added to images/); the old one stays in
 *   the book, used nowhere (D36).
 * - Add: a picture on the Pictures page that nothing shows yet, with its description (#530).
 * - Describe: the description of a picture that nothing describes where it shows it.
 *
 * Every file is written from what was read, refused if it changed underneath; the rest of each file
 * stays byte for byte.
 */

/** Where a picture is copied to: a piece, a note, an entry, a module's record, or a module's file (by its type's key). */
export interface PictureTarget {
  kind: "piece" | "note" | "entry" | "record" | "file";
  id: string;
}

/** A description typed over several lines, as the one line it's kept on. */
const oneLine = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

const checkPath = (path: unknown): string => {
  if (typeof path !== "string" || !path.startsWith(`${IMAGES_DIR}/`) || path.split("/").some((s) => s === "" || s === "." || s === "..")) throw new OperationError("BAD_REQUEST", "A picture is named by its path in images/.");
  return path;
};

function fileType(novel: Book, type: string | undefined, edit: "addPicture" | "removePicture" | "replacePicture"): FileTypeDef & Required<Pick<FileTypeDef, typeof edit>> {
  const def = fileTypesOf(novel.kind).find((t) => t.key === type);
  if (!def?.[edit]) throw new OperationError("BAD_REQUEST", `Writer can't change the pictures of a ${type ?? "file"} here.`);
  return def as FileTypeDef & Required<Pick<FileTypeDef, typeof edit>>;
}

// Each is undone from the notice: what the writer had saved in those files is kept first, to come back with it.
const UNDOABLE = { undoable: true };

export class PictureOperations {
  readonly #bible: BibleOperations;

  constructor(bible: BibleOperations) {
    this.#bible = bible;
  }

  /** The picture at `path` added to `to`, as a paragraph at the end of its words or a card on its board. */
  copy(path: unknown, alt: unknown, to: PictureTarget, size: { width?: number; height?: number } = {}): Promise<OperationResult & { file: string }> {
    return this.#bible.change(async (novel, read) => {
      const picture = checkPath(path);
      const description = typeof alt === "string" ? alt.trim() : "";
      if ((await filesPort().stat(filesPort().join(this.#bible.root, ...picture.split("/")))) === undefined) throw new OperationError("NOT_FOUND", "That picture isn't in the book any more.");
      const target = this.#target(novel, to);
      const text = (await read(target.file)) ?? "";
      const content =
        target.kind === "file"
          ? fileType(novel, target.type, "addPicture").addPicture(text, { path: picture, alt: description, ...(size.width && size.height ? { width: size.width, height: size.height } : {}) })
          : appendPicture(text, { path: picture, alt: description });
      return { writes: [{ path: target.file, content, base: hashText(text) }], message: `Copy the picture “${description || picture}” to “${target.title}”`, extra: { file: target.file } };
    }, UNDOABLE);
  }

  /** Every use of the picture at `path` taken away, and its file deleted. Answers the uses it had. */
  delete(path: unknown): Promise<OperationResult & { uses: PictureUse[] }> {
    return this.#bible.change(async (novel, read) => {
      const picture = checkPath(path);
      const uses = pictureUses(novel, picture);
      const writes = await this.#edits(read, uses, (use, text) => {
        if (use.kind === "cover") return editYaml(text, [{ path: ["cover"], remove: true }]);
        if (use.portrait) return editFrontMatter(text, [{ path: ["image"], remove: true }, { path: ["image_focus"], remove: true }]);
        if (use.kind === "file") return fileType(novel, use.type, "removePicture").removePicture(text, picture);
        return removePictureFromText(text, picture);
      });
      if ((await filesPort().stat(filesPort().join(this.#bible.root, ...picture.split("/")))) !== undefined) writes.push({ path: picture, content: null });
      if (!writes.length) throw new OperationError("NOT_FOUND", "That picture isn't in the book any more.");
      const named = uses.find((u) => u.alt)?.alt;
      return { writes, message: `Delete the picture “${named ?? picture}” from the ${vocabulary(novel.kind).book.one}`, extra: { uses } };
    }, UNDOABLE);
  }

  /** Every use of the picture at `from` showing `to` instead (just added to images/). `from`'s file stays (D36). */
  replace(from: unknown, to: unknown): Promise<OperationResult> {
    return this.#bible.change(async (novel, read) => {
      const [old, now] = [checkPath(from), checkPath(to)];
      const bytes = await filesPort().read(filesPort().join(this.#bible.root, ...now.split("/")));
      if (!bytes) throw new OperationError("NOT_FOUND", "The new picture isn't in the book.");
      const uses = pictureUses(novel, old);
      const writes = await this.#edits(read, uses, (use, text) => {
        if (use.kind === "cover") return editYaml(text, [{ path: ["cover"], value: now }]);
        if (use.portrait) return editFrontMatter(text, [{ path: ["image"], value: now }]);
        if (use.kind === "file") return fileType(novel, use.type, "replacePicture").replacePicture(text, old, now);
        return replacePictureInText(text, old, now);
      });
      writes.push({ path: now, content: bytes });
      const named = uses.find((u) => u.alt)?.alt;
      return { writes, message: `Replace the picture “${named ?? old}” everywhere it's used`, extra: {} };
    }, UNDOABLE);
  }

  /** A picture nothing shows yet, saved in images/ under a name from its description (else `name`, its file's), with the description. */
  add(bytes: Uint8Array, { description, name }: { description?: string; name?: string } = {}): Promise<OperationResult & { path: string }> {
    return this.#bible.change(async () => {
      const said = oneLine(description);
      const called = said || (name ?? "").replace(/\.[^.]*$/, "").trim();
      const path = await this.#bible.imagePath(called ? slugify(called) : "picture", checkImage(bytes));
      return { writes: [{ path, content: bytes, base: null }, ...(said ? await this.#described(path, said) : [])], message: `Add the picture “${said || path}”`, extra: { path } };
    });
  }

  /** What the picture at `path` shows, kept in images/_descriptions.yaml: only while no text or board describes it, since theirs is its description then. */
  describe(path: unknown, description: unknown): Promise<OperationResult> {
    return this.#bible.change(async (novel) => {
      const picture = checkPath(path);
      const said = oneLine(description);
      if ((await filesPort().stat(filesPort().join(this.#bible.root, ...picture.split("/")))) === undefined) throw new OperationError("NOT_FOUND", "That picture isn't in the book any more.");
      if (pictureUses(novel, picture).some(describedByUse)) throw new OperationError("BAD_REQUEST", "This picture is described where it's used: change its description there.");
      const before = ownDescriptions(novel).get(picture) ?? "";
      return { writes: before === said ? [] : await this.#described(picture, said || null), message: `Describe the picture “${said || picture}”`, extra: {} };
    });
  }

  /** The pictures' own descriptions with this one's set, or taken out, and merged line by line. */
  async #described(picture: string, description: string | null): Promise<FileWrite[]> {
    const bytes = await filesPort().read(filesPort().join(this.#bible.root, PICTURE_DESCRIPTIONS_FILE));
    return [
      { path: PICTURE_DESCRIPTIONS_FILE, content: setPictureDescription(bytes && new TextDecoder().decode(bytes), picture, description), base: bytes ? hashText(bytes) : null },
      ...(await unionWrites(this.#bible.root, [PICTURE_DESCRIPTIONS_UNION])),
    ];
  }

  /** Each file that uses the picture, edited once for all its uses there, from what was read. */
  async #edits(read: (path: string) => Promise<string | undefined>, uses: PictureUse[], edit: (use: PictureUse, text: string) => string): Promise<FileWrite[]> {
    const read0 = new Map<string, string>();
    const edited = new Map<string, string>();
    for (const use of uses) {
      if (!read0.has(use.file)) read0.set(use.file, (await read(use.file)) ?? "");
      edited.set(use.file, edit(use, edited.get(use.file) ?? read0.get(use.file)!));
    }
    return [...edited].filter(([file, text]) => text !== read0.get(file)).map(([file, text]) => ({ path: file, content: text, base: hashText(read0.get(file)!) }));
  }

  #target(novel: Book, to: PictureTarget): { kind: PictureTarget["kind"]; file: string; title: string; type?: string } {
    const id = typeof to?.id === "string" ? to.id : "";
    const found =
      to?.kind === "piece" ? novel.allPieces.find((p) => p.id === id)
      : to?.kind === "note" ? novel.notes.find((n) => n.id === id)
      : to?.kind === "entry" ? novel.entities.map((e) => ({ ...e, title: e.name })).find((e) => e.id === id)
      : to?.kind === "record" ? novel.moduleRecords.find((r) => r.id === id)
      : to?.kind === "file" ? novel.moduleFiles.find((f) => f.id === id)
      : undefined;
    if (!found) throw new OperationError("NOT_FOUND", "There's nothing there to copy the picture to.");
    return { kind: to.kind, file: found.file, title: found.title, ...("type" in found && typeof found.type === "string" && to.kind === "file" ? { type: found.type } : {}) };
  }
}
