import { describedByUse, fileTypesOf, loadBook, parseYaml, PICTURE_DESCRIPTIONS_FILE, PICTURE_DESCRIPTIONS_UNION, picturePath, pictures, pictureUses, readFrontMatter, readPictureDescriptions, setPictureDescription, type BookKind } from "@writer/core";
import { readKind } from "./book-kind.ts";
import { hashText, IMAGES_DIR } from "./files.ts";
import { unionWrites, type FileWrite } from "./operations.ts";
import { bookSource, filesPort } from "./ports.ts";

/*
 * A picture's description has one home (D36, #529): the text or board that shows it, or, while none
 * describes it, its line in images/_descriptions.yaml. This works out what a change to the book's files
 * does to those lines, so that every save and every operation moves them alike: a picture let go by the
 * last place that described it gets a line, one described where it's shown loses it, and so does one
 * whose file goes.
 */

/** A file changed: its text before and after, null where there's none. */
export interface TextChange {
  path: string;
  before: string | null;
  after: string | null;
}

/** What a file says of each picture it shows: a description, or for an entry's own picture the entry's name. */
type Shown = Map<string, { described?: string; name?: string }>;

function shownIn(kind: BookKind, path: string, text: string | null): Shown | undefined {
  const shown: Shown = new Map();
  const { content, notes, codex } = kind.folders;
  if (path.endsWith(".md") && [content, notes, codex].some((folder) => path.startsWith(`${folder}/`))) {
    if (!text?.includes(`${IMAGES_DIR}/`)) return shown;
    const front = path.startsWith(`${codex}/`) ? readFrontMatter(text) : undefined;
    if (typeof front?.["image"] === "string") shown.set(front["image"], typeof front["name"] === "string" ? { name: front["name"] } : {});
    for (const p of pictures(text)) {
      const at = picturePath(p.src);
      if (at && !shown.get(at)?.described) shown.set(at, { ...shown.get(at), ...(p.alt.trim() ? { described: p.alt.trim() } : {}) });
    }
    return shown;
  }
  const type = fileTypesOf(kind).find((t) => t.pictures && path.startsWith(`${t.folder}/`) && path.endsWith(".yaml"));
  if (!type) return undefined;
  if (text === null) return shown;
  const { data, diagnostics } = parseYaml(text, path);
  // A file that doesn't parse shows nothing anyone can tell.
  if (diagnostics.length || typeof data !== "object" || data === null || Array.isArray(data)) return undefined;
  const described = type.descriptions?.(data as Record<string, unknown>) ?? {};
  for (const at of type.pictures!(data as Record<string, unknown>)) shown.set(at, described[at] ? { described: described[at] } : {});
  return shown;
}

/**
 * What `changes`, not yet written, do to the pictures' own descriptions, as writes to make with them; none
 * mostly. `deleted`: pictures whose files go. `current`: the descriptions' text the change itself leaves,
 * in place of the file's. `keeps`: whether a description is being kept, so it's written before the text
 * that lets it go.
 */
export async function descriptionMoves(root: string, changes: TextChange[], { kind, deleted = new Set(), current }: { kind?: BookKind; deleted?: ReadonlySet<string>; current?: string } = {}): Promise<{ writes: FileWrite[]; keeps: boolean }> {
  const none = { writes: [], keeps: false };
  const showing = changes.filter((c) => c.before?.includes(`${IMAGES_DIR}/`) || c.after?.includes(`${IMAGES_DIR}/`));
  if (!showing.length && !deleted.size) return none;
  const of = kind ?? (await readKind(root));
  const was: Shown = new Map();
  const now: Shown = new Map();
  for (const c of showing) {
    const [before, after] = [shownIn(of, c.path, c.before), shownIn(of, c.path, c.after)];
    if (!before || !after) continue;
    for (const [into, from] of [[was, before], [now, after]] as const) for (const [path, said] of from) into.set(path, { ...said, ...into.get(path) });
  }
  const letGo = [...was].filter(([path]) => !now.has(path) && !deleted.has(path) && path.startsWith(`${IMAGES_DIR}/`));
  const taken = [...now].filter(([path, said]) => said.described && !was.get(path)?.described).map(([path]) => path);
  if (!letGo.length && !taken.length && !deleted.size) return none;

  const files = filesPort();
  const bytes = await files.read(files.join(root, PICTURE_DESCRIPTIONS_FILE));
  const onDisk = bytes && new TextDecoder().decode(bytes);
  const start = current ?? onDisk;
  let text = start;
  for (const path of [...taken, ...deleted]) if (text !== undefined) text = setPictureDescription(text, path, null);
  let keeps = false;
  if (letGo.length) {
    const changed = new Set(changes.map((c) => c.path));
    const book = await loadBook(bookSource(root));
    const own = new Set(readPictureDescriptions(text ?? "").items.map((d) => d.picture));
    for (const [path, { described, name }] of letGo) {
      const said = described ?? (own.has(path) ? undefined : name);
      if (!said || pictureUses(book, path).some((u) => describedByUse(u) && !changed.has(u.file))) continue;
      if ((await files.stat(files.join(root, ...path.split("/"))))?.kind !== "file") continue;
      text = setPictureDescription(text, path, said);
      keeps = true;
    }
  }
  if (text === undefined || text === start) return none;
  return { writes: [{ path: PICTURE_DESCRIPTIONS_FILE, content: text, base: bytes ? hashText(bytes) : null }, ...(await unionWrites(root, [PICTURE_DESCRIPTIONS_UNION]))], keeps };
}

/** An operation's `changes`, with what they do to the pictures' own descriptions. */
export async function withDescriptions(root: string, changes: FileWrite[]): Promise<FileWrite[]> {
  const files = filesPort();
  const deleted = new Set(changes.filter((c) => c.content === null && c.path.startsWith(`${IMAGES_DIR}/`)).map((c) => c.path));
  const texts: TextChange[] = [];
  for (const c of changes) {
    if (c.tool || c.content instanceof Uint8Array || c.path.startsWith(`${IMAGES_DIR}/`) || !/\.(md|yaml)$/.test(c.path)) continue;
    const bytes = await files.read(files.join(root, ...c.path.split("/")));
    texts.push({ path: c.path, before: bytes ? new TextDecoder().decode(bytes) : null, after: c.content });
  }
  const own = changes.find((c) => c.path === PICTURE_DESCRIPTIONS_FILE);
  const { writes } = await descriptionMoves(root, texts, { deleted, ...(typeof own?.content === "string" ? { current: own.content } : {}) });
  if (!writes.length) return changes;
  const paths = new Set(writes.map((w) => w.path));
  return [...changes.filter((c) => !paths.has(c.path)), ...writes];
}

/**
 * The pictures' own descriptions with what a commit did to them undone: the lines it added taken out, the
 * lines it took out back at the end, and what was written since kept.
 */
export async function undoneDescriptions(root: string, before: Uint8Array | null, after: Uint8Array | null): Promise<FileWrite> {
  const read = (bytes: Uint8Array | null | undefined) => new Map(readPictureDescriptions(bytes ? new TextDecoder().decode(bytes) : "").items.map((d) => [d.picture, d.description]));
  const files = filesPort();
  const bytes = await files.read(files.join(root, PICTURE_DESCRIPTIONS_FILE));
  const [was, then, now] = [read(before), read(after), read(bytes)];
  let text = bytes ? new TextDecoder().decode(bytes) : "";
  for (const picture of new Set([...was.keys(), ...then.keys()])) {
    // Untouched by the commit, or described otherwise since: as it is.
    if (was.get(picture) === then.get(picture) || now.get(picture) !== then.get(picture)) continue;
    text = setPictureDescription(text, picture, was.get(picture) ?? null);
  }
  return { path: PICTURE_DESCRIPTIONS_FILE, content: text, base: bytes ? hashText(bytes) : null };
}
