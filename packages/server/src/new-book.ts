import { editYaml, kindOf, knownSet, loadBook, manifestWithSet, MANIFEST, newId, NOVEL_MANIFEST, planSet, readmeWithSet } from "@writer/core";
import { snapshots } from "@writer/core/snapshots";
import { hasGitIdentity } from "./committer.ts";
import { filesUnder } from "./files.ts";
import { bookSource, filesPort, gitPort, host } from "./ports.ts";

/** A kind's template: <templates>/<kind>, in the host's templates (node-host.ts's templatesDir on Node). */
export const templateOf = (kind: string, root = host().templates()) => filesPort().join(root, kind);

/** A template's placeholder IDs (`nv_temp1a`, `ent_temp2b`), each replaced with a fresh one of its prefix in every new book, as the novel's init.mjs does on GitHub. */
const TEMPLATE_ID = /\b([a-z]{2,8})_temp[0-9a-z]{2}\b/g;
const STORY_FILE = /\.(md|ya?ml)$/;

export interface NewNovel {
  /** The kind of book, by its key: a novel by default. */
  kind?: string;
  title: string;
  author?: string;
  /** A set of types (#213) its kind has, by key, written into its book.yaml and README from the start. */
  set?: string;
  /** Who commits, set in the new repository only: for authors whose git doesn't know them yet. */
  identity?: { name: string; email: string };
}

export class NeedsIdentity extends Error {
  constructor() {
    super("git doesn't know your name and email yet, so the book's history can't be started. Give a name and email for this book's history.");
    this.name = "NeedsIdentity";
  }
}

/**
 * Fill the empty folder `dest` with a new book from `template` (its kind's): fresh IDs, the title and
 * author, diagrams drawn for it, and a git repository on main with the whole of it in a first commit.
 * Throws NeedsIdentity when git has no name and email and none were given; the caller cleans up.
 */
export async function writeNewBook(template: string, dest: string, { title, author, identity, set: setKey }: NewNovel): Promise<void> {
  const ids = new Map<string, string>();
  const fresh = (id: string, prefix: string) => {
    if (!ids.has(id)) ids.set(id, newId(prefix));
    return ids.get(id)!;
  };
  // Its story files: the manifest, and the kind's folders.
  const files = filesPort();
  const text = async (path: string) => {
    const bytes = await files.read(path);
    return bytes === undefined ? undefined : decoder.decode(bytes);
  };
  const kind = await kindOf({ read: (path) => text(files.join(template, path)) });
  const roots = [MANIFEST, NOVEL_MANIFEST, ...(kind ? [kind.folders.content, kind.folders.codex, kind.folders.notes].map((f) => `${f}/`) : []), "diagrams/"];

  for (const file of await filesUnder(template)) {
    const to = files.join(dest, file);
    await files.makeDir(files.dirname(to));
    if (!STORY_FILE.test(file) || !roots.some((r) => file === r || file.startsWith(r))) {
      await files.copy(files.join(template, file), to);
      continue;
    }
    let content = (await text(files.join(template, file)))!.replace(TEMPLATE_ID, (id, prefix: string) => fresh(id, prefix));
    if (file === NOVEL_MANIFEST || file === MANIFEST) content = editYaml(content, [{ path: ["title"], value: title }, ...(author ? [{ path: ["author"], value: author }] : [])]);
    await files.write(to, content);
  }
  const readme = files.join(dest, "README.md");
  await files.write(readme, (await text(readme))!.replace(/^# .*$/m, `# ${title}`));
  // Its set of types, written as adding one later writes it (#213).
  const set = setKey === undefined ? undefined : knownSet(setKey);
  if (set) {
    const book = await loadBook(bookSource(dest));
    const manifest = files.join(dest, book.manifest);
    await files.write(manifest, manifestWithSet((await text(manifest))!, set, planSet(set, book.entityTypes), (t) => book.entityTypes.find((x) => x.key === t)?.builtin ?? false));
    const credited = readmeWithSet((await text(readme))!, set);
    if (credited !== undefined) await files.write(readme, credited);
  }
  for (const [file, content] of snapshots(await loadBook(bookSource(dest)))) await files.write(files.join(dest, file), content);

  const git = gitPort();
  await git.init(dest, "main");
  if (identity) {
    await git.setConfig(dest, "user.name", identity.name);
    await git.setConfig(dest, "user.email", identity.email);
  } else if (!(await hasGitIdentity(dest))) {
    throw new NeedsIdentity();
  }
  await git.stage(dest);
  await git.commit(dest, `Start ${title}`);
}

const decoder = new TextDecoder();
